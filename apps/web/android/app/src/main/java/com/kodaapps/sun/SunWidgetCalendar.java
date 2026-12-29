package com.kodaapps.sun;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * EX-44: draws the month as the app's calendar does, each day split in day (top) and night
 * (bottom) with the institutions' colors. The app sends some months ahead; month and today are
 * picked again on every draw, so the widget moves on with Sun closed.
 */
final class SunWidgetCalendar {
    private static final int DAYS_IN_WEEK = 7;

    private SunWidgetCalendar() {}

    static void update(Context context, AppWidgetManager manager, int[] ids) {
        if (ids == null || ids.length == 0) return;
        RemoteViews views = build(context);
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    private static RemoteViews build(Context context) {
        String pkg = context.getPackageName();
        RemoteViews v = new RemoteViews(pkg, R.layout.widget_calendar);
        v.setOnClickPendingIntent(R.id.widget_root, SunWidgetRenderer.openApp(context, null, 0));
        // The launcher may reuse the views of the last draw.
        v.removeAllViews(R.id.widget_cal_weekdays);
        v.removeAllViews(R.id.widget_cal_weeks);

        JSONObject data = SunWidgetRenderer.load(context);
        JSONObject calendar = data == null ? null : data.optJSONObject("calendar");
        String today = calendar == null ? "" : today(calendar.optString("timeZone"));
        JSONObject month = calendar == null ? null : month(calendar.optJSONArray("months"), today);
        if (month == null) {
            v.setTextViewText(R.id.widget_cal_title, context.getString(R.string.widget_open_app));
            v.setTextViewText(R.id.widget_cal_year, "");
            return v;
        }

        v.setTextViewText(R.id.widget_cal_title, month.optString("title"));
        v.setTextViewText(R.id.widget_cal_year, month.optString("year"));
        JSONArray weekdays = calendar.optJSONArray("weekdays");
        for (int i = 0; weekdays != null && i < weekdays.length(); i++) {
            RemoteViews weekday = new RemoteViews(pkg, R.layout.widget_cal_weekday);
            weekday.setTextViewText(R.id.widget_cal_weekday, weekdays.optString(i));
            v.addView(R.id.widget_cal_weekdays, weekday);
        }

        int lead = month.optInt("lead");
        int days = month.optInt("days");
        int current = Integer.parseInt(today.substring(8));
        JSONObject marks = month.optJSONObject("marks");
        JSONArray holidays = month.optJSONArray("holidays");
        for (int first = 1 - lead; first <= days; first += DAYS_IN_WEEK) {
            RemoteViews week = new RemoteViews(pkg, R.layout.widget_cal_week);
            for (int day = first; day < first + DAYS_IN_WEEK; day++) {
                RemoteViews cell = new RemoteViews(pkg, R.layout.widget_cal_day);
                if (day < 1 || day > days) {
                    cell.setViewVisibility(R.id.widget_cal_day, View.INVISIBLE);
                } else {
                    drawDay(
                            cell,
                            day,
                            day == current,
                            contains(holidays, day),
                            marks == null ? null : marks.optJSONObject(String.valueOf(day)));
                }
                week.addView(R.id.widget_cal_week, cell);
            }
            v.addView(R.id.widget_cal_weeks, week);
        }
        return v;
    }

    private static void drawDay(
            RemoteViews cell, int day, boolean today, boolean holiday, JSONObject mark) {
        int number = today
                ? R.id.widget_cal_num_today
                : holiday ? R.id.widget_cal_num_holiday : R.id.widget_cal_num;
        cell.setTextViewText(number, String.valueOf(day));
        cell.setViewVisibility(number, View.VISIBLE);
        if (today) cell.setViewVisibility(R.id.widget_cal_ring, View.VISIBLE);
        if (mark == null) return;
        paint(cell, mark.optJSONArray("top"), R.id.widget_cal_top_a, R.id.widget_cal_top_b,
                R.drawable.widget_cal_t, R.drawable.widget_cal_tl, R.drawable.widget_cal_tr);
        paint(cell, mark.optJSONArray("bottom"), R.id.widget_cal_bottom_a, R.id.widget_cal_bottom_b,
                R.drawable.widget_cal_b, R.drawable.widget_cal_bl, R.drawable.widget_cal_br);
    }

    /** One institution fills the half; two share it side by side, as in the app. */
    private static void paint(
            RemoteViews cell, JSONArray colors, int a, int b, int whole, int left, int right) {
        int count = colors == null ? 0 : colors.length();
        if (count > 0) tint(cell, a, count > 1 ? left : whole, colors.optString(0));
        if (count > 1) tint(cell, b, right, colors.optString(1));
    }

    private static void tint(RemoteViews cell, int view, int shape, String color) {
        cell.setImageViewResource(view, shape);
        cell.setInt(view, "setColorFilter", SunWidgetRenderer.parseColor(color));
        cell.setViewVisibility(view, View.VISIBLE);
    }

    private static String today(String timeZone) {
        SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        format.setTimeZone(TimeZone.getTimeZone(timeZone));
        return format.format(new Date());
    }

    private static JSONObject month(JSONArray months, String today) {
        if (months == null) return null;
        for (int i = 0; i < months.length(); i++) {
            JSONObject month = months.optJSONObject(i);
            if (month != null && today.startsWith(month.optString("id", "-"))) return month;
        }
        return null;
    }

    private static boolean contains(JSONArray days, int day) {
        for (int i = 0; days != null && i < days.length(); i++) {
            if (days.optInt(i) == day) return true;
        }
        return false;
    }
}
