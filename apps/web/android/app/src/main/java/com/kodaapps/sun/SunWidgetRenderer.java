package com.kodaapps.sun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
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
        RemoteViews views = build(context, large);
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    private static RemoteViews build(Context context, boolean large) {
        RemoteViews v = new RemoteViews(
                context.getPackageName(), large ? R.layout.widget_large : R.layout.widget_small);
        v.setOnClickPendingIntent(R.id.widget_root, openApp(context, null, 0));
        v.setOnClickPendingIntent(R.id.widget_add, openApp(context, "registro", 1));

        JSONObject data = load(context);
        if (data == null) {
            v.setTextViewText(R.id.widget_next_label, context.getString(R.string.widget_next_default));
            setWhen(v, large, context.getString(R.string.widget_open_app), "", "");
            v.setTextViewText(R.id.widget_next_inst, "");
            v.setViewVisibility(R.id.widget_next_dot, View.GONE);
            if (large) {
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
            setWhen(v, large, labels.optString("empty"), labels.optString("empty"), "");
            v.setTextViewText(R.id.widget_next_inst, labels.optString("emptySub"));
            v.setViewVisibility(R.id.widget_next_dot, View.GONE);
        } else {
            setWhen(v, large, next.optString("when"), next.optString("day"), next.optString("time"));
            String inst = next.optString("inst");
            v.setTextViewText(R.id.widget_next_inst,
                    large ? inst + " · " + next.optString("until") : inst);
            v.setViewVisibility(R.id.widget_next_dot, View.VISIBLE);
            v.setInt(R.id.widget_next_dot, "setColorFilter", parseColor(next.optString("color")));
        }
        return v;
    }

    private static void setWhen(RemoteViews v, boolean large, String when, String day, String time) {
        if (large) {
            v.setTextViewText(R.id.widget_next_when, when);
        } else {
            v.setTextViewText(R.id.widget_next_when, day.isEmpty() ? when : day);
            v.setTextViewText(R.id.widget_next_time, time);
            v.setViewVisibility(R.id.widget_next_time, time.isEmpty() ? View.GONE : View.VISIBLE);
        }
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
