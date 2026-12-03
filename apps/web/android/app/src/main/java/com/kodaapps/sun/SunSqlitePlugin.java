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
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/** Durable Android mirror of account-scoped WebView storage. */
@CapacitorPlugin(name = "SunSqlite")
public class SunSqlitePlugin extends Plugin {

    private static final String DB_NAME = "sun_native.db";
    private static final int DB_VERSION = 2;
    private static final String TABLE_KV = "sun_account_kv";
    private static final String TABLE_ERASED = "sun_erased_accounts";
    private static final Pattern ACCOUNT_ID = Pattern.compile(
        "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
    );

    private SunDbHelper helper;

    @Override
    public void load() {
        helper = new SunDbHelper(getContext());
    }

    private String requireAccount(PluginCall call) {
        String accountId = call.getString("accountId");
        if (accountId == null || !("guest".equals(accountId) || ACCOUNT_ID.matcher(accountId).matches())) {
            call.reject("Missing or invalid account ID");
            return null;
        }
        return accountId;
    }

    /** Read the version 1 mirror without assigning an owner or changing its rows. */
    @PluginMethod
    public void dumpLegacy(PluginCall call) {
        JSArray rows = new JSArray();
        SQLiteDatabase db = helper.getReadableDatabase();
        try (
            Cursor exists = db.rawQuery(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sun_kv'", null
            )
        ) {
            if (exists.moveToFirst()) {
                try (Cursor cursor = db.rawQuery(
                    "SELECT tbl, row_key, payload FROM sun_kv ORDER BY tbl, row_key", null
                )) {
                    while (cursor.moveToNext()) {
                        JSObject row = new JSObject();
                        row.put("tbl", cursor.getString(0));
                        row.put("rowKey", cursor.getString(1));
                        row.put("payload", cursor.getString(2));
                        rows.put(row);
                    }
                }
            }
            JSObject result = new JSObject();
            result.put("rows", rows);
            call.resolve(result);
        } catch (RuntimeException ex) {
            call.reject("Could not read previous storage", ex);
        }
    }

    @PluginMethod
    public void dumpAll(PluginCall call) {
        String accountId = requireAccount(call);
        if (accountId == null) return;
        JSArray rows = new JSArray();
        SQLiteDatabase db = helper.getReadableDatabase();
        try (
            Cursor cursor = db.rawQuery(
                "SELECT tbl, row_key, payload FROM " + TABLE_KV + " WHERE account_id = ? ORDER BY tbl, row_key",
                new String[] { accountId }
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
        String accountId = requireAccount(call);
        if (accountId == null) return;
        JSArray rows = call.getArray("rows");
        if (rows == null) {
            call.reject("Missing rows array");
            return;
        }
        SQLiteDatabase db = helper.getWritableDatabase();
        db.beginTransaction();
        try (
            Cursor erased = db.rawQuery(
                "SELECT 1 FROM " + TABLE_ERASED + " WHERE account_id = ?", new String[] { accountId }
            );
            SQLiteStatement stmt = db.compileStatement(
                "INSERT OR REPLACE INTO " + TABLE_KV + " (account_id, tbl, row_key, payload) VALUES (?, ?, ?, ?)"
            )
        ) {
            if (erased.moveToFirst()) {
                call.reject("Account storage was erased");
                return;
            }
            db.delete(TABLE_KV, "account_id = ?", new String[] { accountId });
            for (int i = 0; i < rows.length(); i++) {
                JSONObject item = rows.getJSONObject(i);
                stmt.bindString(1, accountId);
                stmt.bindString(2, item.getString("tbl"));
                stmt.bindString(3, item.getString("rowKey"));
                stmt.bindString(4, item.getString("payload"));
                stmt.executeInsert();
            }
            db.setTransactionSuccessful();
        } catch (JSONException | RuntimeException ex) {
            call.reject("Could not save account snapshot", ex);
            return;
        } finally {
            db.endTransaction();
        }
        call.resolve();
    }

    @PluginMethod
    public void wipeAll(PluginCall call) {
        wipe(call, false);
    }

    @PluginMethod
    public void eraseAccount(PluginCall call) {
        wipe(call, true);
    }

    private void wipe(PluginCall call, boolean erased) {
        String accountId = requireAccount(call);
        if (accountId == null) return;
        SQLiteDatabase db = helper.getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete(TABLE_KV, "account_id = ?", new String[] { accountId });
            if (erased) {
                db.execSQL(
                    "INSERT OR IGNORE INTO " + TABLE_ERASED + " (account_id) VALUES (?)",
                    new Object[] { accountId }
                );
            }
            db.setTransactionSuccessful();
        } catch (RuntimeException ex) {
            call.reject("Could not erase account storage", ex);
            return;
        } finally {
            db.endTransaction();
        }
        call.resolve();
    }

    private static final class SunDbHelper extends SQLiteOpenHelper {

        SunDbHelper(Context context) {
            super(context, DB_NAME, null, DB_VERSION);
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS " + TABLE_KV +
                " (account_id TEXT NOT NULL, tbl TEXT NOT NULL, row_key TEXT NOT NULL, payload TEXT NOT NULL," +
                " PRIMARY KEY (account_id, tbl, row_key))"
            );
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS " + TABLE_ERASED + " (account_id TEXT NOT NULL PRIMARY KEY)"
            );
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            // The v1 sun_kv table has no owner. Keep it intact and never restore it to an account.
            onCreate(db);
        }
    }
}
