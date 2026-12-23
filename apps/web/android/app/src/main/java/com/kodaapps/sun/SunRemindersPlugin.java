package com.kodaapps.sun;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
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
 * delivered by system alarms so a reminder shows even with Sun closed. The web layer sends
 * the account owner with each sync; the store stamps a new generation on every replacement.
 */
@CapacitorPlugin(
        name = "SunReminders",
        permissions = {
            @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
        })
public class SunRemindersPlugin extends Plugin {
    private static final String PREFS = "sun_reminders";
    private static final String KEY_ASKED = "asked";
    private static final String KEY_DENIED_ONCE = "denied_once";

    @PluginMethod
    public void permission(PluginCall call) {
        call.resolve(state(currentState()));
    }

    @PluginMethod
    public void request(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve(state(currentState()));
            return;
        }
        boolean runtimeGranted = runtimeGranted(context);
        boolean enabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        if (runtimeGranted && enabled) {
            call.resolve(state("granted"));
            return;
        }
        if (runtimeGranted) {
            // The runtime permission is granted but notifications were turned off in settings.
            call.resolve(state("denied"));
            return;
        }
        if (prefs().getBoolean(KEY_ASKED, false)) {
            call.resolve(state("denied"));
            return;
        }
        // KEY_ASKED is written only in afterRequest, once the system dialog answered.
        requestPermissionForAlias("notifications", call, "afterRequest");
    }

    @PermissionCallback
    private void afterRequest(PluginCall call) {
        Context context = getContext();
        boolean enabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        Activity activity = getActivity();
        boolean rationale =
                activity != null
                        && activity.shouldShowRequestPermissionRationale(
                                Manifest.permission.POST_NOTIFICATIONS);
        SharedPreferences prefs = prefs();
        SunReminderPermissionPolicy.Outcome outcome =
                SunReminderPermissionPolicy.afterRequest(
                        enabled,
                        rationale,
                        prefs.getBoolean(KEY_ASKED, false),
                        prefs.getBoolean(KEY_DENIED_ONCE, false));
        prefs.edit()
                .putBoolean(KEY_ASKED, outcome.asked)
                .putBoolean(KEY_DENIED_ONCE, outcome.deniedOnce)
                .apply();
        call.resolve(state(currentState()));
    }

    @PluginMethod
    public void sync(PluginCall call) {
        JSArray list = call.getArray("reminders", new JSArray());
        String owner = call.getString("owner", "");
        if (owner == null) owner = "";
        try {
            JSONArray reminders = new JSONArray(list.toString());
            SunReminderLedger.Result result =
                    SunReminderStore.replace(getContext(), reminders, owner);
            if (!result.ok) {
                call.reject(result.error == null ? "Invalid reminders" : result.error);
                return;
            }
            call.resolve();
        } catch (JSONException ex) {
            call.reject("Invalid reminders", ex);
        }
    }

    private String currentState() {
        Context context = getContext();
        int sdkInt = Build.VERSION.SDK_INT;
        boolean enabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        boolean runtimeGranted = sdkInt >= Build.VERSION_CODES.TIRAMISU && runtimeGranted(context);
        boolean asked = prefs().getBoolean(KEY_ASKED, false);
        return SunReminderPermissionPolicy.state(enabled, runtimeGranted, sdkInt, asked);
    }

    private static boolean runtimeGranted(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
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
