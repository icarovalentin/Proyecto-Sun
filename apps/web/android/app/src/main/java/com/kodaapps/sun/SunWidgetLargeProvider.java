package com.kodaapps.sun;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** V11-5: the 4 × 2 widget (next guardia, amount to collect, "Registrar guardia"). */
public class SunWidgetLargeProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        SunWidgetRenderer.update(context, manager, ids, true);
    }

    /** Resizing can move the end time to its own line or back. */
    @Override
    public void onAppWidgetOptionsChanged(
            Context context, AppWidgetManager manager, int id, Bundle options) {
        SunWidgetRenderer.update(context, manager, new int[] {id}, true);
    }
}
