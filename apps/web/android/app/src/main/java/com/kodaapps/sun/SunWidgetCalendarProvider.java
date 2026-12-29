package com.kodaapps.sun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** EX-44: the month calendar widget (4 × 4); a tap anywhere opens Sun. */
public class SunWidgetCalendarProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        SunWidgetCalendar.update(context, manager, ids);
    }
}
