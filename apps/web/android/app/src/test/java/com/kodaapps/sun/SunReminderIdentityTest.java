package com.kodaapps.sun;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * Contract tests for the Android alarm identity: account + reminder id + generation must be
 * distinct and must not match an old alarm after the account or list changed.
 */
public class SunReminderIdentityTest {

    @Test
    public void dataUriAndRequestCodeAreDistinctByAccountIdAndGeneration() {
        String baseData = SunReminderIdentity.dataUri("account-a", 7, 2L);
        int baseCode = SunReminderIdentity.requestCode("account-a", 7, 2L);

        assertEquals(baseData, SunReminderIdentity.dataUri("account-a", 7, 2L));
        assertEquals(baseCode, SunReminderIdentity.requestCode("account-a", 7, 2L));
        assertTrue(baseCode >= 0);

        assertNotEquals(baseData, SunReminderIdentity.dataUri("account-b", 7, 2L));
        assertNotEquals(baseData, SunReminderIdentity.dataUri("account-a", 8, 2L));
        assertNotEquals(baseData, SunReminderIdentity.dataUri("account-a", 7, 1L));
        assertNotEquals(baseCode, SunReminderIdentity.requestCode("account-b", 7, 2L));
        assertNotEquals(baseCode, SunReminderIdentity.requestCode("account-a", 7, 1L));
        assertNotEquals(baseCode, SunReminderIdentity.requestCode("account-a", 8, 2L));
    }

    @Test
    public void dataUriEncodesOwnerSoSeparatorsCannotCollide() {
        String withSlash = SunReminderIdentity.dataUri("a/b", 7, 1L);
        String plain = SunReminderIdentity.dataUri("a", 7, 1L);
        assertNotEquals(withSlash, plain);
        assertFalse(withSlash.contains("a/b"));
        assertEquals(withSlash, SunReminderIdentity.dataUri(" a/b ", 7, 1L));
        assertNotEquals(
                SunReminderIdentity.dataUri("a b", 7, 1L),
                SunReminderIdentity.dataUri("a+b", 7, 1L));
    }

    @Test
    public void staleAlarmWithSameIdFromAnotherAccountOrGenerationDoesNotMatch() {
        assertTrue(SunReminderIdentity.same("account-a", 7, 1L, "account-a", 7, 1L));
        assertTrue(SunReminderIdentity.same(" account-a ", 7, 1L, "account-a", 7, 1L));
        assertFalse(SunReminderIdentity.same("account-b", 7, 1L, "account-a", 7, 1L));
        assertFalse(SunReminderIdentity.same("account-a", 7, 2L, "account-a", 7, 1L));
        assertFalse(SunReminderIdentity.same("account-a", 8, 1L, "account-a", 7, 1L));
        assertFalse(SunReminderIdentity.same("", 7, 1L, "", 7, 1L));
        assertFalse(SunReminderIdentity.same("account-a", 7, 0L, "account-a", 7, 0L));
        assertFalse(SunReminderIdentity.same(null, 7, 1L, "account-a", 7, 1L));
    }
}
