package com.kodaapps.sun;

import android.Manifest;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "SunDownload",
    permissions = @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE })
)
public class SunDownloadPlugin extends Plugin {
    @PluginMethod
    public void writeFile(PluginCall call) {
        // Android 8 and 9 only write to Downloads with this permission; from 10 on MediaStore needs none.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "afterStorageRequest");
            return;
        }
        write(call);
    }

    @PermissionCallback
    private void afterStorageRequest(PluginCall call) {
        if (getPermissionState("storage") != PermissionState.GRANTED) {
            call.reject("storage_denied");
            return;
        }
        write(call);
    }

    private void write(PluginCall call) {
        String filename = call.getString("filename");
        String data = call.getString("data");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        // MediaStore matches the extension only against a bare type ("text/csv", without
        // ";charset=..."); otherwise a repeated name becomes "x.csv (3)" instead of "x (3).csv".
        if (mimeType != null && mimeType.contains(";")) mimeType = mimeType.substring(0, mimeType.indexOf(';')).trim();
        if (filename == null || data == null || filename.contains("/") || filename.contains("\\")) {
            call.reject("invalid_download");
            return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) { call.reject("download_unavailable"); return; }
                try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                    if (out == null) throw new IllegalStateException("download_unavailable");
                    out.write(bytes);
                } catch (Exception error) {
                    getContext().getContentResolver().delete(uri, null, null);
                    throw error;
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                getContext().getContentResolver().update(uri, values, null, null);
            } else {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("download_unavailable");
                try (FileOutputStream out = new FileOutputStream(new File(dir, filename))) {
                    out.write(bytes);
                }
            }
            call.resolve();
        } catch (Exception error) {
            android.util.Log.e("SunDownload", "writeFile failed", error);
            call.reject("download_failed", error);
        }
    }
}
