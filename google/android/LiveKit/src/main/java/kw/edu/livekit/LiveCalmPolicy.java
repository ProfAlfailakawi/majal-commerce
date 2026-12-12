package kw.edu.livekit;

/** Pure decisions used by the on-device store and unit tests. */
public final class LiveCalmPolicy {
    private LiveCalmPolicy() {}

    public static boolean shouldShow(String eventKey, String hiddenKey, long expiresAtMillis, long nowMillis) {
        return eventKey != null && !eventKey.isEmpty() && !eventKey.equals(hiddenKey)
                && expiresAtMillis > nowMillis;
    }

    public static boolean shouldOfferDisable(int hideCount, boolean alreadyAsked) {
        return hideCount >= 3 && !alreadyAsked;
    }

    public static boolean inQuietHours(int minuteOfDay, int start, int end) {
        if (start == end) return false;
        if (start < end) return minuteOfDay >= start && minuteOfDay < end;
        return minuteOfDay >= start || minuteOfDay < end;
    }
}
