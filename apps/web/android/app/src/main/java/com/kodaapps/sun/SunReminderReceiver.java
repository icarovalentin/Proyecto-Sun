package com.kodaapps.sun;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/**
 * Shows a guardia reminder when its alarm fires; a tap opens Sun. The claim and the notification
 * run inside the store lock: an alarm from an old list, a previous account or a reused id is
 * dropped, and an account switch cannot slip between validation and display.
 */
public class SunReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL_ID = "sun_guardias";

    @Override
    public void onReceive(Context context, Intent intent) {
        int id = intent.getIntExtra(SunReminderStore.EXTRA_ID, -1);
        String owner = intent.getStringExtra(SunReminderStore.EXTRA_OWNER);
        long generation = intent.getLongExtra(SunReminderStore.EXTRA_GENERATION, -1L);
        if (id < 0 || owner == null || generation <= 0L) return;
        SunReminderStore.deliver(
                context,
                id,
                owner,
                generation,
                new SunReminderStore.FiredListener() {
                    @Override
                    public void onCurrent(SunReminderEntry entry) {
                        show(context, entry);
                    }
                });
    }

    private static void show(Context context, SunReminderEntry entry) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return;
        ensureChannel(context);

        int code =
                SunReminderIdentity.requestCode(
                        entry.owner, entry.id, entry.generation);
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap =
                PendingIntent.getActivity(
                        context,
                        code,
                        open,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder builder =
                new NotificationCompat.Builder(context, CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_launcher_monochrome)
                        .setContentTitle(entry.title)
                        .setContentText(entry.body)
                        .setCategory(NotificationCompat.CATEGORY_REMINDER)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setAutoCancel(true)
                        .setContentIntent(tap);
        try {
            manager.notify(code, builder.build());
        } catch (SecurityException ex) {
            // The person turned notifications off between the check and the post.
        }
    }

    static void ensureChannel(Context context) {
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel =
                new NotificationChannel(
                        CHANNEL_ID,
                        context.getString(R.string.reminder_channel_name),
                        NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(context.getString(R.string.reminder_channel_desc));
        nm.createNotificationChannel(channel);
    }
}
