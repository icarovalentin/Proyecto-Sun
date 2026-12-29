package com.kodaapps.sun;

import android.content.Intent;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.installations.FirebaseInstallations;
import com.google.firebase.messaging.FirebaseMessaging;

/** EX-48: the app says whose team notices show on this phone and asks what a tap wanted to open. */
@CapacitorPlugin(name = "SunPush")
public class SunPushPlugin extends Plugin {
    private JSObject opened;

    /** False in a build without google-services.json: the app then offers nothing. */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", !FirebaseApp.getApps(getContext()).isEmpty());
        call.resolve(result);
    }

    @PluginMethod
    public void setOwner(PluginCall call) {
        String owner = call.getString("owner", "");
        SunPushNotices.setOwner(getContext(), owner == null ? "" : owner);
        call.resolve();
    }

    /** Joins Firebase and answers with this phone's code. Needs internet and Google Play services. */
    @PluginMethod
    public void register(PluginCall call) {
        try {
            FirebaseMessaging.getInstance()
                    .register()
                    .onSuccessTask(done -> FirebaseInstallations.getInstance().getId())
                    .addOnSuccessListener(
                            device -> {
                                JSObject result = new JSObject();
                                result.put("device", device);
                                call.resolve(result);
                            })
                    .addOnFailureListener(ex -> unavailable(call, ex));
        } catch (RuntimeException ex) {
            unavailable(call, ex);
        }
    }

    private static void unavailable(PluginCall call, Exception cause) {
        Log.w("SunPush", "Could not join Firebase", cause);
        call.reject("Push unavailable", "UNAVAILABLE");
    }

    /** The notice that was tapped, once. */
    @PluginMethod
    public void takeOpened(PluginCall call) {
        JSObject result;
        synchronized (this) {
            result = opened;
            opened = null;
        }
        call.resolve(result == null ? new JSObject() : result);
    }

    /** Capacitor also calls this with the intent that started the app. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        String target = intent.getStringExtra(SunPushNotices.EXTRA_TARGET);
        if (target == null) return;
        JSObject tapped = new JSObject();
        tapped.put("target", target);
        tapped.put("owner", intent.getStringExtra(SunPushNotices.EXTRA_OWNER));
        intent.removeExtra(SunPushNotices.EXTRA_TARGET);
        synchronized (this) {
            opened = tapped;
        }
        notifyListeners("opened", new JSObject());
    }
}
