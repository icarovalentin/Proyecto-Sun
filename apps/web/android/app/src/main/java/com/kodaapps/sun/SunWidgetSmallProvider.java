package com.kodaapps.sun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/** V11-5: the 2 × 2 widget (next guardia and a "+" to log one). */
public class SunWidgetSmallProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        SunWidgetRenderer.update(context, manager, ids, false);
    }
}
