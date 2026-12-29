package com.kodaapps.sun;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import org.json.JSONArray;

/**
 * V11-1 Android bridge between the web layer and SunReminderLedger: system alarms so a
 * reminder shows with Sun closed, using the account and each alarm's generation.
 * Every PendingIntent carries its account, id and generation in both the request code and the
 * data URI, so an old alarm is a different identity and is cancelled selectively. Claiming a
 * fired reminder and posting its notification happen under the same lock as a sync or account
 * switch, so the old account cannot be shown after the new account replaced the list.
 *
 * <p>Sun asks for no exact-alarm permission (Google Play reviews who may use it), and Android
 * may hold a plain inexact alarm for an hour. So each reminder arms two alarms: one with a
 * 10-minute window that ends at its time, on time while the phone is in use but held back in
 * Doze, and one allowed in Doze. The first to fire claims the reminder and cancels the other.
 */
final class SunReminderStore {
    static final String EXTRA_ID = "sun.reminder.id";
    static final String EXTRA_TITLE = "sun.reminder.title";
    static final String EXTRA_BODY = "sun.reminder.body";
    static final String EXTRA_OWNER = "sun.reminder.owner";
    static final String EXTRA_GENERATION = "sun.reminder.generation";

    private static final String PREFS = "sun_reminders";
    private static final String TAG = "SunReminderStore";
    private static final String ACTION_REMINDER = "com.kodaapps.sun.REMINDER";
    /** The same reminder's alarm with a short window; another action is another identity. */
    private static final String ACTION_REMINDER_WINDOW = "com.kodaapps.sun.REMINDER_WINDOW";
    /** The shortest window Android 12 and later accept. */
    private static final long WINDOW_MS = 10L * 60 * 1000;
    /** Serializes every read-modify-write even when the plugin and receiver run at once. */
    private static final Object LOCK = new Object();

    interface FiredListener {
        void onCurrent(SunReminderEntry entry);
    }

    private SunReminderStore() {}

    static SunReminderLedger.Result replace(Context context, JSONArray reminders, String owner) {
        synchronized (LOCK) {
            return ledger(context).replace(owner, reminders);
        }
    }

    static SunReminderLedger.Result rearm(Context context) {
        synchronized (LOCK) {
            return ledger(context).rearm();
        }
    }

    static SunReminderLedger.Load load(Context context) {
        synchronized (LOCK) {
            return ledger(context).load();
        }
    }

    /**
     * Claims the fired alarm and, only if it still matches the stored account + id + generation,
     * runs the notification listener before releasing the lock. A sync or account switch that
     * arrives at the same time waits, so a stale alarm can never notify or remove a new reminder.
     */
    static void deliver(
            Context context, int id, String owner, long generation, FiredListener listener) {
        synchronized (LOCK) {
            SunReminderLedger.Claim claim = ledger(context).claim(id, owner, generation);
            if (claim.entry == null) return;
            cancelAlarms(context.getApplicationContext(), claim.entry);
            if (!claim.saved) {
                Log.w(
                        TAG,
                        "Reminder "
                                + claim.entry.id
                                + " fired but could not be removed from storage");
            }
            listener.onCurrent(claim.entry);
        }
    }

    private static SunReminderLedger ledger(Context context) {
        final Context app = context.getApplicationContext();
        final SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        SunReminderLedger.Persistence persistence =
                new SunReminderLedger.Persistence() {
                    @Override
                    public String read(String key) {
                        return prefs.getString(key, null);
                    }

                    @Override
                    public boolean write(String key, String value) {
                        // commit() writes before returning; apply() could lose the list on a crash.
                        return prefs.edit().putString(key, value).commit();
                    }
                };
        SunReminderLedger.Alarms alarms =
                new SunReminderLedger.Alarms() {
                    @Override
                    public boolean canScheduleExact() {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
                        AlarmManager manager =
                                (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
                        return manager != null && manager.canScheduleExactAlarms();
                    }

                    @Override
                    public void arm(SunReminderEntry entry, boolean exact) {
                        AlarmManager manager =
                                (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
                        if (manager == null) return;
                        PendingIntent pending = pending(app, entry);
                        if (exact) {
                            try {
                                manager.setExactAndAllowWhileIdle(
                                        AlarmManager.RTC_WAKEUP, entry.at, pending);
                                return;
                            } catch (SecurityException ex) {
                                // Exact access can be revoked between the check and the call.
                            }
                        }
                        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, entry.at, pending);
                        manager.setWindow(
                                AlarmManager.RTC_WAKEUP,
                                entry.at - WINDOW_MS,
                                WINDOW_MS,
                                windowPending(app, entry, PendingIntent.FLAG_UPDATE_CURRENT));
                    }

                    @Override
                    public void cancel(SunReminderEntry entry) {
                        cancelAlarms(app, entry);
                    }
                };
        return new SunReminderLedger(
                persistence,
                alarms,
                new SunReminderLedger.Clock() {
                    @Override
                    public long now() {
                        return System.currentTimeMillis();
                    }
                });
    }

    private static void cancelAlarms(Context app, SunReminderEntry entry) {
        AlarmManager manager = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        // Alarms armed by the first app versions had no data URI; cancel that legacy identity too
        // so upgrading does not leave old alarms behind.
        PendingIntent legacy =
                PendingIntent.getBroadcast(
                        app,
                        entry.id,
                        baseIntent(app),
                        PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent[] armed = {
            existingPending(app, entry), existingWindowPending(app, entry), legacy
        };
        for (PendingIntent pending : armed) {
            if (pending == null) continue;
            manager.cancel(pending);
            pending.cancel();
        }
    }

    private static Intent baseIntent(Context context) {
        Intent intent = new Intent(context, SunReminderReceiver.class);
        intent.setAction(ACTION_REMINDER);
        return intent;
    }

    static Intent intentFor(Context context, SunReminderEntry entry) {
        Intent intent = baseIntent(context);
        intent.setData(
                Uri.parse(
                        SunReminderIdentity.dataUri(
                                entry.owner, entry.id, entry.generation)));
        intent.putExtra(EXTRA_ID, entry.id);
        intent.putExtra(EXTRA_TITLE, entry.title);
        intent.putExtra(EXTRA_BODY, entry.body);
        intent.putExtra(EXTRA_OWNER, entry.owner);
        intent.putExtra(EXTRA_GENERATION, entry.generation);
        return intent;
    }

    private static int requestCode(SunReminderEntry entry) {
        return SunReminderIdentity.requestCode(entry.owner, entry.id, entry.generation);
    }

    static PendingIntent pending(Context context, SunReminderEntry entry) {
        return PendingIntent.getBroadcast(
                context,
                requestCode(entry),
                intentFor(context, entry),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent existingPending(Context context, SunReminderEntry entry) {
        return PendingIntent.getBroadcast(
                context,
                requestCode(entry),
                intentFor(context, entry),
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
    }

    static PendingIntent existingWindowPending(Context context, SunReminderEntry entry) {
        return windowPending(context, entry, PendingIntent.FLAG_NO_CREATE);
    }

    private static PendingIntent windowPending(Context context, SunReminderEntry entry, int flag) {
        return PendingIntent.getBroadcast(
                context,
                requestCode(entry),
                intentFor(context, entry).setAction(ACTION_REMINDER_WINDOW),
                flag | PendingIntent.FLAG_IMMUTABLE);
    }
}
