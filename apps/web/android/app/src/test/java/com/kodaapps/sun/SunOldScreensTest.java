package com.kodaapps.sun;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.IOException;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class SunOldScreensTest {

    @Rule
    public TemporaryFolder data = new TemporaryFolder();

    private File file(String path) throws IOException {
        File file = new File(data.getRoot(), path);
        file.getParentFile().mkdirs();
        assertTrue(file.createNewFile());
        return file;
    }

    @Test
    public void removesTheOldScreensAndKeepsThePersonsData() throws IOException {
        file("app_webview/Default/Service Worker/Database/CURRENT");
        file("app_webview/Default/Service Worker/ScriptCache/index");
        File caches = file("app_webview/Default/Service Worker/CacheStorage/a/b/index");
        file("app_webview/Service Worker/ScriptCache/index");
        File guardias = file("app_webview/Default/IndexedDB/https_localhost_0.indexeddb.leveldb/CURRENT");
        File session = file("app_webview/Default/Local Storage/leveldb/CURRENT");
        File sqlite = file("databases/sun.db");
        File prefs = file("shared_prefs/sun.xml");

        SunOldScreens.remove(data.getRoot());

        assertFalse(new File(data.getRoot(), "app_webview/Default/Service Worker/Database").exists());
        assertFalse(new File(data.getRoot(), "app_webview/Default/Service Worker/ScriptCache").exists());
        assertFalse(new File(data.getRoot(), "app_webview/Service Worker/ScriptCache").exists());
        assertTrue(caches.exists());
        assertTrue(guardias.exists());
        assertTrue(session.exists());
        assertTrue(sqlite.exists());
        assertTrue(prefs.exists());
    }

    @Test
    public void aNewInstallHasNothingToRemove() {
        SunOldScreens.remove(data.getRoot());
        assertTrue(data.getRoot().exists());
    }
}
