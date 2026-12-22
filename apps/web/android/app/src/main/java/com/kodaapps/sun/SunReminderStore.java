package com.kodaapps.sun;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * V11-1: keeps the guardia reminders that the web layer scheduled and arms one alarm for each,
 * so they fire with the app closed and come back after a reboot or an app update.
 */
final class SunReminderStore {
    static final String EXTRA_ID = "sun.reminder.id";
    static final String EXTRA_TITLE = "sun.reminder.title";
    static final String EXTRA_BODY = "sun.reminder.body";

    private static final String PREFS = "sun_reminders";
    private static final String KEY_LIST = "pending";

    private SunReminderStore() {}

    static JSONArray load(Context context) {
        String raw = prefs(context).getString(KEY_LIST, "[]");
        try {
            return new JSONArray(raw);
        } catch (JSONException ex) {
            return new JSONArray();
        }
    }

    /** Cancels every alarm armed before and arms the given list instead. */
    static void replace(Context context, JSONArray reminders) {
        cancelAll(context, load(context));
        JSONArray kept = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < reminders.length(); i++) {
            JSONObject r = reminders.optJSONObject(i);
            if (r == null || r.optLong("at", 0) <= now) continue;
            kept.put(r);
            arm(context, r);
        }
        prefs(context).edit().putString(KEY_LIST, kept.toString()).apply();
    }

    /** After a reboot or update the system has dropped every alarm: arm the future ones again. */
    static void rearm(Context context) {
        replace(context, load(context));
    }

    /** A reminder that fired leaves the list, so a later rearm does not show it twice. */
    static void forget(Context context, int id) {
        JSONArray list = load(context);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject r = list.optJSONObject(i);
            if (r != null && r.optInt("id") != id) kept.put(r);
        }
        prefs(context).edit().putString(KEY_LIST, kept.toString()).apply();
    }

    private static void arm(Context context, JSONObject r) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        // Inexact on purpose: needs no exact-alarm permission, and a reminder two hours ahead
        // may arrive a few minutes late when the phone is idle.
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, r.optLong("at"), pending(context, r));
    }

    private static void cancelAll(Context context, JSONArray list) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        for (int i = 0; i < list.length(); i++) {
            JSONObject r = list.optJSONObject(i);
            if (r != null) alarms.cancel(pending(context, r));
        }
    }

    private static PendingIntent pending(Context context, JSONObject r) {
        Intent intent = new Intent(context, SunReminderReceiver.class);
        intent.setAction("com.kodaapps.sun.REMINDER");
        intent.putExtra(EXTRA_ID, r.optInt("id"));
        intent.putExtra(EXTRA_TITLE, r.optString("title"));
        intent.putExtra(EXTRA_BODY, r.optString("body"));
        return PendingIntent.getBroadcast(
                context,
                r.optInt("id"),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
