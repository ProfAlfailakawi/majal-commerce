package kw.edu.glancekit;

import org.json.JSONObject;

/** The server's answer to a snapshot request. */
public final class GlanceAnswer {
    public enum Kind {
        READING,
        /** Nothing changed since the hash the phone sent. */
        SAME,
        /** Signed in, with nothing to show. */
        EMPTY,
        /** The key was withdrawn or the person lost access: what is saved must go. */
        REFUSED,
        /** No answer, or one that says nothing about the reading: keep what is saved. */
        FAILED
    }

    public final Kind kind;
    public final JSONObject reading;
    public final String hash;

    private GlanceAnswer(Kind kind, JSONObject reading, String hash) {
        this.kind = kind;
        this.reading = reading;
        this.hash = hash;
    }

    private static GlanceAnswer of(Kind kind) {
        return new GlanceAnswer(kind, null, "");
    }

    /** status 0 means no answer. */
    public static GlanceAnswer decode(int status, String body) {
        if (status == 401 || status == 403) return of(Kind.REFUSED);
        if (status == 204) return of(Kind.EMPTY);
        if (status != 200 || body == null) return of(Kind.FAILED);
        try {
            JSONObject json = new JSONObject(body);
            if (json.optBoolean("same")) return of(Kind.SAME);
            JSONObject reading = json.optJSONObject("reading");
            return reading == null ? of(Kind.FAILED) : new GlanceAnswer(Kind.READING, reading, json.optString("hash"));
        } catch (Exception error) {
            return of(Kind.FAILED);
        }
    }
}
