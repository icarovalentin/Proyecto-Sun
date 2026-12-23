package com.kodaapps.sun;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * V11-1: decides what is stored and which system alarms exist. Pure Java so the rules
 * (account owner, generation, horizon, limit, atomic save, recovery and stale-alarm rejection)
 * can be unit tested without the Android framework. Every public operation is synchronized:
 * concurrent sync, rearm and fired-alarm calls run one at a time.
 */
final class SunReminderLedger {
    static final long HORIZON_MS = 30L * 24 * 60 * 60 * 1000;
    static final int MAX_REMINDERS = 48;

    static final String KEY_PRIMARY = "pending";
    static final String KEY_BACKUP = "pending_backup";
    static final String KEY_CORRUPT = "pending_corrupt";

    private static final int VERSION = 1;

    interface Persistence {
        String read(String key);

        /** Writes synchronously; false means the data was not safely saved. */
        boolean write(String key, String value);
    }

    interface Alarms {
        boolean canScheduleExact();

        void arm(SunReminderEntry entry, boolean exact);

        void cancel(int id);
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

    /** Current stored state. Corrupt primary falls back to the last valid backup. */
    synchronized Load load() {
        String raw = persistence.read(KEY_PRIMARY);
        if (raw == null || raw.trim().isEmpty()) {
            return new Load(LoadStatus.EMPTY, "", 0L, Collections.<SunReminderEntry>emptyList());
        }
        Load primary = parseEnvelope(raw);
        if (primary != null) return primary;
        String backupRaw = persistence.read(KEY_BACKUP);
        if (backupRaw != null && !backupRaw.trim().isEmpty()) {
            Load backup = parseEnvelope(backupRaw);
            if (backup != null) {
                return new Load(
                        LoadStatus.RECOVERED, backup.owner, backup.generation, backup.entries);
            }
        }
        return new Load(LoadStatus.CORRUPT, "", 0L, Collections.<SunReminderEntry>emptyList());
    }

    /**
     * Replaces the stored list and arms it. Malformed input is rejected without touching the
     * old state. Past reminders and reminders beyond 30 days are dropped, the list is sorted by
     * time and capped at 48. The new list is committed before any alarm is changed; if saving
     * fails the old state and its alarms stay untouched.
     */
    synchronized Result replace(String owner, JSONArray reminders) {
        if (reminders == null) return Result.fail("Invalid reminders");
        String cleanOwner = owner == null ? "" : owner;
        long now = clock.now();
        List<SunReminderEntry> incoming = new ArrayList<>();
        Set<Integer> seen = new HashSet<>();
        for (int i = 0; i < reminders.length(); i++) {
            JSONObject raw = reminders.optJSONObject(i);
            SunReminderEntry parsed = SunReminderEntry.fromIncoming(raw);
            if (parsed == null) return Result.fail("Invalid reminders");
            if (!seen.add(parsed.id)) return Result.fail("Duplicate reminder id");
            if (parsed.at <= now || parsed.at > now + HORIZON_MS) continue;
            incoming.add(parsed);
        }
        Collections.sort(
                incoming,
                new Comparator<SunReminderEntry>() {
                    @Override
                    public int compare(SunReminderEntry a, SunReminderEntry b) {
                        int byTime = Long.compare(a.at, b.at);
                        return byTime != 0 ? byTime : Integer.compare(a.id, b.id);
                    }
                });
        if (incoming.size() > MAX_REMINDERS) {
            incoming = new ArrayList<>(incoming.subList(0, MAX_REMINDERS));
        }

        Load previous = load();
        String previousRaw = persistence.read(KEY_PRIMARY);
        long previousGeneration = previous.usable() ? previous.generation : 0L;
        long generation = Math.max(previousGeneration, now) + 1L;
        if (generation <= 0L) generation = 1L;

        List<SunReminderEntry> stamped = new ArrayList<>(incoming.size());
        for (SunReminderEntry entry : incoming) {
            stamped.add(entry.stamp(cleanOwner, generation));
        }
        String serialized = serialize(cleanOwner, generation, stamped);
        if (serialized == null) return Result.fail("Could not encode reminders");
        if (!persist(serialized, previousRaw)) return Result.fail("Could not save reminders");

        // Only after the new list is safely saved change the alarms.
        Set<Integer> newIds = new HashSet<>();
        for (SunReminderEntry entry : stamped) newIds.add(entry.id);
        if (previous.usable()) {
            for (SunReminderEntry old : previous.entries) {
                if (!newIds.contains(old.id)) alarms.cancel(old.id);
            }
        }
        boolean exact = alarms.canScheduleExact();
        for (SunReminderEntry entry : stamped) {
            alarms.arm(entry, exact);
        }
        return Result.ok(stamped.size());
    }

    /**
     * After a reboot or app update the system has dropped every alarm: arm the stored future
     * reminders again with their original owner and generation. Expired entries are pruned.
     * Corrupt storage is reported and left untouched instead of being treated as an empty list.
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
            if (!persist(serialized, previousRaw)) return Result.fail("Could not save reminders");
        }
        boolean exact = alarms.canScheduleExact();
        for (SunReminderEntry entry : future) {
            alarms.arm(entry, exact);
        }
        return Result.ok(future.size());
    }

    /**
     * Called when an alarm fires. Only a reminder still stored with the same id, owner and
     * generation is returned and removed; an alarm from an old list, a previous account or a
     * reused id is ignored. The removal is saved before the notification is shown.
     */
    synchronized Claim claim(int id, String owner, long generation) {
        Load state = load();
        if (!state.usable()) return Claim.none();
        String cleanOwner = owner == null ? "" : owner;
        SunReminderEntry found = null;
        List<SunReminderEntry> remaining = new ArrayList<>();
        for (SunReminderEntry entry : state.entries) {
            if (found == null
                    && entry.id == id
                    && entry.owner.equals(cleanOwner)
                    && entry.generation == generation) {
                found = entry;
            } else {
                remaining.add(entry);
            }
        }
        if (found == null) return Claim.none();

        String serialized = serialize(state.owner, state.generation, remaining);
        boolean saved = false;
        if (serialized != null) {
            String previousRaw = persistence.read(KEY_PRIMARY);
            saved = persist(serialized, previousRaw);
        }
        return new Claim(found, saved);
    }

    /**
     * Saves the new envelope atomically from the caller's point of view: the last valid
     * primary becomes the backup, then the new primary is committed synchronously. A corrupt
     * primary is copied to the diagnostic key instead of being silently dropped.
     */
    private boolean persist(String newRaw, String previousRaw) {
        boolean hadPrevious = previousRaw != null && !previousRaw.trim().isEmpty();
        if (hadPrevious && parseEnvelope(previousRaw) != null) {
            if (!persistence.write(KEY_BACKUP, previousRaw)) return false;
            return persistence.write(KEY_PRIMARY, newRaw);
        }
        if (hadPrevious) {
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
            if (generation < 0L) return null;
            String owner = (String) rawOwner;
            List<SunReminderEntry> entries = new ArrayList<>();
            Set<Integer> ids = new HashSet<>();
            for (int i = 0; i < list.length(); i++) {
                SunReminderEntry entry = SunReminderEntry.fromStored(list.optJSONObject(i));
                if (entry == null) return null;
                if (!entry.owner.equals(owner) || entry.generation != generation) return null;
                if (!ids.add(entry.id)) return null;
                entries.add(entry);
            }
            if (entries.size() > MAX_REMINDERS) return null;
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
