package com.kodaapps.sun;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

/** The system drops alarms on reboot and on app update; arm the pending reminders again. */
public class SunReminderBootReceiver extends BroadcastReceiver {
    private static final String TAG = "SunReminderBoot";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            SunReminderLedger.Result result = SunReminderStore.rearm(context);
            if (!result.ok) {
                Log.e(TAG, "Could not rearm reminders: " + result.error);
            }
        }
    }
}
