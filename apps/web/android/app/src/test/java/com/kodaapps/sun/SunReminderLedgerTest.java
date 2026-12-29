package com.kodaapps.sun;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

/** JVM tests for the V11-1 reminder rules: no Android device or emulator needed. */
public class SunReminderLedgerTest {
    private static final long NOW = 1_800_000_000_000L;
    private static final long MIN = 60_000L;
    private static final long HOUR = 60 * MIN;
    private static final long DAY = 24 * HOUR;

    static final class MemoryStore implements SunReminderLedger.Persistence {
        final Map<String, String> values = new ConcurrentHashMap<>();
        final List<String> events = Collections.synchronizedList(new ArrayList<String>());
        volatile boolean failWrites = false;
        volatile String failKey = null;

        @Override
        public String read(String key) {
            return values.get(key);
        }

        @Override
        public boolean write(String key, String value) {
            if (failWrites || (failKey != null && failKey.equals(key))) return false;
            values.put(key, value);
            events.add("write:" + key);
            return true;
        }
    }

    static final class FakeAlarms implements SunReminderLedger.Alarms {
        final List<String> events;
        final List<SunReminderEntry> armed = Collections.synchronizedList(new ArrayList<>());
        final List<Integer> cancelled = Collections.synchronizedList(new ArrayList<>());
        volatile boolean exact = true;

        FakeAlarms(List<String> events) {
            this.events = events;
        }

        @Override
        public boolean canScheduleExact() {
            return exact;
        }

        @Override
        public void arm(SunReminderEntry entry, boolean useExact) {
            events.add("arm:" + entry.id + ":" + entry.generation + ":" + entry.owner + ":" + useExact);
            armed.add(entry);
        }

        @Override
        public void cancel(SunReminderEntry entry) {
            events.add("cancel:" + entry.id + ":" + entry.generation + ":" + entry.owner);
            cancelled.add(entry.id);
        }
    }

    static final class FixedClock implements SunReminderLedger.Clock {
        volatile long now;

        FixedClock(long now) {
            this.now = now;
        }

        @Override
        public long now() {
            return now;
        }
    }

    private static JSONObject item(int id, long at, String title) throws JSONException {
        JSONObject out = new JSONObject();
        out.put("id", id);
        out.put("at", at);
        out.put("title", title);
        out.put("body", "body " + id);
        return out;
    }

    private static JSONArray list(JSONObject... items) {
        JSONArray out = new JSONArray();
        for (JSONObject item : items) out.put(item);
        return out;
    }

    private static JSONArray listOf(int count, long startAt, long step) throws JSONException {
        JSONArray out = new JSONArray();
        for (int i = 0; i < count; i++) out.put(item(i + 1, startAt + i * step, "r" + (i + 1)));
        return out;
    }

