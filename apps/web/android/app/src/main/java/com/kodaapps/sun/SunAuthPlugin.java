package com.kodaapps.sun;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Set;

@CapacitorPlugin(name = "SunAuth")
public class SunAuthPlugin extends Plugin {
    private static final int MAX_PENDING_CALLBACKS = 16;
    private static final int MAX_HANDLED_URLS = 64;

    private final Object callbackLock = new Object();
    private final Deque<String> pendingCallbacks = new ArrayDeque<>();
    private final Set<String> handledUrls = new LinkedHashSet<>();

    @Override
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void addListener(PluginCall call) {
        synchronized (callbackLock) {
            super.addListener(call);
        }
    }

    @Override
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    public void removeListener(PluginCall call) {
        synchronized (callbackLock) {
            super.removeListener(call);
        }
    }

    @Override
    @PluginMethod(returnType = PluginMethod.RETURN_PROMISE)
    public void removeAllListeners(PluginCall call) {
        synchronized (callbackLock) {
            super.removeAllListeners(call);
        }
    }

    @PluginMethod
    public void getCallback(PluginCall call) {
        String pending;
        synchronized (callbackLock) {
            pending = pendingCallbacks.peekFirst();
        }
        JSObject result = new JSObject();
        result.put("url", pending);
        call.resolve(result);
    }

    @PluginMethod
    public void ackCallback(PluginCall call) {
        String url = call.getString("url");
        String next;
        synchronized (callbackLock) {
            if (url != null && url.equals(pendingCallbacks.peekFirst())) {
                pendingCallbacks.pollFirst();
            }
            next = pendingCallbacks.peekFirst();
        }
        JSObject result = new JSObject();
        result.put("url", next);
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

    /** Opens the Gmail app; without it, the phone's mail app. Rejects when there is neither. */
    @PluginMethod
    public void openMail(PluginCall call) {
        Intent gmail = getContext().getPackageManager().getLaunchIntentForPackage("com.google.android.gm");
        if (gmail != null && startMail(gmail)) {
            call.resolve();
            return;
        }
        Intent mail = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_EMAIL);
        mail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (startMail(mail)) call.resolve();
        else call.reject("Mail app unavailable");
    }

    private boolean startMail(Intent intent) {
        try {
            getActivity().startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException ex) {
            return false;
        }
    }

    private boolean markHandledUrlLocked(String url) {
        if (handledUrls.contains(url)) {
            return false;
        }
        if (handledUrls.size() >= MAX_HANDLED_URLS) {
            Iterator<String> it = handledUrls.iterator();
            if (it.hasNext()) {
                it.next();
                it.remove();
            }
        }
        handledUrls.add(url);
        return true;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri uri = intent.getData();
        if (uri == null || !"com.kodaapps.sun".equals(uri.getScheme())
                || !"auth".equals(uri.getEncodedAuthority()) || !"/callback".equals(uri.getEncodedPath())) return;

        String url = uri.toString();
        JSObject callback = new JSObject();
        callback.put("url", url);
        synchronized (callbackLock) {
            if (pendingCallbacks.size() >= MAX_PENDING_CALLBACKS) {
                return;
            }
            if (!markHandledUrlLocked(url)) {
                return;
            }
            boolean wasEmpty = pendingCallbacks.isEmpty();
            pendingCallbacks.addLast(url);
            if (wasEmpty && hasListeners("callback")) {
                notifyListeners("callback", callback);
            }
        }
    }
}
