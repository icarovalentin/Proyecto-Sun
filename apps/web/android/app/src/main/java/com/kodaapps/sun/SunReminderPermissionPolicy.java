package com.kodaapps.sun;

/**
 * V11-1: notification permission rules for Android, kept pure so they can be unit tested.
 *
 * <p>On Android 13+ a first refusal still allows asking again; only a permanent refusal turns
 * the state into "denied". Dismissing the system dialog without choosing (or a refusal that can
 * still be retried) keeps "default" so the app keeps offering the button. KEY_ASKED is stamped
 * only after the system answered, never before showing the dialog.
 */
final class SunReminderPermissionPolicy {
    private SunReminderPermissionPolicy() {}

    static final class Outcome {
        final boolean asked;
        final boolean deniedOnce;

        Outcome(boolean asked, boolean deniedOnce) {
            this.asked = asked;
            this.deniedOnce = deniedOnce;
        }
    }

    /**
     * @param notificationsEnabled value of NotificationManagerCompat.areNotificationsEnabled()
     * @param runtimeGranted POST_NOTIFICATIONS runtime permission (ignored before Android 13)
     * @param sdkInt Build.VERSION.SDK_INT
     * @param asked stored flag meaning the system will not show the dialog again
     */
    static String state(
            boolean notificationsEnabled, boolean runtimeGranted, int sdkInt, boolean asked) {
        if (sdkInt < 33) return notificationsEnabled ? "granted" : "denied";
        if (notificationsEnabled && runtimeGranted) return "granted";
        if (runtimeGranted) return "denied";
        return asked ? "denied" : "default";
    }

    /**
     * Flags to store after the system dialog answered. A dialog dismissed without a decision
     * (not granted, no rationale and no earlier real denial) leaves "default".
     */
    static Outcome afterRequest(
            boolean notificationsEnabled,
            boolean rationale,
            boolean asked,
            boolean deniedOnce) {
        if (notificationsEnabled) return new Outcome(true, false);
        if (rationale) return new Outcome(false, true);
        if (deniedOnce) return new Outcome(true, true);
        return new Outcome(asked, deniedOnce);
    }
}
