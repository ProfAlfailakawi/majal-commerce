package kw.edu.livekit;

import java.util.Map;

/** Strict parser for a server-authored live event. Unknown or expired data is ignored. */
public final class LiveFcm {
    private LiveFcm() {}

    public static final class Event {
        public final String action;
        public final String kind;
        public final String key;
        public final long expiresAtMillis;

        private Event(String action, String kind, String key, long expiresAtMillis) {
            this.action = action;
            this.kind = kind;
            this.key = key;
            this.expiresAtMillis = expiresAtMillis;
        }
    }

    public static Event parse(Map<String, String> data, long nowMillis) {
        if (data == null || !"1".equals(data.get("liveVersion"))) return null;
        String action = data.get("liveAction");
        String kind = data.get("liveKind");
        String key = data.get("liveKey");
        if (!("start".equals(action) || "update".equals(action) || "end".equals(action))
                || kind == null || !kind.matches("[a-z_]{1,32}")
                || key == null || !key.matches("[A-Za-z0-9_-]{1,128}")) return null;
        long expiresAt;
        try { expiresAt = Long.parseLong(data.get("liveExpiresAt")); }
        catch (RuntimeException e) { return null; }
        if (!"end".equals(action) && (expiresAt <= nowMillis || expiresAt > nowMillis + 86400000L)) return null;
        return new Event(action, kind, key, expiresAt);
    }
}
