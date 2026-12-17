package kw.edu.glancekit;

/** When a reading stops being shown as current, and when its numbers stop being shown at all. */
public final class GlanceLimits {
    public enum Age { FRESH, OLD, EXPIRED }

    public final long oldMs;
    public final long expiredMs;

    public GlanceLimits(int oldMinutes, int expiredMinutes) {
        oldMs = oldMinutes * 60_000L;
        expiredMs = Math.max(oldMinutes, expiredMinutes) * 60_000L;
    }

    /** A reading from the future (the phone's clock was moved) counts as just taken. */
    public Age age(long checkedAt, long now) {
        long passed = now - checkedAt;
        if (passed >= expiredMs) return Age.EXPIRED;
        return passed >= oldMs ? Age.OLD : Age.FRESH;
    }
}
