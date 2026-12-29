package com.kodaapps.sun;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * V11-1: decides what is stored and which system alarms exist. Pure Java so the rules
 * (account owner, generation, horizon, limit, atomic save, recovery, stale-alarm rejection and
 * reserve refill) can be unit tested without the Android framework. Every public operation is
 * synchronized: concurrent sync, rearm and fired-alarm calls run one at a time.
 *
 * <p>The upcoming list is kept in storage (up to {@link #MAX_STORED} future entries), alongside
 * a separate allowance for known due entries. At most
 * {@link #MAX_ARMED} alarms inside the 30-day horizon are armed at once. When an alarm fires,
 * the device reboots or the list is pruned, the nearest reserve reminders are armed without
 * needing the app open. If nothing is inside the horizon yet, the earliest future reminder is
 * armed at its own time so the reserve still wakes the app.
 */
final class SunReminderLedger {
    static final long HORIZON_MS = 30L * 24 * 60 * 60 * 1000;
    static final int MAX_ARMED = 48;
    static final int MAX_STORED = 500;
    private static final int MAX_RETAINED_DUE = 500;

    static final String KEY_PRIMARY = "pending";
    static final String KEY_BACKUP = "pending_backup";
    static final String KEY_CORRUPT = "pending_corrupt";
    static final String KEY_ACTIVE_OWNER = "active_owner";
    /** Reminders shown a few minutes before their time, kept until that time passes. */
    static final String KEY_SHOWN_EARLY = "shown_early";

    private static final int VERSION = 1;

    interface Persistence {
        String read(String key);

        /** Writes synchronously; false means the data was not safely saved. */
        boolean write(String key, String value);
    }

    interface Alarms {
        boolean canScheduleExact();

        void arm(SunReminderEntry entry, boolean exact);

        /** Cancels only the alarm with this exact account + id + generation identity. */
        void cancel(SunReminderEntry entry);
    }

    interface Clock {
        long now();
    }

    enum LoadStatus {
        EMPTY,
        OK,
        RECOVERED,
        CORRUPT
    }

    static final class Load {
        final LoadStatus status;
        final String owner;
        final long generation;
        final List<SunReminderEntry> entries;

        Load(LoadStatus status, String owner, long generation, List<SunReminderEntry> entries) {
            this.status = status;
            this.owner = owner;
            this.generation = generation;
            this.entries = entries;
        }

        boolean usable() {
            return status == LoadStatus.OK || status == LoadStatus.RECOVERED;
        }
    }

    static final class Result {
        final boolean ok;
        final int count;
        final String error;

        private Result(boolean ok, int count, String error) {
            this.ok = ok;
            this.count = count;
            this.error = error;
        }

        static Result ok(int count) {
            return new Result(true, count, null);
        }

        static Result fail(String error) {
            return new Result(false, 0, error);
        }
    }

    static final class Claim {
        /** Reminder that matched the alarm, or null when the alarm is stale/cancelled. */
        final SunReminderEntry entry;
        /** False when the reminder fired but could not be removed from storage. */
        final boolean saved;

        private Claim(SunReminderEntry entry, boolean saved) {
            this.entry = entry;
            this.saved = saved;
        }

        static Claim none() {
            return new Claim(null, true);
        }
    }

    private final Persistence persistence;
    private final Alarms alarms;
    private final Clock clock;

    SunReminderLedger(Persistence persistence, Alarms alarms, Clock clock) {
        this.persistence = persistence;
        this.alarms = alarms;
        this.clock = clock;
    }

    /**
     * Current stored state. The primary list is used only while it belongs to the active owner;
     * a corrupt or foreign primary falls back to the backup only when the backup belongs to that
     * same active owner, so switching accounts can never resurrect the old account's reminders.
     */
    synchronized Load load() {
        String raw = persistence.read(KEY_PRIMARY);
        if (raw == null || raw.trim().isEmpty()) {
            return new Load(LoadStatus.EMPTY, "", 0L, Collections.<SunReminderEntry>emptyList());
        }
        String activeOwner =
                SunReminderIdentity.normalizeOwner(persistence.read(KEY_ACTIVE_OWNER));
        Load primary = parseEnvelope(raw);
        if (primary != null && (activeOwner.isEmpty() || primary.owner.equals(activeOwner))) {
            return primary;
        }
        String backupRaw = persistence.read(KEY_BACKUP);
        if (backupRaw != null && !backupRaw.trim().isEmpty()) {
            Load backup = parseEnvelope(backupRaw);
            if (backup != null
                    && (activeOwner.isEmpty() || backup.owner.equals(activeOwner))) {
                return new Load(
                        LoadStatus.RECOVERED, backup.owner, backup.generation, backup.entries);
            }
        }
        return new Load(LoadStatus.CORRUPT, "", 0L, Collections.<SunReminderEntry>emptyList());
    }

    /**
     * Replaces the stored list and arms its window. Malformed input or a missing account is
     * rejected without touching the old state. A due reminder keeps its original alarm identity
     * only if it is still requested at the same time for the same owner. Newly requested past
     * times are ignored, and so is one already shown a few minutes early. The sorted future reserve has its own limit ({@link #MAX_STORED}) and
     * the nearest
     * {@link #MAX_ARMED} inside 30 days are armed. The new list is committed before any alarm is
     * changed; if saving fails the old state and its alarms stay untouched.
     */
    synchronized Result replace(String owner, JSONArray reminders) {
        if (reminders == null) return Result.fail("Invalid reminders");
        String cleanOwner = SunReminderIdentity.normalizeOwner(owner);
        if (!SunReminderIdentity.validOwner(cleanOwner)) return Result.fail("Missing account");
        long now = clock.now();
        Load previous = load();
        Map<Integer, SunReminderEntry> due = new HashMap<>();
        if (previous.status == LoadStatus.OK && previous.owner.equals(cleanOwner)) {
            for (SunReminderEntry entry : previous.entries) {
                if (entry.at <= now) due.put(entry.id, entry);
            }
        }
        Set<String> shownEarly = shownEarly();
        List<SunReminderEntry> incomingFuture = new ArrayList<>();
        List<SunReminderEntry> incomingDue = new ArrayList<>();
        Set<Integer> seen = new HashSet<>();
        for (int i = 0; i < reminders.length(); i++) {
            JSONObject raw = reminders.optJSONObject(i);
            SunReminderEntry parsed = SunReminderEntry.fromIncoming(raw);
            if (parsed == null) return Result.fail("Invalid reminders");
            if (!seen.add(parsed.id)) return Result.fail("Duplicate reminder id");
            if (parsed.at <= now) {
                SunReminderEntry pending = due.get(parsed.id);
                if (pending != null && pending.at == parsed.at) {
                    incomingDue.add(parsed.stamp(cleanOwner, pending.generation));
                }
            } else if (!shownEarly.contains(earlyKey(cleanOwner, parsed))) {
                incomingFuture.add(parsed);
            }
        }
        sortByTime(incomingDue);
        sortByTime(incomingFuture);

        String previousRaw = persistence.read(KEY_PRIMARY);
        long previousGeneration = previous.usable() ? previous.generation : 0L;
        Load parsedPrevious = previousRaw == null ? null : parseEnvelope(previousRaw);
        if (parsedPrevious != null && parsedPrevious.generation > previousGeneration) {
            previousGeneration = parsedPrevious.generation;
        }
        long generation = Math.max(previousGeneration, now) + 1L;
        if (generation <= 0L) generation = 1L;

        List<SunReminderEntry> stamped = new ArrayList<>();
        Set<Integer> retainedDueIds = new HashSet<>();
        for (SunReminderEntry entry :
                incomingDue.subList(0, Math.min(incomingDue.size(), MAX_RETAINED_DUE))) {
            stamped.add(entry);
            retainedDueIds.add(entry.id);
        }
        for (SunReminderEntry entry :
                incomingFuture.subList(0, Math.min(incomingFuture.size(), MAX_STORED))) {
            stamped.add(entry.stamp(cleanOwner, generation));
        }
        String serialized = serialize(cleanOwner, generation, stamped);
        if (serialized == null) return Result.fail("Could not encode reminders");
        if (!persist(serialized, cleanOwner, previousRaw)) {
            return Result.fail("Could not save reminders");
        }

        // Change alarms after saving. Retained deliveries keep their identity and timing;
        // neither cancel them nor ask Android to arm the same past time again.
        for (SunReminderEntry old : alarmsToCancel(previous, previousRaw)) {
            if (!retainedDueIds.contains(old.id)) alarms.cancel(old);
        }
        boolean exact = alarms.canScheduleExact();
        for (SunReminderEntry entry : armedEntries(stamped, now, now + 1L)) {
            alarms.arm(entry, exact);
        }
        return Result.ok(stamped.size());
    }

    /**
     * After a reboot or app update the system has dropped every alarm: arm the stored window
     * again with its original owner and generation. Expired entries are pruned and any reserve
     * reminders that already entered the window are armed. Corrupt storage is reported and left
     * untouched instead of being treated as an empty list.
     */
    synchronized Result rearm() {
        Load state = load();
        if (state.status == LoadStatus.EMPTY) return Result.ok(0);
        if (state.status == LoadStatus.CORRUPT) return Result.fail("Corrupt reminder storage");
        long now = clock.now();
        List<SunReminderEntry> future = new ArrayList<>();
        for (SunReminderEntry entry : state.entries) {
            if (entry.at > now) future.add(entry);
        }
        if (future.size() != state.entries.size()) {
            String serialized = serialize(state.owner, state.generation, future);
            if (serialized == null) return Result.fail("Could not encode reminders");
            String previousRaw = persistence.read(KEY_PRIMARY);
            if (!persist(serialized, state.owner, previousRaw)) {
                return Result.fail("Could not save reminders");
            }
        }
        boolean exact = alarms.canScheduleExact();
        for (SunReminderEntry entry : armedEntries(future, now, now)) {
            alarms.arm(entry, exact);
        }
        return Result.ok(future.size());
    }

    /**
     * Called when an alarm fires. Only a reminder still stored with the same id, owner and
     * generation is returned and removed; an alarm from an old list, a previous account or a
     * reused id is ignored. The removal is saved before the notification is shown, and the next
     * reserve reminders are armed so the schedule keeps running with the app closed.
     */
    synchronized Claim claim(int id, String owner, long generation) {
        Load state = load();
        if (!state.usable()) return Claim.none();
        String cleanOwner = SunReminderIdentity.normalizeOwner(owner);
        if (!SunReminderIdentity.validOwner(cleanOwner) || generation <= 0L) {
            return Claim.none();
        }
        SunReminderEntry found = null;
        List<SunReminderEntry> remaining = new ArrayList<>();
        for (SunReminderEntry entry : state.entries) {
            if (found == null
                    && SunReminderIdentity.same(
                            entry.owner, entry.id, entry.generation, cleanOwner, id, generation)) {
                found = entry;
            } else {
                remaining.add(entry);
            }
        }
        if (found == null) return Claim.none();
        // The app still sees an early one as upcoming and will send it again: remember it first.
        if (found.at > clock.now()) rememberShownEarly(found);

        String serialized = serialize(state.owner, state.generation, remaining);
        boolean saved = false;
        if (serialized != null) {
            String previousRaw = persistence.read(KEY_PRIMARY);
            saved = persist(serialized, state.owner, previousRaw);
        }
        if (saved) {
            long now = clock.now();
            // Deliveries can arrive out of order (or slightly late), and every reminder still
            // stored is unclaimed. Rearm from the earliest remaining reminder so an earlier
            // reminder in reserve is never skipped just because a later alarm fired first; a
            // batch larger than 48 then drains in cascade without losing any due reminder.
            long minAt = now;
            for (SunReminderEntry entry : remaining) {
                if (entry.at < minAt) minAt = entry.at;
            }
            boolean exact = alarms.canScheduleExact();
            for (SunReminderEntry entry : armedEntries(remaining, now, minAt)) {
                alarms.arm(entry, exact);
            }
        }
        return new Claim(found, saved);
    }

    /** Account, id and time: a guardia moved to another time is a new reminder. */
    private static String earlyKey(String owner, SunReminderEntry entry) {
        return entry.at + ":" + entry.id + ":" + owner;
    }

    private Set<String> shownEarly() {
        Set<String> out = new HashSet<>();
        String raw = persistence.read(KEY_SHOWN_EARLY);
        if (raw == null) return out;
        try {
            JSONArray list = new JSONArray(raw);
            for (int i = 0; i < list.length(); i++) out.add(list.optString(i));
        } catch (JSONException ex) {
            // Unreadable: at worst one reminder shows twice.
        }
        return out;
    }

    private void rememberShownEarly(SunReminderEntry shown) {
        long now = clock.now();
        JSONArray keep = new JSONArray();
        for (String key : shownEarly()) {
            try {
                if (Long.parseLong(key.substring(0, key.indexOf(':'))) > now) keep.put(key);
            } catch (RuntimeException ex) {
                // Not one of ours: drop it.
            }
        }
        keep.put(earlyKey(shown.owner, shown));
        persistence.write(KEY_SHOWN_EARLY, keep.toString());
    }

    private static void sortByTime(List<SunReminderEntry> entries) {
        Collections.sort(
                entries,
                new Comparator<SunReminderEntry>() {
                    @Override
                    public int compare(SunReminderEntry a, SunReminderEntry b) {
                        int byTime = Long.compare(a.at, b.at);
                        return byTime != 0 ? byTime : Integer.compare(a.id, b.id);
                    }
                });
    }

    /**
     * The alarms that belong to the old list and must be cancelled by their exact old identity:
     * the active list plus, after a corrupt primary or an interrupted account switch, any valid
     * envelope still present in the primary slot.
     */
    private static List<SunReminderEntry> alarmsToCancel(Load previous, String previousRaw) {
        List<SunReminderEntry> out = new ArrayList<>();
        if (previous.usable()) out.addAll(previous.entries);
        Load parsedPrimary = previousRaw == null ? null : parseEnvelope(previousRaw);
        if (parsedPrimary != null
                && (!previous.usable()
                        || !previous.owner.equals(parsedPrimary.owner)
                        || previous.generation != parsedPrimary.generation)) {
            out.addAll(parsedPrimary.entries);
        }
        return out;
    }

    /**
     * Reminders that should currently be armed: the nearest entries with {@code at >= minAt} and
     * inside the 30-day horizon, up to 48. In normal sync/rearm {@code minAt} is now, so only
     * future reminders are armed. After a claim, {@code minAt} is the earliest remaining
     * reminder's time, so earlier unclaimed reminders delivered out of order and siblings of the
     * same due batch (even when the alarm arrives late) stay eligible and are armed in cascade.
     * When the horizon window is empty but a future reserve exists, the earliest eligible
     * reminder is armed at its own time so the reserve still fires and refills.
     */
    static List<SunReminderEntry> armedEntries(
            List<SunReminderEntry> entries, long now, long minAt) {
        List<SunReminderEntry> window = new ArrayList<>();
        long horizon = now + HORIZON_MS;
        for (SunReminderEntry entry : entries) {
            if (entry.at < minAt) continue;
            if (entry.at > horizon) break;
            if (window.size() >= MAX_ARMED) break;
            window.add(entry);
        }
        if (window.isEmpty()) {
            for (SunReminderEntry entry : entries) {
                if (entry.at >= minAt) {
                    window.add(entry);
                    break;
                }
            }
        }
        return window;
    }

    /**
     * Saves the new envelope atomically from the caller's point of view. The active owner is
     * written first so switching accounts can never make the old account recoverable. For the
     * same owner the last valid primary becomes the backup and then the new primary is committed
     * synchronously; for a new owner or corrupt primary the backup is realigned with the new
     * list after the primary commit. A corrupt primary is copied to the diagnostic key instead
     * of being silently dropped.
     */
    private boolean persist(String newRaw, String newOwner, String previousRaw) {
        boolean hadPrevious = previousRaw != null && !previousRaw.trim().isEmpty();
        Load previousParsed = hadPrevious ? parseEnvelope(previousRaw) : null;
        boolean sameOwner = previousParsed != null && previousParsed.owner.equals(newOwner);
        if (!persistence.write(KEY_ACTIVE_OWNER, newOwner)) return false;
        if (sameOwner) {
            if (!persistence.write(KEY_BACKUP, previousRaw)) return false;
            return persistence.write(KEY_PRIMARY, newRaw);
        }
        if (hadPrevious && previousParsed == null) {
            persistence.write(KEY_CORRUPT, previousRaw);
        }
        if (!persistence.write(KEY_PRIMARY, newRaw)) return false;
        persistence.write(KEY_BACKUP, newRaw);
        return true;
    }

    private static Load parseEnvelope(String raw) {
        try {
            JSONObject root = new JSONObject(raw);
            if (root.optInt("version", -1) != VERSION) return null;
            Object rawGeneration = root.opt("generation");
            Object rawOwner = root.opt("owner");
            JSONArray list = root.optJSONArray("reminders");
            if (!(rawGeneration instanceof Number)
                    || !(rawOwner instanceof String)
                    || list == null) return null;
            double generationValue = ((Number) rawGeneration).doubleValue();
            if (Math.rint(generationValue) != generationValue) return null;
            long generation = ((Number) rawGeneration).longValue();
            if (generation <= 0L) return null;
            String owner = SunReminderIdentity.normalizeOwner((String) rawOwner);
            if (!SunReminderIdentity.validOwner(owner)) return null;
            List<SunReminderEntry> entries = new ArrayList<>();
            Set<Integer> ids = new HashSet<>();
            for (int i = 0; i < list.length(); i++) {
                SunReminderEntry entry = SunReminderEntry.fromStored(list.optJSONObject(i));
                if (entry == null) return null;
            if (!entry.owner.equals(owner) || entry.generation > generation) return null;
                if (!ids.add(entry.id)) return null;
                entries.add(entry);
            }
            if (entries.size() > MAX_STORED + MAX_RETAINED_DUE) return null;
            return new Load(
                    LoadStatus.OK,
                    owner,
                    generation,
                    Collections.unmodifiableList(entries));
        } catch (JSONException ex) {
            return null;
        }
    }

    private static String serialize(
            String owner, long generation, List<SunReminderEntry> entries) {
        try {
            JSONObject root = new JSONObject();
            root.put("version", VERSION);
            root.put("owner", owner);
            root.put("generation", generation);
            JSONArray list = new JSONArray();
            for (SunReminderEntry entry : entries) list.put(entry.toJson());
            root.put("reminders", list);
            return root.toString();
        } catch (JSONException ex) {
            return null;
        }
    }
}
