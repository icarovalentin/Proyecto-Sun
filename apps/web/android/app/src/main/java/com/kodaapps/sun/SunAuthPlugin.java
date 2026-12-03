package com.kodaapps.sun;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "SunAuth")
public class SunAuthPlugin extends Plugin {
    private volatile String latestCallback;

    @PluginMethod
    public void getCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("url", latestCallback);
        call.resolve(result);
    }
    @PluginMethod
    public void openBrowser(PluginCall call) {
        String url = call.getString("url");
        Uri uri = url == null ? Uri.EMPTY : Uri.parse(url);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null || !"/auth/v1/authorize".equals(uri.getEncodedPath())) {
            call.reject("Invalid authorization URL");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException ex) {
            call.reject("Browser unavailable");
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null || !"com.kodaapps.sun".equals(uri.getScheme())
                || !"auth".equals(uri.getEncodedAuthority()) || !"/callback".equals(uri.getEncodedPath())) return;

        latestCallback = uri.toString();
        JSObject callback = new JSObject();
        callback.put("url", latestCallback);
        // getCallback() provides the latest intent if the WebView has not attached its listener.
        notifyListeners("callback", callback);
    }
}
