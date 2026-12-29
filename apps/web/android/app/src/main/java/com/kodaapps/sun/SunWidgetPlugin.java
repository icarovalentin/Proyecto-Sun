package com.kodaapps.sun;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** V11-5: the app sends the widget's data here and asks which screen a widget tap wanted. */
@CapacitorPlugin(name = "SunWidget")
public class SunWidgetPlugin extends Plugin {
    /** Some launchers (Xiaomi without the shortcuts permission) accept the request and show nothing. */
    private static final long NOT_SHOWN_MS = 3000;
    /** The launcher may finish placing the widget just after Sun is back in front. */
    private static final long SETTLE_MS = 800;

    private final Handler main = new Handler(Looper.getMainLooper());
    // Used only on the main thread.
    private PluginCall pinCall;
    private int pinCountBefore;
    private boolean pinShown;
    private final Runnable pinNotShown = () -> finishPin("notShown");
    private final Runnable pinClosed = () -> finishPin("dismissed");

    @PluginMethod
    public void update(PluginCall call) {
        JSObject data = call.getObject("data");
        if (data == null) {
            call.reject("Missing data");
            return;
        }
        SunWidgetRenderer.saveData(getContext(), data.toString());
        SunWidgetRenderer.updateAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void takeLaunchRoute(PluginCall call) {
        JSObject result = new JSObject();
        String route = SunWidgetRenderer.takePendingRoute(getContext());
        result.put("route", route == null ? JSObject.NULL : route);
        call.resolve(result);
    }

    /** EX-43: can the launcher add the widget from here, and how many Sun widgets there are. */
    @PluginMethod
    public void pinStatus(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", AppWidgetManager.getInstance(getContext()).isRequestPinAppWidgetSupported());
        result.put("count", widgetCount());
        call.resolve(result);
    }

    /** EX-43: opens Android's own "add widget" window and answers once the person is back. */
    @PluginMethod
    public void requestPin(PluginCall call) {
        Class<?> widget = "calendar".equals(call.getString("kind"))
                ? SunWidgetCalendarProvider.class
                : SunWidgetLargeProvider.class;
        main.post(() -> {
            finishPin("dismissed");
            Activity activity = getActivity();
            AppWidgetManager manager = AppWidgetManager.getInstance(getContext());
            pinCall = call;
            pinCountBefore = widgetCount();
            pinShown = false;
            boolean asked = false;
            try {
                asked = activity != null
                        && manager.isRequestPinAppWidgetSupported()
                        && manager.requestPinAppWidget(
                                new ComponentName(getContext(), widget), null, null);
            } catch (RuntimeException ignored) {
                // Sun left the foreground or the launcher failed: the app shows the steps by hand.
            }
            if (asked) main.postDelayed(pinNotShown, NOT_SHOWN_MS);
            else finishPin("notShown");
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (pinCall == null) return;
        pinShown = true;
        main.removeCallbacks(pinNotShown);
        main.removeCallbacks(pinClosed);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (pinCall != null && pinShown) main.postDelayed(pinClosed, SETTLE_MS);
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacks(pinNotShown);
        main.removeCallbacks(pinClosed);
        pinCall = null;
        super.handleOnDestroy();
    }

    private void finishPin(String withoutWidget) {
        main.removeCallbacks(pinNotShown);
        main.removeCallbacks(pinClosed);
        PluginCall call = pinCall;
        if (call == null) return;
        pinCall = null;
        JSObject result = new JSObject();
        result.put("result", widgetCount() > pinCountBefore ? "added" : withoutWidget);
        call.resolve(result);
    }

    private int widgetCount() {
        Context context = getContext();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        return manager.getAppWidgetIds(new ComponentName(context, SunWidgetLargeProvider.class)).length
                + manager.getAppWidgetIds(new ComponentName(context, SunWidgetSmallProvider.class)).length
                + manager.getAppWidgetIds(new ComponentName(context, SunWidgetCalendarProvider.class)).length;
    }
}
