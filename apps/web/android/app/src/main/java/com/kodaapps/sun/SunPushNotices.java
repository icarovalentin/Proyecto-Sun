package com.kodaapps.sun;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.Map;

/**
 * EX-48: team notices on the phone. Only the account open here gets them: a message for anybody
 * else (somebody who signed out without internet) is dropped, and closing the account clears the
 * ones still on screen.
 */
final class SunPushNotices {
    static final String CHANNEL_ID = "sun_equipos";
    static final String EXTRA_TARGET = "com.kodaapps.sun.PUSH_TARGET";
    static final String EXTRA_OWNER = "com.kodaapps.sun.PUSH_OWNER";
    private static final String PREFS = "sun_push";
    private static final String KEY_OWNER = "owner";
    private static final int NOTIFICATION_ID = 1;

    private SunPushNotices() {}

    /** Whose notices show here; empty for nobody (signed out, or turned off by the person). */
    static synchronized void setOwner(Context context, String owner) {
        SharedPreferences prefs = prefs(context);
        if (owner.equals(prefs.getString(KEY_OWNER, ""))) return;
        prefs.edit().putString(KEY_OWNER, owner).commit();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (CHANNEL_ID.equals(shown.getNotification().getChannelId())) {
                manager.cancel(shown.getTag(), shown.getId());
            }
        }
    }

    static synchronized void show(Context context, Map<String, String> data) {
        String owner = data.get("owner");
        String id = data.get("id");
        String title = data.get("title");
        if (!isFor(prefs(context).getString(KEY_OWNER, ""), owner) || id == null || title == null) return;
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        ensureChannel(context);

        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra(EXTRA_TARGET, data.get("target"));
        open.putExtra(EXTRA_OWNER, owner);
        PendingIntent tap =
                PendingIntent.getActivity(
                        context,
                        id.hashCode(),
                        open,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        String body = data.get("body");
        NotificationCompat.Builder builder =
                new NotificationCompat.Builder(context, CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_launcher_monochrome)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                        .setSubText(data.get("team"))
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setAutoCancel(true)
                        .setContentIntent(tap);
        try {
            manager.notify(id, NOTIFICATION_ID, builder.build());
        } catch (SecurityException ex) {
            // The person turned notifications off between the check and the post.
        }
    }

    static boolean isFor(String openAccount, String owner) {
        return owner != null && !owner.isEmpty() && owner.equals(openAccount);
    }

    private static void ensureChannel(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel =
                new NotificationChannel(
                        CHANNEL_ID,
                        context.getString(R.string.push_channel_name),
                        NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(context.getString(R.string.push_channel_desc));
        manager.createNotificationChannel(channel);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
