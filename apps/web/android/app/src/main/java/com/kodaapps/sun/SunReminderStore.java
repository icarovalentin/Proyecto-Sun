package com.kodaapps.sun;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;

/**
 * V11-1 Android bridge between the web layer and SunReminderLedger: system alarms so a
 * reminder shows with Sun closed, with the same account and a new generation on every sync.
 */
final class SunReminderStore {
    static final String EXTRA_ID = "sun.reminder.id";
    static final String EXTRA_TITLE = "sun.reminder.title";
    static final String EXTRA_BODY = "sun.reminder.body";
    static final String EXTRA_OWNER = "sun.reminder.owner";
    static final String EXTRA_GENERATION = "sun.reminder.generation";

    private static final String PREFS = "sun_reminders";
    private static final String ACTION_REMINDER = "com.kodaapps.sun.REMINDER";
    /** Serializes every read-modify-write even when the plugin and receiver run at once. */
    private static final Object LOCK = new Object();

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

    static SunReminderLedger.Claim claim(Context context, int id, String owner, long generation) {
        synchronized (LOCK) {
            return ledger(context).claim(id, owner, generation);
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
                        try {
                            if (exact) {
                                manager.setExactAndAllowWhileIdle(
                                        AlarmManager.RTC_WAKEUP, entry.at, pending);
                            } else {
                                // Inexact needs no special permission and is Play-compatible.
                                manager.setAndAllowWhileIdle(
                                        AlarmManager.RTC_WAKEUP, entry.at, pending);
                            }
                        } catch (SecurityException ex) {
                            // Exact access can be revoked between the check and the call.
                            manager.setAndAllowWhileIdle(
                                    AlarmManager.RTC_WAKEUP, entry.at, pending);
                        }
                    }

                    @Override
                    public void cancel(int id) {
                        AlarmManager manager =
                                (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
                        if (manager == null) return;
                        PendingIntent pending =
                                PendingIntent.getBroadcast(
                                        app,
                                        id,
                                        baseIntent(app),
                                        PendingIntent.FLAG_NO_CREATE
                                                | PendingIntent.FLAG_IMMUTABLE);
                        if (pending != null) {
                            manager.cancel(pending);
                            pending.cancel();
                        }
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

    private static Intent baseIntent(Context context) {
        Intent intent = new Intent(context, SunReminderReceiver.class);
        intent.setAction(ACTION_REMINDER);
        return intent;
    }

    private static PendingIntent pending(Context context, SunReminderEntry entry) {
        Intent intent = baseIntent(context);
        intent.putExtra(EXTRA_ID, entry.id);
        intent.putExtra(EXTRA_TITLE, entry.title);
        intent.putExtra(EXTRA_BODY, entry.body);
        intent.putExtra(EXTRA_OWNER, entry.owner);
        intent.putExtra(EXTRA_GENERATION, entry.generation);
        return PendingIntent.getBroadcast(
                context,
                entry.id,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
