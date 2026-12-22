package com.kodaapps.sun;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * V11-1 on Android: the same contract as the web ReminderPlatform (permission, request, sync),
 * delivered by system alarms so a reminder shows even with Sun closed.
 */
@CapacitorPlugin(
        name = "SunReminders",
        permissions = {
            @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
        })
public class SunRemindersPlugin extends Plugin {
    private static final String PREFS = "sun_reminders";
    private static final String KEY_ASKED = "asked";

    @PluginMethod
    public void permission(PluginCall call) {
        call.resolve(state(currentState()));
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(state(currentState()));
            return;
        }
        prefs().edit().putBoolean(KEY_ASKED, true).apply();
        requestPermissionForAlias("notifications", call, "afterRequest");
    }

    @PermissionCallback
    private void afterRequest(PluginCall call) {
        call.resolve(state(currentState()));
    }

    @PluginMethod
    public void sync(PluginCall call) {
        JSArray list = call.getArray("reminders", new JSArray());
        try {
            SunReminderStore.replace(getContext(), new JSONArray(list.toString()));
            call.resolve();
        } catch (JSONException ex) {
            call.reject("Invalid reminders", ex);
        }
    }

    private String currentState() {
        Context context = getContext();
        if (NotificationManagerCompat.from(context).areNotificationsEnabled()) return "granted";
        boolean canAsk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && !prefs().getBoolean(KEY_ASKED, false);
        return canAsk ? "default" : "denied";
    }

    private JSObject state(String value) {
        JSObject result = new JSObject();
        result.put("state", value);
        return result;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
