package com.kodaapps.sun;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** JVM tests for the Android 13+ notification permission state machine. */
public class SunReminderPermissionPolicyTest {
    private static final int ANDROID_12 = 31;
    private static final int ANDROID_13 = 33;

    @Test
    public void beforeAndroid13ThereIsNoRuntimeDialog() {
        assertEquals(
                "granted",
                SunReminderPermissionPolicy.state(true, false, ANDROID_12, false));
        assertEquals(
                "denied", SunReminderPermissionPolicy.state(false, false, ANDROID_12, false));
        // Blocked in system settings, even though the runtime flag is not used before 13.
        assertEquals(
                "denied", SunReminderPermissionPolicy.state(false, true, ANDROID_12, false));
    }

    @Test
    public void firstRefusalStillAllowsAskingAgain() {
        SunReminderPermissionPolicy.Outcome outcome =
                SunReminderPermissionPolicy.afterRequest(false, true, false, false);
        assertFalse(outcome.asked);
        assertTrue(outcome.deniedOnce);
        assertEquals(
                "default",
                SunReminderPermissionPolicy.state(false, false, ANDROID_13, outcome.asked));
    }

    @Test
    public void secondRefusalWithoutRationaleBecomesDenied() {
        SunReminderPermissionPolicy.Outcome outcome =
                SunReminderPermissionPolicy.afterRequest(false, false, false, true);
        assertTrue(outcome.asked);
        assertEquals(
                "denied",
                SunReminderPermissionPolicy.state(false, false, ANDROID_13, outcome.asked));
    }

    @Test
    public void dismissedDialogWithoutDecisionKeepsDefaultAndCanAskAgain() {
        SunReminderPermissionPolicy.Outcome outcome =
                SunReminderPermissionPolicy.afterRequest(false, false, false, false);
        assertFalse(outcome.asked);
        assertFalse(outcome.deniedOnce);
        assertEquals(
                "default",
                SunReminderPermissionPolicy.state(false, false, ANDROID_13, outcome.asked));
        // Asking again and dismissing again still does not turn into "denied".
        SunReminderPermissionPolicy.Outcome again =
                SunReminderPermissionPolicy.afterRequest(
                        false, false, outcome.asked, outcome.deniedOnce);
        assertFalse(again.asked);
        assertEquals(
                "default",
                SunReminderPermissionPolicy.state(false, false, ANDROID_13, again.asked));
        // A real denial after dismissals is recognized as soon as the system reports rationale.
        SunReminderPermissionPolicy.Outcome denied =
                SunReminderPermissionPolicy.afterRequest(false, true, again.asked, again.deniedOnce);
        assertFalse(denied.asked);
        assertTrue(denied.deniedOnce);
    }

    @Test
    public void grantClearsRefusalFlags() {
        SunReminderPermissionPolicy.Outcome outcome =
                SunReminderPermissionPolicy.afterRequest(true, false, false, true);
        assertTrue(outcome.asked);
        assertFalse(outcome.deniedOnce);
        assertEquals(
                "granted",
                SunReminderPermissionPolicy.state(true, true, ANDROID_13, outcome.asked));
    }

    @Test
    public void runtimeGrantedButNotificationsDisabledIsDenied() {
        assertEquals(
                "denied",
                SunReminderPermissionPolicy.state(false, true, ANDROID_13, false));
    }
}
