package com.kodaapps.sun;

import java.nio.charset.StandardCharsets;

/**
 * V11-1: identity of one scheduled reminder alarm. Every alarm belongs to one account, one
 * reminder id and one schedule generation, and both the Android PendingIntent request code and
 * its data URI include all three, so a token from an older list or another account is a
 * different Android identity and can never be updated to point at a newer reminder.
 */
final class SunReminderIdentity {
    private static final String SCHEME = "sunreminder";

    private SunReminderIdentity() {}

    static String normalizeOwner(String owner) {
        return owner == null ? "" : owner.trim();
    }

    static boolean validOwner(String owner) {
        return !normalizeOwner(owner).isEmpty();
    }

    /** Data URI that makes the PendingIntent identity unique per account + id + generation. */
    static String dataUri(String owner, int id, long generation) {
        return SCHEME + "://" + encode(normalizeOwner(owner)) + "/" + id + "/" + generation;
    }

    /** Deterministic non-negative 31-bit request code; the data URI remains the main identity. */
    static int requestCode(String owner, int id, long generation) {
        String key = dataUri(owner, id, generation);
        int hash = 0x811c9dc5;
        for (int i = 0; i < key.length(); i++) {
            hash ^= key.charAt(i);
            hash *= 0x01000193;
        }
        return hash & 0x7fffffff;
    }

    /** True only for the exact possible account, id and generation stored in the list. */
    static boolean same(
            String storedOwner,
            int storedId,
            long storedGeneration,
            String alarmOwner,
            int alarmId,
            long alarmGeneration) {
        if (!validOwner(storedOwner) || !validOwner(alarmOwner) || storedGeneration <= 0L) {
            return false;
        }
        return storedId == alarmId
                && storedGeneration == alarmGeneration
                && normalizeOwner(storedOwner).equals(normalizeOwner(alarmOwner));
    }

    private static String encode(String value) {
        byte[] bytes = normalizeOwner(value).getBytes(StandardCharsets.UTF_8);
        StringBuilder out = new StringBuilder(bytes.length);
        for (byte b : bytes) {
            int c = b & 0xff;
            if ((c >= 'A' && c <= 'Z')
                    || (c >= 'a' && c <= 'z')
                    || (c >= '0' && c <= '9')
                    || c == '-'
                    || c == '.'
                    || c == '_'
                    || c == '~') {
                out.append((char) c);
            } else {
                out.append('%');
                out.append(Character.toUpperCase(Character.forDigit((c >> 4) & 0xf, 16)));
                out.append(Character.toUpperCase(Character.forDigit(c & 0xf, 16)));
            }
        }
        return out.toString();
    }
}
