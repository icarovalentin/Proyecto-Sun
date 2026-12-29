package com.kodaapps.sun;

import java.io.File;

/**
 * Up to version 9 the web app's service worker also ran inside the Android app, and it kept showing
 * the screens of the previous version after an update. Its registration is removed before the
 * WebView opens, because after that the old screens are the ones that load and no new code runs.
 *
 * Only the registration and the worker's script go. CacheStorage, in the same folder, stays: it
 * also holds a note about a sign-out to finish (sessionStore.ts); the old screens in it no longer
 * load, and src/pwa/nativeShell.ts deletes them by name. IndexedDB, Local Storage and cookies are
 * other folders: the guardias and the session stay untouched.
 */
final class SunOldScreens {

    private static final String[] SERVICE_WORKER_DIRS = {
        "app_webview/Default/Service Worker/Database",
        "app_webview/Default/Service Worker/ScriptCache",
        // WebView before Chromium profiles.
        "app_webview/Service Worker/Database",
        "app_webview/Service Worker/ScriptCache",
    };

    private static boolean done;

    private SunOldScreens() {}

    /** Once per process: later the WebView may have these files open. */
    static synchronized void removeOnce(File dataDir) {
        if (done) return;
        done = true;
        remove(dataDir);
    }

    static void remove(File dataDir) {
        for (String path : SERVICE_WORKER_DIRS) delete(new File(dataDir, path));
    }

    /** What cannot be deleted stays: public/sw.js retires the old worker in that case. */
    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) delete(child);
        }
        file.delete();
    }
}
