package kw.edu.glancekit;

import org.json.JSONObject;

/** What a widget has to say, before any words or colours. */
public final class GlanceState {
    public enum Kind {
        /** Never signed in, or signed out. */
        SIGNED_OUT,
        /** Signed in, nothing to show. */
        EMPTY,
        FRESH,
        /** Shown dimmed, with the time it was last read. */
        OLD,
        /** Too old, or never read yet: calm words, no numbers. */
        EXPIRED
    }

    public final Kind kind;
    /** Only with FRESH and OLD. */
    public final JSONObject reading;
    public final long checkedAt;
    /** The widget is on a lock screen: nothing personal is drawn. */
    public final boolean locked;

    public GlanceState(Kind kind, JSONObject reading, long checkedAt, boolean locked) {
        this.kind = kind;
        this.reading = reading;
        this.checkedAt = checkedAt;
        this.locked = locked;
    }

    public GlanceState onLockScreen() {
        return new GlanceState(kind, null, checkedAt, true);
    }
}
