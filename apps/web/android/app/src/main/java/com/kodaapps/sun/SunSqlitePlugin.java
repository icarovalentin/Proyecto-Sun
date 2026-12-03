package com.kodaapps.sun;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Durable native SQLite mirror for Sun's local Dexie tables.
 * Stores rows in the app's private databases directory so WebView cache/storage
 * eviction never wipes user guardias, institutions, cobros, or outbox state.
 */
@CapacitorPlugin(name = "SunSqlite")
public class SunSqlitePlugin extends Plugin {

    private static final String DB_NAME = "sun_native.db";
    private static final int DB_VERSION = 1;
    private static final String TABLE_KV = "sun_kv";

    private SunDbHelper helper;

    @Override
    public void load() {
        helper = new SunDbHelper(getContext());
    }

    @PluginMethod
    public void dumpAll(PluginCall call) {
        JSArray rows = new JSArray();
        SQLiteDatabase db = helper.getReadableDatabase();
        try (
            Cursor cursor = db.rawQuery(
                "SELECT tbl, row_key, payload FROM " + TABLE_KV + " ORDER BY tbl, row_key",
                null
            )
        ) {
            while (cursor.moveToNext()) {
                JSObject row = new JSObject();
                row.put("tbl", cursor.getString(0));
                row.put("rowKey", cursor.getString(1));
                row.put("payload", cursor.getString(2));
                rows.put(row);
            }
        }
        JSObject result = new JSObject();
        result.put("rows", rows);
        call.resolve(result);
    }

    @PluginMethod
    public void saveSnapshot(PluginCall call) {
        JSArray rows = call.getArray("rows");
        if (rows == null) {
            call.reject("Missing rows array");
            return;
        }
        SQLiteDatabase db = helper.getWritableDatabase();
        db.beginTransaction();
        try {
            db.execSQL("DELETE FROM " + TABLE_KV);
            SQLiteStatement stmt = db.compileStatement(
                "INSERT OR REPLACE INTO " + TABLE_KV + " (tbl, row_key, payload) VALUES (?, ?, ?)"
            );
            for (int i = 0; i < rows.length(); i++) {
                JSONObject item = rows.getJSONObject(i);
                stmt.clearBindings();
                stmt.bindString(1, item.getString("tbl"));
                stmt.bindString(2, item.getString("rowKey"));
                stmt.bindString(3, item.getString("payload"));
                stmt.executeInsert();
            }
            db.setTransactionSuccessful();
            call.resolve();
        } catch (JSONException ex) {
            call.reject("Invalid row payload: " + ex.getMessage(), ex);
        } finally {
            db.endTransaction();
        }
    }

    @PluginMethod
    public void wipeAll(PluginCall call) {
        SQLiteDatabase db = helper.getWritableDatabase();
        db.beginTransaction();
        try {
            db.execSQL("DELETE FROM " + TABLE_KV);
            db.setTransactionSuccessful();
            call.resolve();
        } finally {
            db.endTransaction();
        }
    }

    private static final class SunDbHelper extends SQLiteOpenHelper {

        SunDbHelper(Context context) {
            super(context, DB_NAME, null, DB_VERSION);
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS " +
                TABLE_KV +
                " (tbl TEXT NOT NULL, row_key TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (tbl, row_key))"
            );
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            onCreate(db);
        }
    }
}
