package com.kodaapps.sun;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** V11-5: the app sends the widget's data here and asks which screen a widget tap wanted. */
@CapacitorPlugin(name = "SunWidget")
public class SunWidgetPlugin extends Plugin {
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
}
