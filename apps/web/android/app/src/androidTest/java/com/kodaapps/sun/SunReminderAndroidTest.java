package com.kodaapps.sun;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Device/emulator tests for the Android-specific behavior that pure JVM tests cannot prove:
 * PendingIntent identity per account + id + generation, cancellation of old identities, stale
 * broadcasts ignored by the real receiver and the store lock held during notification.
 */
@RunWith(AndroidJUnit4.class)
public class SunReminderAndroidTest {
    private static final String PREFS = "sun_reminders";
    private static final long HOUR = 60L * 60 * 1000;
    private Context context;

    @Before
    public void setUp() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        cleanup();
    }

    @After
    public void tearDown() {
        cleanup();
    }

    private void cleanup() {
        SunReminderLedger.Load state = SunReminderStore.load(context);
        if (state.usable()) {
            for (SunReminderEntry entry : state.entries) {
                PendingIntent pending = SunReminderStore.existingPending(context, entry);
                if (pending != null) pending.cancel();
                PendingIntent window = SunReminderStore.existingWindowPending(context, entry);
                if (window != null) window.cancel();
            }
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().commit();
    }

    private static SunReminderEntry entry(int id, String owner, long generation, String title) {
        long at = System.currentTimeMillis() + HOUR;
        return new SunReminderEntry(id, at, title, "body", owner, generation);
    }

    private static JSONObject reminder(int id, long at, String title) throws JSONException {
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

    @Test
    public void pendingIntentIdentityIsDistinctPerAccountIdAndGeneration() {
        SunReminderEntry oldEntry = entry(7, "android-test-1a", 1L, "old");
        SunReminderEntry newGeneration = entry(7, "android-test-1a", 2L, "new");
        SunReminderEntry otherAccount = entry(7, "android-test-1b", 2L, "other");
        SunReminderEntry otherId = entry(8, "android-test-1a", 2L, "other id");

        assertFalse(
                SunReminderStore.intentFor(context, oldEntry)
                        .filterEquals(SunReminderStore.intentFor(context, newGeneration)));
        assertFalse(
                SunReminderStore.intentFor(context, newGeneration)
                        .filterEquals(SunReminderStore.intentFor(context, otherAccount)));
        assertFalse(
                SunReminderStore.intentFor(context, newGeneration)
                        .filterEquals(SunReminderStore.intentFor(context, otherId)));

        PendingIntent oldPending = SunReminderStore.pending(context, oldEntry);
        PendingIntent newPending = SunReminderStore.pending(context, newGeneration);
        PendingIntent otherPending = SunReminderStore.pending(context, otherAccount);
        assertNotNull(oldPending);
        assertNotNull(newPending);
        assertNotNull(otherPending);
        assertFalse(oldPending.equals(newPending));
        assertFalse(newPending.equals(otherPending));

        oldPending.cancel();
        newPending.cancel();
        otherPending.cancel();
    }

    @Test
    public void replaceCancelsOldIdentitiesAndStaleBroadcastCannotRemoveNewReminder()
            throws Exception {
        long now = System.currentTimeMillis();
        final String owner = "android-test-2";
        JSONArray first =
                list(reminder(1, now + 2 * HOUR, "old1"), reminder(2, now + 3 * HOUR, "old2"));
        assertTrue(SunReminderStore.replace(context, first, owner).ok);
        SunReminderLedger.Load before = SunReminderStore.load(context);
        assertEquals(2, before.entries.size());
        SunReminderEntry old1 = before.entries.get(0);
        SunReminderEntry old2 = before.entries.get(1);
        assertNotNull(SunReminderStore.existingPending(context, old1));
        assertNotNull(SunReminderStore.existingPending(context, old2));

        JSONArray second = list(reminder(1, now + 4 * HOUR, "new1"));
        assertTrue(SunReminderStore.replace(context, second, owner).ok);
        SunReminderLedger.Load after = SunReminderStore.load(context);
        assertEquals(1, after.entries.size());
        SunReminderEntry new1 = after.entries.get(0);
        assertEquals("new1", new1.title);
        assertTrue(new1.generation > old1.generation);

        // Old identities were cancelled and the rearmed reminder has a new identity token.
        assertNull(SunReminderStore.existingPending(context, old1));
        assertNull(SunReminderStore.existingPending(context, old2));
        assertNull(SunReminderStore.existingWindowPending(context, old1));
        assertNull(SunReminderStore.existingWindowPending(context, old2));
        assertNotNull(SunReminderStore.existingPending(context, new1));

        // A broadcast carrying the old alarm (same id, old generation) must neither notify nor
        // remove the new reminder stored under the same numeric id.
        Intent stale = SunReminderStore.intentFor(context, old1);
        new SunReminderReceiver().onReceive(context, stale);
        SunReminderLedger.Load stillNew = SunReminderStore.load(context);
        assertEquals(1, stillNew.entries.size());
        assertEquals("new1", stillNew.entries.get(0).title);

        // The current broadcast claims and removes the new reminder.
        Intent current = SunReminderStore.intentFor(context, new1);
        new SunReminderReceiver().onReceive(context, current);
        assertTrue(SunReminderStore.load(context).entries.isEmpty());
        // The first of its two alarms to fire cancels the other one.
        assertNull(SunReminderStore.existingPending(context, new1));
        assertNull(SunReminderStore.existingWindowPending(context, new1));
    }

    @Test
    public void deliverHoldsLockDuringNotificationSoAccountSwitchWaits() throws Exception {
        long now = System.currentTimeMillis();
        final String ownerA = "android-test-3a";
        final String ownerB = "android-test-3b";
        assertTrue(
                SunReminderStore.replace(context, list(reminder(5, now + HOUR, "lock")), ownerA)
                        .ok);
        SunReminderLedger.Load state = SunReminderStore.load(context);
        final SunReminderEntry entry = state.entries.get(0);
        final long generation = entry.generation;
        final CountDownLatch entered = new CountDownLatch(1);
        final CountDownLatch release = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> delivery =
                    pool.submit(
                            () ->
                                    SunReminderStore.deliver(
                                            context,
                                            entry.id,
                                            ownerA,
                                            generation,
                                            new SunReminderStore.FiredListener() {
                                                @Override
                                                public void onCurrent(SunReminderEntry shown) {
                                                    assertEquals(entry.id, shown.id);
                                                    entered.countDown();
                                                    try {
                                                        release.await(5, TimeUnit.SECONDS);
                                                    } catch (InterruptedException ex) {
                                                        Thread.currentThread().interrupt();
                                                    }
                                                }
                                            }));
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            Future<SunReminderLedger.Result> switching =
                    pool.submit(
                            () ->
                                    SunReminderStore.replace(
                                            context,
                                            list(reminder(5, now + 2 * HOUR, "other")),
                                            ownerB));
            Thread.sleep(200);
            assertFalse("account switch must wait while the notification runs", switching.isDone());
            release.countDown();
            delivery.get(5, TimeUnit.SECONDS);
            SunReminderLedger.Result result = switching.get(5, TimeUnit.SECONDS);
            assertTrue(result.ok);
            SunReminderLedger.Load finalState = SunReminderStore.load(context);
            assertEquals(ownerB, finalState.owner);
            assertEquals("other", finalState.entries.get(0).title);
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }
}
