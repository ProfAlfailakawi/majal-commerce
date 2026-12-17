package kw.edu.glancekit;

/**
 * Keeps a nudge that arrives while a run is on its way. The order of calls: {@link #nudge} from anywhere; the job calls
 * {@link #begin} before each read and {@link #finish} after it, and goes round again while finish says so.
 */
final class GlanceNudge {
    private boolean dirty;
    private boolean running;

    /** True when a run has to be booked; a running one will see the flag itself. */
    synchronized boolean nudge() {
        dirty = true;
        return !running;
    }

    synchronized void begin() {
        running = true;
        dirty = false;
    }

    /** True to read once more. False ends the run, atomically with the check: a later nudge books a new one. */
    synchronized boolean finish() {
        if (dirty) return true;
        running = false;
        return false;
    }

    /** The system stopped the run, or it gave up with a retry booked. */
    synchronized void stopped() {
        running = false;
    }

    /** While something is running: every half hour, then less often while nothing changes, always inside the expiry. */
    static long activeDelayMs(long unchangedMs) {
        long hour = 3600_000L;
        if (unchangedMs < 2 * hour) return hour / 2;
        return unchangedMs < 6 * hour ? hour : 2 * hour;
    }
}
