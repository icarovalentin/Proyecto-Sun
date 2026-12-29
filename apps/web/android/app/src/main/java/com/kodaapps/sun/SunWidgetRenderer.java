package com.kodaapps.sun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * V11-5: draws the home-screen widgets from the data the app sent last (already formatted in the
 * app's language). The next guardia is picked again on every draw, so the widget moves on by
 * itself when a guardia ends, even with Sun closed.
 */
final class SunWidgetRenderer {
    static final String EXTRA_ROUTE = "sun.route";
    private static final String PREFS = "sun_widget";
    private static final String KEY_DATA = "data";
    private static final String KEY_ROUTE = "route";

    /** From this width (dp) the institution and "hasta 07:00" fit side by side. */
    private static final int WIDE_DP = 400;
    /** From this height (dp) a narrow big widget has room for "hasta 07:00" on its own line. */
    private static final int TALL_DP = 178;

    private SunWidgetRenderer() {}

    static void saveData(Context context, String json) {
        prefs(context).edit().putString(KEY_DATA, json).apply();
    }

    static void setPendingRoute(Context context, String route) {
        prefs(context).edit().putString(KEY_ROUTE, route).apply();
    }

    /** Returns the route a widget button asked for, once. */
    static String takePendingRoute(Context context) {
        SharedPreferences p = prefs(context);
        String route = p.getString(KEY_ROUTE, null);
        if (route != null) p.edit().remove(KEY_ROUTE).apply();
        return route;
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        update(context, manager, manager.getAppWidgetIds(
                new ComponentName(context, SunWidgetLargeProvider.class)), true);
        update(context, manager, manager.getAppWidgetIds(
                new ComponentName(context, SunWidgetSmallProvider.class)), false);
        SunWidgetCalendar.update(context, manager, manager.getAppWidgetIds(
                new ComponentName(context, SunWidgetCalendarProvider.class)));
    }

    static void update(Context context, AppWidgetManager manager, int[] ids, boolean large) {
        if (ids == null || ids.length == 0) return;
        for (int id : ids) {
            boolean ownLine = large && untilOnOwnLine(manager.getAppWidgetOptions(id));
            manager.updateAppWidget(id, build(context, large, ownLine));
        }
    }

    /** Upright phones report their size as minimum width by maximum height. */
    private static boolean untilOnOwnLine(Bundle options) {
        if (options == null) return false;
        int width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        return untilOnOwnLine(width, height);
    }

    static boolean untilOnOwnLine(int widthDp, int heightDp) {
        return widthDp > 0 && widthDp < WIDE_DP && heightDp >= TALL_DP;
    }

    private static RemoteViews build(Context context, boolean large, boolean untilOwnLine) {
        RemoteViews v = new RemoteViews(
                context.getPackageName(), large ? R.layout.widget_large : R.layout.widget_small);
        v.setOnClickPendingIntent(R.id.widget_root, openApp(context, null, 0));
        v.setOnClickPendingIntent(R.id.widget_add, openApp(context, "registro", 1));

        JSONObject data = load(context);
        if (data == null) {
            v.setTextViewText(R.id.widget_next_label, context.getString(R.string.widget_next_default));
            setNote(v, large, context.getString(R.string.widget_open_app));
            setHint(v, "");
            v.setViewVisibility(R.id.widget_next_dot, View.GONE);
            if (large) {
                setUntil(v, "", false);
                v.setTextViewText(R.id.widget_add, context.getString(R.string.widget_add_default));
                v.setViewVisibility(R.id.widget_owed_box, View.GONE);
            }
            return v;
        }

        JSONObject labels = data.optJSONObject("labels");
        if (labels == null) labels = new JSONObject();
        v.setTextViewText(R.id.widget_next_label, labels.optString("next"));
        if (large) {
            v.setViewVisibility(R.id.widget_owed_box, View.VISIBLE);
            v.setTextViewText(R.id.widget_owed_label, labels.optString("owed"));
            v.setTextViewText(R.id.widget_owed_value, data.optString("owed"));
            v.setTextViewText(R.id.widget_owed_lots, data.optString("openLots"));
            v.setTextViewText(R.id.widget_add, labels.optString("add"));
        }
        v.setContentDescription(R.id.widget_add, labels.optString("add"));

        JSONObject next = nextGuardia(data.optJSONArray("upcoming"), System.currentTimeMillis());
        if (next == null) {
            setNote(v, large, labels.optString("empty"));
            if (large) setUntil(v, "", false);
            setHint(v, labels.optString("emptySub"));
            v.setViewVisibility(R.id.widget_next_dot, View.GONE);
        } else {
            setWhen(v, large, next.optString("when"), next.optString("day"), next.optString("time"));
            v.setTextViewText(R.id.widget_next_inst, next.optString("inst"));
            v.setViewVisibility(R.id.widget_next_inst, View.VISIBLE);
            v.setViewVisibility(R.id.widget_next_hint, View.GONE);
            if (large) setUntil(v, next.optString("until"), untilOwnLine);
            v.setViewVisibility(R.id.widget_next_dot, View.VISIBLE);
            v.setInt(R.id.widget_next_dot, "setColorFilter", parseColor(next.optString("color")));
        }
        return v;
    }

    private static void setWhen(RemoteViews v, boolean large, String when, String day, String time) {
        if (large) {
            v.setTextViewText(R.id.widget_next_when, when);
            v.setViewVisibility(R.id.widget_next_when, View.VISIBLE);
            v.setViewVisibility(R.id.widget_next_note, View.GONE);
        } else {
            v.setTextViewText(R.id.widget_next_when, day.isEmpty() ? when : day);
            v.setTextViewText(R.id.widget_next_time, time);
            v.setViewVisibility(R.id.widget_next_time, time.isEmpty() ? View.GONE : View.VISIBLE);
        }
    }

    /** A sentence in place of the day and time. */
    private static void setNote(RemoteViews v, boolean large, String text) {
        if (!large) {
            setWhen(v, false, text, text, "");
            return;
        }
        v.setTextViewText(R.id.widget_next_note, text);
        v.setViewVisibility(R.id.widget_next_note, View.VISIBLE);
        v.setViewVisibility(R.id.widget_next_when, View.GONE);
    }

    /** A smaller sentence in place of the institution, on up to two lines. */
    private static void setHint(RemoteViews v, String text) {
        v.setTextViewText(R.id.widget_next_hint, text);
        v.setViewVisibility(R.id.widget_next_hint, text.isEmpty() ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.widget_next_inst, View.GONE);
    }

    /** Big widget only: the end time, beside the institution or below it. */
    private static void setUntil(RemoteViews v, String until, boolean ownLine) {
        boolean some = !until.isEmpty();
        v.setTextViewText(R.id.widget_next_until, " · " + until);
        v.setViewVisibility(R.id.widget_next_until, some && !ownLine ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.widget_next_until_line, until);
        v.setViewVisibility(R.id.widget_next_until_line, some && ownLine ? View.VISIBLE : View.GONE);
    }

    static JSONObject nextGuardia(JSONArray upcoming, long now) {
        if (upcoming == null) return null;
        for (int i = 0; i < upcoming.length(); i++) {
            JSONObject g = upcoming.optJSONObject(i);
            if (g != null && g.optLong("endsAt", 0) > now) return g;
        }
        return null;
    }

    static int parseColor(String value) {
        try {
            return Color.parseColor(value);
        } catch (IllegalArgumentException ex) {
            return Color.parseColor("#0F9D8A");
        }
    }

    static PendingIntent openApp(Context context, String route, int requestCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(route == null ? Intent.ACTION_MAIN : "com.kodaapps.sun.WIDGET_" + route);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (route != null) intent.putExtra(EXTRA_ROUTE, route);
        return PendingIntent.getActivity(
                context, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static JSONObject load(Context context) {
        String raw = prefs(context).getString(KEY_DATA, null);
        if (raw == null) return null;
        try {
            return new JSONObject(raw);
        } catch (JSONException ex) {
            return null;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