    @Test
    public void replacePersistsThenArmsFutureRemindersAndCancelsRemovedOnes() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);

        JSONArray input =
                list(
                        item(2, NOW + 3 * HOUR, "later"),
                        item(1, NOW + 2 * HOUR, "soon"),
                        item(3, NOW - 1, "past"));
        SunReminderLedger.Result first = ledger.replace("acct-a", input);
        assertTrue(first.ok);
        assertEquals(2, first.count);
        assertEquals(2, alarms.armed.size());
        assertEquals("soon", alarms.armed.get(0).title);
        assertEquals("later", alarms.armed.get(1).title);
        assertEquals("acct-a", alarms.armed.get(0).owner);
        assertTrue(alarms.armed.get(0).generation > NOW);
        assertEquals(alarms.armed.get(0).generation, alarms.armed.get(1).generation);

        SunReminderLedger.Load saved = ledger.load();
        assertEquals(SunReminderLedger.LoadStatus.OK, saved.status);
        assertEquals("acct-a", saved.owner);
        assertEquals(2, saved.entries.size());
        assertEquals(saved.generation, alarms.armed.get(0).generation);

        // The new list is written before any alarm is touched.
        int lastWrite = store.events.lastIndexOf("write:" + SunReminderLedger.KEY_PRIMARY);
        int firstAlarm = -1;
        for (int i = 0; i < store.events.size(); i++) {
            String event = store.events.get(i);
            if (event.startsWith("arm:") || event.startsWith("cancel:")) {
                firstAlarm = i;
                break;
            }
        }
        assertTrue(firstAlarm > lastWrite);

        alarms.armed.clear();
        alarms.cancelled.clear();
        store.events.clear();
        SunReminderLedger.Result second =
                ledger.replace("acct-a", list(item(1, NOW + 4 * HOUR, "moved")));
        assertTrue(second.ok);
        // Every old alarm has the old generation identity and is cancelled; the new list is
        // then armed with the new identity (the reused id 1 included).
        assertEquals(java.util.Arrays.asList(1, 2), alarms.cancelled);
        assertEquals(1, alarms.armed.size());
        assertEquals("moved", alarms.armed.get(0).title);
        assertTrue(alarms.armed.get(0).generation > saved.generation);
    }

    @Test
    public void syncKeepsDueAlarmWithoutRearmingItAndAcceptsLateDeliveryOnce() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        JSONObject due = item(1, NOW + MIN, "due");
        assertTrue(ledger.replace("a", list(due)).ok);
        SunReminderEntry original = alarms.armed.get(0);

        clock.now += MIN + 33_000;
        assertTrue(ledger.replace("a", list(due, item(2, NOW + HOUR, "future"))).ok);
        assertFalse(alarms.cancelled.contains(original.id));
        assertEquals(2, alarms.armed.size());
        assertEquals(2, alarms.armed.get(1).id);
        assertNotNull(ledger.claim(original.id, original.owner, original.generation).entry);
        assertNull(ledger.claim(original.id, original.owner, original.generation).entry);
        assertTrue(ledger.replace("a", list(due)).ok);
        assertTrue(ledger.load().entries.isEmpty());
    }

    @Test
    public void reminderShownEarlyIsNotArmedAgainUnlessItsGuardiaMoves() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        JSONArray same = list(item(1, NOW + HOUR, "same"));
        assertTrue(ledger.replace("a", same).ok);
        SunReminderEntry original = alarms.armed.get(0);

        clock.now = NOW + HOUR - 8 * MIN;
        assertNotNull(ledger.claim(original.id, original.owner, original.generation).entry);
        assertNull(ledger.claim(original.id, original.owner, original.generation).entry);

        // The app opens before the reminder's time, also after a restart: it stays shown once.
        SunReminderLedger reopened = new SunReminderLedger(store, alarms, clock);
        assertEquals(0, reopened.replace("a", same).count);
        assertEquals(1, alarms.armed.size());
        clock.now = NOW + HOUR + MIN;
        assertEquals(0, reopened.replace("a", same).count);
        assertEquals(1, alarms.armed.size());

        // Moved guardia: a new time is a new reminder, and the old alarm stays dead.
        clock.now = NOW + HOUR - 5 * MIN;
        assertEquals(1, reopened.replace("a", list(item(1, NOW + 2 * HOUR, "moved"))).count);
        assertEquals(NOW + 2 * HOUR, alarms.armed.get(1).at);
        assertNull(reopened.claim(original.id, original.owner, original.generation).entry);

        // Another account never inherits what the first one was shown.
        assertEquals(1, reopened.replace("b", same).count);
    }

    @Test
    public void movedGuardiaCancelsItsAlarmInsideTheEarlyWindow() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        assertTrue(ledger.replace("a", list(item(1, NOW + HOUR, "old"))).ok);
        SunReminderEntry original = alarms.armed.get(0);
        clock.now = NOW + HOUR - 8 * MIN;
        assertTrue(ledger.replace("a", list(item(1, NOW + 3 * HOUR, "moved"))).ok);
        assertTrue(alarms.cancelled.contains(original.id));
        assertNull(ledger.claim(original.id, original.owner, original.generation).entry);
        assertEquals("moved", ledger.load().entries.get(0).title);
    }

    @Test
    public void movedDueAlarmIsCancelledAndItsOldDeliveryRejected() throws Exception {
        assertDueAlarmInvalidated("a", list(item(1, NOW + HOUR, "moved")));
    }

    @Test
    public void deletedOrDisabledDueAlarmIsCancelledAndItsDeliveryRejected() throws Exception {
        assertDueAlarmInvalidated("a", new JSONArray());
    }

    @Test
    public void accountSwitchCannotRetainDueAlarmEvenWithSameIdAndTime() throws Exception {
        assertDueAlarmInvalidated("b", list(item(1, NOW + MIN, "due")));
    }

    private void assertDueAlarmInvalidated(String nextOwner, JSONArray next) throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        assertTrue(ledger.replace("a", list(item(1, NOW + MIN, "due"))).ok);
        SunReminderEntry original = alarms.armed.get(0);

        clock.now += MIN;
        assertTrue(ledger.replace(nextOwner, next).ok);
        assertTrue(alarms.cancelled.contains(original.id));
        assertNull(ledger.claim(original.id, original.owner, original.generation).entry);
    }

    @Test
    public void coldStartSyncDoesNotArmPreviouslyUnknownPastReminders() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));

        assertTrue(ledger.replace("a", list(item(1, NOW, "due"))).ok);
        assertEquals(0, ledger.load().entries.size());
        assertTrue(alarms.armed.isEmpty());
    }

    @Test
    public void coldStartIgnoresFullBatchOfUnknownDueCandidatesAndArmsFuture() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));
        JSONArray input = listOf(SunReminderLedger.MAX_STORED, NOW - MIN, 0);
        input.put(item(501, NOW + MIN, "future"));

        assertEquals(1, ledger.replace("a", input).count);
        assertEquals(1, alarms.armed.size());
        assertEquals(501, alarms.armed.get(0).id);
    }

    @Test
    public void fullBatchOfKnownDueCandidatesKeepsFutureAndAcceptsLateDeliveryOnce()
            throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        JSONArray input = listOf(SunReminderLedger.MAX_STORED - 1, NOW + MIN, 0);
        input.put(item(501, NOW + 2 * MIN, "existing future"));
        assertTrue(ledger.replace("a", input).ok);
        SunReminderEntry original = alarms.armed.get(0);

        clock.now += MIN + 33_000;
        input.put(item(500, NOW + MIN, "unknown due"));
        input.put(item(502, NOW + 3 * MIN, "new future"));
        assertEquals(501, ledger.replace("a", input).count);
        assertEquals(501, alarms.armed.get(alarms.armed.size() - 2).id);
        assertEquals(502, alarms.armed.get(alarms.armed.size() - 1).id);
        assertEquals(501, ledger.load().entries.size());
        assertNotNull(ledger.claim(original.id, original.owner, original.generation).entry);
        assertNull(ledger.claim(original.id, original.owner, original.generation).entry);
    }

    @Test
    public void rearmPrunesRetainedDueDeliveryAndArmsOnlyFutureReminders() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        JSONObject due = item(1, NOW + MIN, "due");
        JSONObject future = item(2, NOW + HOUR, "future");
        assertTrue(ledger.replace("a", list(due, future)).ok);
        SunReminderEntry original = alarms.armed.get(0);
        clock.now += MIN + 33_000;
        assertTrue(ledger.replace("a", list(due, future)).ok);

        FakeAlarms rebootedAlarms = new FakeAlarms(store.events);
        SunReminderLedger rebooted = new SunReminderLedger(store, rebootedAlarms, clock);
        assertEquals(1, rebooted.rearm().count);
        assertEquals(2, rebootedAlarms.armed.get(0).id);
        assertEquals(1, rebootedAlarms.armed.size());
        assertNull(rebooted.claim(original.id, original.owner, original.generation).entry);
    }

    @Test
    public void exactAlarmIsUsedOnlyWhenAllowed() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        alarms.exact = false;
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));
        assertTrue(ledger.replace("a", list(item(1, NOW + HOUR, "r"))).ok);
        assertTrue(store.events.contains("arm:1:" + ledger.load().generation + ":a:false"));
    }

    @Test
    public void storesFullReserveAndArmsOnlyFortyEightInsideHorizon() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));

        JSONArray input = listOf(60, NOW + HOUR, HOUR);
        input.put(item(999, NOW + 31 * DAY, "beyond horizon"));
        input.put(item(998, NOW + 30 * DAY, "boundary"));

        SunReminderLedger.Result result = ledger.replace("a", input);
        assertTrue(result.ok);
        // The full upcoming list is kept as reserve; only 48 alarms inside 30 days are armed.
        assertEquals(62, result.count);
        SunReminderLedger.Load load = ledger.load();
        assertEquals(62, load.entries.size());
        assertEquals(48, alarms.armed.size());
        assertEquals(1, alarms.armed.get(0).id);
        assertEquals(48, alarms.armed.get(47).id);
        long previous = 0;
        for (SunReminderEntry entry : alarms.armed) {
            assertTrue(entry.at <= NOW + 30 * DAY);
            assertTrue(entry.at >= previous);
            previous = entry.at;
        }
        boolean hasBoundary = false;
        boolean hasFar = false;
        for (SunReminderEntry entry : load.entries) {
            if (entry.id == 998) hasBoundary = true;
            if (entry.id == 999) hasFar = true;
        }
        assertTrue(hasBoundary);
        assertTrue(hasFar);
    }

    @Test
    public void refillsReserveWhenAlarmFiresWithAppClosed() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        assertTrue(ledger.replace("a", listOf(60, NOW + HOUR, HOUR)).ok);
        long generation = ledger.load().generation;
        assertEquals(48, alarms.armed.size());

        // First alarm fires at its own time; reminder 49 enters the armed window without the app.
        clock.now = NOW + HOUR;
        alarms.armed.clear();
        SunReminderLedger.Claim claim = ledger.claim(1, "a", generation);
        assertNotNull(claim.entry);
        assertTrue(claim.saved);
        assertEquals(59, ledger.load().entries.size());
        boolean refilled49 = false;
        boolean refilled50 = false;
        for (SunReminderEntry entry : alarms.armed) {
            if (entry.id == 49) refilled49 = true;
            if (entry.id == 50) refilled50 = true;
        }
        // The first 48 future reminders after id 1 are 2..49; id 50 stays in reserve.
        assertTrue(refilled49);
        assertFalse(refilled50);
        assertEquals(SunReminderLedger.MAX_ARMED, alarms.armed.size());
    }

    @Test
    public void earliestReserveBeyondHorizonIsArmedSoRemoteListKeepsFiring() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);

        // Both are beyond 30 days; the earliest one is armed at its own time as the refill wake.
        assertTrue(
                ledger.replace(
                                "a",
                                list(
                                        item(1, NOW + 40 * DAY, "far1"),
                                        item(2, NOW + 71 * DAY, "far2")))
                        .ok);
        assertEquals(2, ledger.load().entries.size());
        assertEquals(1, alarms.armed.size());
        assertEquals(1, alarms.armed.get(0).id);
        long generation = ledger.load().generation;

        // When it fires 40 days later, the next reserve is armed with the app still closed.
        clock.now = NOW + 40 * DAY;
        alarms.armed.clear();
        SunReminderLedger.Claim first = ledger.claim(1, "a", generation);
        assertNotNull(first.entry);
        assertEquals(1, alarms.armed.size());
        assertEquals(2, alarms.armed.get(0).id);

        clock.now = NOW + 71 * DAY;
        alarms.armed.clear();
        SunReminderLedger.Claim second = ledger.claim(2, "a", generation);
        assertNotNull(second.entry);
        assertTrue(ledger.load().entries.isEmpty());
    }

    @Test
    public void simultaneousBatchBeyondFortyEightDrainsInCascade() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);

        long at = NOW + 2 * HOUR;
        JSONArray input = new JSONArray();
        for (int id = 1; id <= 60; id++) input.put(item(id, at, "batch " + id));
        SunReminderLedger.Result result = ledger.replace("a", input);
        assertTrue(result.ok);
        assertEquals(60, result.count);
        assertEquals(60, ledger.load().entries.size());
        assertEquals(SunReminderLedger.MAX_ARMED, alarms.armed.size());
        assertEquals(1, alarms.armed.get(0).id);
        assertEquals(48, alarms.armed.get(47).id);
        long generation = ledger.load().generation;

        // The system delivers the first alarm a few minutes late: the remaining reminders of
        // the same timestamp are already <= now and must still be armed in cascade.
        clock.now = at + 5 * MIN;
        for (int id = 1; id <= 60; id++) {
            alarms.armed.clear();
            SunReminderLedger.Claim claim = ledger.claim(id, "a", generation);
            assertNotNull("reminder " + id + " should still fire", claim.entry);
            assertTrue(claim.saved);
            if (id + 48 <= 60) {
                boolean nextInBatchArmed = false;
                for (SunReminderEntry entry : alarms.armed) {
                    if (entry.id == id + 48) nextInBatchArmed = true;
                }
                assertTrue("reminder " + (id + 48) + " must be armed", nextInBatchArmed);
            }
            assertTrue(alarms.armed.size() <= SunReminderLedger.MAX_ARMED);
        }
        assertTrue(ledger.load().entries.isEmpty());
    }

    @Test
    public void outOfOrderDeliveryRearmsEarlierRemindersFromReserve() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);

        // 60 reminders at distinct hourly times: 1..48 armed, 49..60 held in reserve.
        assertTrue(ledger.replace("a", listOf(60, NOW + HOUR, HOUR)).ok);
        long generation = ledger.load().generation;
        assertEquals(48, alarms.armed.size());
        assertEquals(1, alarms.armed.get(0).id);
        assertEquals(48, alarms.armed.get(47).id);

        // The alarm for 48 arrives first, before the earlier 1..47: those earlier reminders are
        // already due but still stored, so the refill must rearm them instead of skipping to 49.
        clock.now = NOW + 48 * HOUR + 5 * MIN;
        alarms.armed.clear();
        SunReminderLedger.Claim late = ledger.claim(48, "a", generation);
        assertNotNull(late.entry);
        assertTrue(late.saved);
        assertEquals(SunReminderLedger.MAX_ARMED, alarms.armed.size());
        for (int id = 1; id <= 47; id++) {
            assertTrue("earlier reminder " + id + " must be rearmed", containsId(alarms.armed, id));
        }
        assertTrue("next reserve reminder 49 must be armed", containsId(alarms.armed, 49));
        assertFalse("50 must still wait in reserve", containsId(alarms.armed, 50));

        // Now the system delivers the earlier alarms in reverse order. Every step must keep the
        // remaining earlier reminders in the armed window until all due reminders drain.
        for (int id = 47; id >= 1; id--) {
            alarms.armed.clear();
            SunReminderLedger.Claim claim = ledger.claim(id, "a", generation);
            assertNotNull("reminder " + id + " should still fire", claim.entry);
            assertTrue(claim.saved);
            assertEquals(Math.min(SunReminderLedger.MAX_ARMED, 11 + id), alarms.armed.size());
            for (int earlier = 1; earlier < id; earlier++) {
                assertTrue(
                        "reminder " + earlier + " must stay armed after " + id,
                        containsId(alarms.armed, earlier));
            }
        }
        assertEquals(12, ledger.load().entries.size());
        for (int id = 49; id <= 60; id++) {
            assertNotNull(
                    "reserve reminder " + id + " must fire",
                    ledger.claim(id, "a", generation).entry);
        }
        assertTrue(ledger.load().entries.isEmpty());
    }

    private static boolean containsId(List<SunReminderEntry> entries, int id) {
        for (SunReminderEntry entry : entries) {
            if (entry.id == id) return true;
        }
        return false;
    }

    @Test
    public void rearmRefillsWindowFromStoredReserveAfterReboot() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        assertTrue(ledger.replace("a", listOf(60, NOW + HOUR, HOUR)).ok);

        // Simulate a reboot ten hours later: the first ten reminders are already past.
        clock.now = NOW + 10 * HOUR + MIN;
        alarms.armed.clear();
        SunReminderLedger.Result result = ledger.rearm();
        assertTrue(result.ok);
        assertEquals(50, result.count);
        assertEquals(50, ledger.load().entries.size());
        assertEquals(48, alarms.armed.size());
        assertEquals(11, alarms.armed.get(0).id);
        assertEquals(58, alarms.armed.get(47).id);
    }

    @Test
    public void sameAccountReusedIdWithOldGenerationCannotNotifyOrRemoveNewReminder()
            throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));

        assertTrue(ledger.replace("a", list(item(7, NOW + 2 * HOUR, "old"))).ok);
        SunReminderEntry old = ledger.load().entries.get(0);
        assertTrue(ledger.replace("a", list(item(7, NOW + 5 * HOUR, "new"))).ok);
        SunReminderEntry current = ledger.load().entries.get(0);
        assertTrue(current.generation > old.generation);

        // The old alarm reusing id 7 with the old generation is ignored and removes nothing.
        assertNull(ledger.claim(7, "a", old.generation).entry);
        assertEquals(1, ledger.load().entries.size());
        assertEquals("new", ledger.load().entries.get(0).title);
        assertEquals(current.generation, ledger.load().generation);

        // Only the exact new account + id + generation claims and removes the new reminder.
        SunReminderLedger.Claim ok = ledger.claim(7, "a", current.generation);
        assertNotNull(ok.entry);
        assertEquals("new", ok.entry.title);
        assertTrue(ledger.load().entries.isEmpty());
    }

    @Test
    public void rejectsMalformedInputWithoutChangingPreviousState() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));
        assertTrue(ledger.replace("a", list(item(1, NOW + HOUR, "keep"))).ok);
        String before = store.values.get(SunReminderLedger.KEY_PRIMARY);
        int armedBefore = alarms.armed.size();

        JSONArray missingTitle = new JSONArray();
        JSONObject broken = item(2, NOW + 2 * HOUR, "x");
        broken.remove("title");
        missingTitle.put(broken);
        assertFalse(ledger.replace("a", missingTitle).ok);

        JSONArray duplicate = list(item(3, NOW + HOUR, "x"), item(3, NOW + 2 * HOUR, "y"));
        assertFalse(ledger.replace("a", duplicate).ok);

        JSONArray wrongType = new JSONArray();
        JSONObject badTime = item(4, NOW + HOUR, "x");
        badTime.put("at", "tomorrow");
        wrongType.put(badTime);
        assertFalse(ledger.replace("a", wrongType).ok);

        assertFalse(ledger.replace("a", null).ok);
        assertFalse(ledger.replace("a", new JSONArray().put("not an object")).ok);

        assertEquals(before, store.values.get(SunReminderLedger.KEY_PRIMARY));
        assertEquals(armedBefore, alarms.armed.size());
        assertEquals(1, ledger.load().entries.size());
        assertEquals("keep", ledger.load().entries.get(0).title);
    }

    @Test
    public void failedSaveKeepsOldListAndAlarms() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));
        assertTrue(ledger.replace("a", list(item(1, NOW + HOUR, "old"))).ok);
        String before = store.values.get(SunReminderLedger.KEY_PRIMARY);
        alarms.armed.clear();
        alarms.cancelled.clear();

        store.failKey = SunReminderLedger.KEY_PRIMARY;
        SunReminderLedger.Result failed =
                ledger.replace("a", list(item(2, NOW + 2 * HOUR, "new")));
        assertFalse(failed.ok);
        assertNotNull(failed.error);
        assertEquals(before, store.values.get(SunReminderLedger.KEY_PRIMARY));
        assertEquals(0, alarms.armed.size());
        assertEquals(0, alarms.cancelled.size());
        assertEquals("old", ledger.load().entries.get(0).title);

        store.failKey = null;
        store.failWrites = true;
        assertFalse(ledger.replace("a", list(item(2, NOW + 2 * HOUR, "new"))).ok);
        assertEquals("old", ledger.load().entries.get(0).title);
        assertEquals(0, alarms.armed.size());

        store.failWrites = false;
        assertTrue(ledger.replace("a", list(item(2, NOW + 2 * HOUR, "new"))).ok);
        assertEquals(1, alarms.armed.size());
        assertEquals("new", alarms.armed.get(0).title);
        assertEquals(Collections.singletonList(1), alarms.cancelled);
    }

    @Test
    public void corruptPrimaryRecoversFromBackupWithoutBecomingAnEmptyList() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        assertTrue(ledger.replace("a", list(item(1, NOW + HOUR, "first"))).ok);
        assertTrue(ledger.replace("a", list(item(2, NOW + 2 * HOUR, "second"))).ok);
        long generation = ledger.load().generation;

        // Primary damaged: backup holds the previous valid envelope (id 1, same owner).
        store.values.put(SunReminderLedger.KEY_PRIMARY, "{broken");
        SunReminderLedger.Load recovered = ledger.load();
        assertEquals(SunReminderLedger.LoadStatus.RECOVERED, recovered.status);
        assertEquals("a", recovered.owner);
        assertEquals(1, recovered.entries.size());
        assertEquals(1, recovered.entries.get(0).id);
        assertTrue(recovered.generation > 0);

        alarms.armed.clear();
        assertTrue(ledger.rearm().ok);
        assertEquals(1, alarms.armed.size());
        assertEquals(1, alarms.armed.get(0).id);
        assertEquals(recovered.generation, alarms.armed.get(0).generation);
        assertEquals("{broken", store.values.get(SunReminderLedger.KEY_PRIMARY));

        SunReminderLedger.Claim claimed =
                ledger.claim(1, "a", recovered.generation);
        assertNotNull(claimed.entry);
        assertTrue(claimed.saved);
        assertEquals(SunReminderLedger.LoadStatus.OK, ledger.load().status);
        assertTrue(ledger.load().entries.isEmpty());
        assertEquals("{broken", store.values.get(SunReminderLedger.KEY_CORRUPT));
        assertTrue(store.values.containsKey(SunReminderLedger.KEY_BACKUP));
        assertTrue(generation > 0);
    }

    @Test
    public void corruptPrimaryAndBackupAreReportedNotOverwrittenAsEmpty() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        assertTrue(ledger.replace("a", list(item(1, NOW + HOUR, "old"))).ok);
        long oldGeneration = ledger.load().generation;
        store.values.put(SunReminderLedger.KEY_PRIMARY, "{broken");
        store.values.put(SunReminderLedger.KEY_BACKUP, "also broken");

        SunReminderLedger.Load corrupt = ledger.load();
        assertEquals(SunReminderLedger.LoadStatus.CORRUPT, corrupt.status);
        alarms.armed.clear();
        SunReminderLedger.Result rearm = ledger.rearm();
        assertFalse(rearm.ok);
        assertNotNull(rearm.error);
        assertEquals("{broken", store.values.get(SunReminderLedger.KEY_PRIMARY));
        assertEquals(0, alarms.armed.size());
        assertNull(ledger.claim(1, "a", oldGeneration).entry);

        // A new valid sync recovers the store with a generation newer than the old alarms.
        clock.now = NOW + DAY;
        SunReminderLedger.Result replaced =
                ledger.replace("a", list(item(2, clock.now + HOUR, "fresh")));
        assertTrue(replaced.ok);
        assertEquals(SunReminderLedger.LoadStatus.OK, ledger.load().status);
        assertTrue(ledger.load().generation > oldGeneration);
        assertNull(ledger.claim(1, "a", oldGeneration).entry);
    }

    @Test
    public void accountSwitchAndClearRejectOldAccountAlarms() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));

        assertTrue(ledger.replace("acct-a", list(item(7, NOW + 2 * HOUR, "a"))).ok);
        SunReminderEntry old = ledger.load().entries.get(0);
        assertTrue(ledger.replace("acct-b", list(item(7, NOW + 3 * HOUR, "b"))).ok);
        SunReminderEntry current = ledger.load().entries.get(0);
        assertTrue(current.generation > old.generation);
        assertEquals("acct-b", current.owner);

        // The old account alarm with the same id cannot show after the switch.
        assertNull(ledger.claim(7, "acct-a", old.generation).entry);
        assertNull(ledger.claim(7, "acct-b", old.generation).entry);
        assertNull(ledger.claim(7, "intruder", current.generation).entry);
        SunReminderLedger.Claim ok = ledger.claim(7, "acct-b", current.generation);
        assertNotNull(ok.entry);
        assertEquals("b", ok.entry.title);
        assertNull(ledger.claim(7, "acct-b", current.generation).entry);

        // Clearing the list also invalidates the alarms that were armed before.
        assertTrue(ledger.replace("acct-b", list(item(8, NOW + 2 * HOUR, "x"))).ok);
        SunReminderEntry armed = ledger.load().entries.get(0);
        assertTrue(ledger.replace("acct-b", new JSONArray()).ok);
        assertNull(ledger.claim(8, "acct-b", armed.generation).entry);
        assertTrue(alarms.cancelled.contains(8));
    }

    @Test
    public void accountSwitchBackupNeverRestoresOldAccount() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));

        assertTrue(ledger.replace("acct-a", list(item(7, NOW + 2 * HOUR, "a"))).ok);
        long oldGenA = ledger.load().generation;
        assertTrue(
                ledger.replace(
                                "acct-b",
                                list(item(8, NOW + 3 * HOUR, "b"), item(9, NOW + 4 * HOUR, "b2")))
                        .ok);
        long genB = ledger.load().generation;

        // Primary damaged after the switch: the backup must be acct-b's list, not acct-a's.
        store.values.put(SunReminderLedger.KEY_PRIMARY, "{broken");
        SunReminderLedger.Load recovered = ledger.load();
        assertEquals(SunReminderLedger.LoadStatus.RECOVERED, recovered.status);
        assertEquals("acct-b", recovered.owner);
        assertEquals(genB, recovered.generation);
        assertEquals(2, recovered.entries.size());
        for (SunReminderEntry entry : recovered.entries) assertEquals("acct-b", entry.owner);
        assertEquals(8, recovered.entries.get(0).id);

        assertNull(ledger.claim(7, "acct-a", oldGenA).entry);
        assertNull(ledger.claim(7, "acct-a", genB).entry);
        assertEquals(2, ledger.load().entries.size());

        SunReminderLedger.Claim ok = ledger.claim(8, "acct-b", genB);
        assertNotNull(ok.entry);
        assertEquals("b", ok.entry.title);
        assertEquals(1, ledger.load().entries.size());
        assertEquals(9, ledger.load().entries.get(0).id);
    }

    @Test
    public void interruptedAccountSwitchNeverRestoresOldAccount() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));
        assertTrue(ledger.replace("acct-a", list(item(7, NOW + 2 * HOUR, "a"))).ok);
        long genA = ledger.load().generation;

        // Crash after writing the active owner B but before the primary list committed: the
        // primary still holds acct-a and the backup also holds acct-a.
        store.values.put(SunReminderLedger.KEY_ACTIVE_OWNER, "acct-b");
        SunReminderLedger.Load blocked = ledger.load();
        assertEquals(SunReminderLedger.LoadStatus.CORRUPT, blocked.status);
        assertNull(ledger.claim(7, "acct-a", genA).entry);
        assertNull(ledger.claim(7, "acct-b", genA).entry);
        assertTrue(ledger.load().entries.isEmpty());

        // A new sync for B recovers the store with a generation newer than the rejected A list.
        assertTrue(ledger.replace("acct-b", list(item(8, NOW + 3 * HOUR, "b"))).ok);
        SunReminderLedger.Load fresh = ledger.load();
        assertEquals(SunReminderLedger.LoadStatus.OK, fresh.status);
        assertEquals("acct-b", fresh.owner);
        assertTrue(fresh.generation > genA);
        assertEquals(1, fresh.entries.size());
        assertEquals(8, fresh.entries.get(0).id);
        assertNull(ledger.claim(7, "acct-a", genA).entry);
        assertEquals(1, ledger.load().entries.size());
    }

    @Test
    public void rearmAfterRebootRestoresFutureOnlyWithSameGeneration() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        FixedClock clock = new FixedClock(NOW);
        SunReminderLedger first = new SunReminderLedger(store, alarms, clock);
        assertTrue(
                first.replace(
                                "a",
                                list(
                                        item(1, NOW + HOUR, "soon"),
                                        item(2, NOW + 2 * HOUR, "later")))
                        .ok);
        long generation = first.load().generation;
        SunReminderEntry fired = first.claim(1, "a", generation).entry;
        assertNotNull(fired);

        // Simulate reboot with a brand new ledger over the same storage, after the first time passed.
        clock.now = NOW + HOUR + MIN;
        alarms.armed.clear();
        SunReminderLedger rebooted = new SunReminderLedger(store, alarms, clock);
        SunReminderLedger.Result result = rebooted.rearm();
        assertTrue(result.ok);
        assertEquals(1, result.count);
        assertEquals(1, alarms.armed.size());
        assertEquals(2, alarms.armed.get(0).id);
        assertEquals(generation, alarms.armed.get(0).generation);
        assertEquals("a", alarms.armed.get(0).owner);
        assertEquals(1, rebooted.load().entries.size());
        assertEquals(generation, rebooted.load().generation);

        // Later, when the remaining reminder also expired, rearm prunes it instead of arming it.
        clock.now = NOW + 3 * HOUR;
        alarms.armed.clear();
        SunReminderLedger.Result expired = rebooted.rearm();
        assertTrue(expired.ok);
        assertEquals(0, expired.count);
        assertEquals(0, alarms.armed.size());
        assertTrue(rebooted.load().entries.isEmpty());
        assertEquals(generation, rebooted.load().generation);
    }

    @Test
    public void claimPersistsRemovalAndReportsSaveFailure() throws Exception {
        MemoryStore store = new MemoryStore();
        FakeAlarms alarms = new FakeAlarms(store.events);
        SunReminderLedger ledger = new SunReminderLedger(store, alarms, new FixedClock(NOW));
        assertTrue(
                ledger.replace(
                                "a",
                                list(
                                        item(1, NOW + HOUR, "one"),
                                        item(2, NOW + 2 * HOUR, "two")))
                        .ok);
        long generation = ledger.load().generation;
        store.failWrites = true;
        SunReminderLedger.Claim unsaved = ledger.claim(1, "a", generation);
        assertNotNull(unsaved.entry);
        assertFalse(unsaved.saved);
        assertEquals(2, ledger.load().entries.size());

        store.failWrites = false;
        SunReminderLedger.Claim saved = ledger.claim(1, "a", generation);
        assertNotNull(saved.entry);
        assertTrue(saved.saved);
        assertEquals(1, ledger.load().entries.size());
        assertEquals(2, ledger.load().entries.get(0).id);
        assertNull(ledger.claim(1, "a", generation).entry);
    }

    @Test
    public void concurrentReplaceAndClaimsNeverLoseUpdatesOrNotifyTwice() throws Exception {
        final MemoryStore store = new MemoryStore();
        final FakeAlarms alarms = new FakeAlarms(store.events);
        final FixedClock clock = new FixedClock(NOW);
        final SunReminderLedger ledger = new SunReminderLedger(store, alarms, clock);
        final int writers = 2;
        final int iterations = 40;

        ExecutorService pool = Executors.newFixedThreadPool(6);
        try {
            final CountDownLatch start = new CountDownLatch(1);
            List<Future<?>> futures = new ArrayList<>();
            for (int w = 0; w < writers; w++) {
                final int writer = w;
                futures.add(
                        pool.submit(
                                () -> {
                                    start.await();
                                    for (int i = 0; i < iterations; i++) {
                                        String owner = writer == 0 ? "acct-a" : "acct-b";
                                        int base = writer == 0 ? 1 : 100;
                                        JSONArray list = new JSONArray();
                                        try {
                                            for (int j = 0; j < 5; j++) {
                                                list.put(item(base + j, NOW + (j + 1) * HOUR + i, "w" + writer));
                                            }
                                        } catch (JSONException ex) {
                                            throw new RuntimeException(ex);
                                        }
                                        SunReminderLedger.Result result = ledger.replace(owner, list);
                                        if (!result.ok) throw new AssertionError(result.error);
                                    }
                                    return null;
                                }));
            }
            for (int r = 0; r < 3; r++) {
                futures.add(
                        pool.submit(
                                () -> {
                                    start.await();
                                    for (int i = 0; i < iterations * 2; i++) {
                                        // Claim attempts with stale generations must stay harmless.
                                        ledger.claim(1 + (i % 5), "acct-a", NOW);
                                        ledger.claim(100 + (i % 5), "acct-b", NOW);
                                        ledger.rearm();
                                    }
                                    return null;
                                }));
            }
            start.countDown();
            for (Future<?> future : futures) future.get(30, TimeUnit.SECONDS);

            SunReminderLedger.Load load = ledger.load();
            assertEquals(SunReminderLedger.LoadStatus.OK, load.status);
            assertFalse(load.entries.isEmpty());
            assertTrue(load.entries.size() <= 5);
            // First replace: NOW + 1; each of the 80 replaces advances the generation by one.
            assertEquals(NOW + writers * iterations, load.generation);
            Set<Integer> ids = new java.util.HashSet<>();
            for (SunReminderEntry entry : load.entries) {
                assertTrue(ids.add(entry.id));
                assertEquals(load.generation, entry.generation);
                assertEquals(load.owner, entry.owner);
            }
            assertTrue(
                    ledger.replace(
                                    "final",
                                    list(item(999, NOW + 10 * HOUR, "final")))
                            .ok);
            assertEquals(load.generation + 1, ledger.load().generation);
            assertNotNull(ledger.claim(999, "final", ledger.load().generation).entry);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    public void concurrentClaimsForSameAlarmShowItOnce() throws Exception {
        final MemoryStore store = new MemoryStore();
        final FakeAlarms alarms = new FakeAlarms(store.events);
        final SunReminderLedger ledger =
                new SunReminderLedger(store, alarms, new FixedClock(NOW));
        assertTrue(ledger.replace("a", list(item(42, NOW + HOUR, "once"))).ok);
        final long generation = ledger.load().generation;
        final int threads = 8;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            final CountDownLatch start = new CountDownLatch(1);
            final AtomicInteger winners = new AtomicInteger();
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                futures.add(
                        pool.submit(
                                () -> {
                                    start.await();
                                    if (ledger.claim(42, "a", generation).entry != null) {
                                        winners.incrementAndGet();
                                    }
                                    return null;
                                }));
            }
            start.countDown();
            for (Future<?> future : futures) future.get(30, TimeUnit.SECONDS);
            assertEquals(1, winners.get());
            assertTrue(ledger.load().entries.isEmpty());
        } finally {
            pool.shutdownNow();
        }
    }
}
