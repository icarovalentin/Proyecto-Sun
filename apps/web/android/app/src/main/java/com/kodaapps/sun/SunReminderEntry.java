package com.kodaapps.sun;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * V11-1: one guardia reminder as stored and armed by SunReminderLedger. The owner (account)
 * and generation are stamped by the store so an alarm armed for an old list can never show
 * a notification after the list was replaced or the account changed.
 */
final class SunReminderEntry {
    final int id;
    final long at;
    final String title;
    final String body;
    final String owner;
    final long generation;

    SunReminderEntry(
            int id, long at, String title, String body, String owner, long generation) {
        this.id = id;
        this.at = at;
        this.title = title;
        this.body = body;
        this.owner = owner;
        this.generation = generation;
    }

    SunReminderEntry stamp(String newOwner, long newGeneration) {
        return new SunReminderEntry(id, at, title, body, newOwner, newGeneration);
    }

    JSONObject toJson() throws JSONException {
        JSONObject out = new JSONObject();
        out.put("id", id);
        out.put("at", at);
        out.put("title", title);
        out.put("body", body);
        out.put("owner", owner);
        out.put("generation", generation);
        return out;
    }

    /** Parses a reminder sent by the web layer (before owner and generation are stamped). */
    static SunReminderEntry fromIncoming(JSONObject o) {
        if (o == null) return null;
        Object rawId = o.opt("id");
        Object rawAt = o.opt("at");
        Object rawTitle = o.opt("title");
        Object rawBody = o.opt("body");
        if (!(rawId instanceof Number) || !(rawAt instanceof Number)) return null;
        if (!(rawTitle instanceof String) || !(rawBody instanceof String)) return null;
        double idValue = ((Number) rawId).doubleValue();
        double atValue = ((Number) rawAt).doubleValue();
        if (Math.rint(idValue) != idValue || Math.rint(atValue) != atValue) return null;
        int id = ((Number) rawId).intValue();
        long at = ((Number) rawAt).longValue();
        if (id < 0 || at <= 0) return null;
        return new SunReminderEntry(id, at, (String) rawTitle, (String) rawBody, "", 0L);
    }

    /** Strict parse of a persisted entry; null when any field is missing or malformed. */
    static SunReminderEntry fromStored(JSONObject o) {
        if (o == null) return null;
        Object rawId = o.opt("id");
        Object rawAt = o.opt("at");
        Object rawTitle = o.opt("title");
        Object rawBody = o.opt("body");
        Object rawOwner = o.opt("owner");
        Object rawGeneration = o.opt("generation");
        if (!(rawId instanceof Number) || !(rawAt instanceof Number)) return null;
        if (!(rawTitle instanceof String) || !(rawBody instanceof String)) return null;
        if (!(rawOwner instanceof String) || !(rawGeneration instanceof Number)) return null;
        double idValue = ((Number) rawId).doubleValue();
        double atValue = ((Number) rawAt).doubleValue();
        double generationValue = ((Number) rawGeneration).doubleValue();
        if (Math.rint(idValue) != idValue
                || Math.rint(atValue) != atValue
                || Math.rint(generationValue) != generationValue) return null;
        int id = ((Number) rawId).intValue();
        long at = ((Number) rawAt).longValue();
        long generation = ((Number) rawGeneration).longValue();
        String owner = (String) rawOwner;
        if (id < 0 || at <= 0 || generation <= 0 || !SunReminderIdentity.validOwner(owner)) {
            return null;
        }
        return new SunReminderEntry(id, at, (String) rawTitle, (String) rawBody, owner, generation);
    }
}
