package kw.edu.livekit;

import java.util.Collection;

/** Selects one current event. A larger priority wins; ties use the stable event key. */
public final class LivePriority {
    private LivePriority() {}

    public static final class Event {
        public final String key;
        public final int priority;
        public final long expiresAtMillis;

        public Event(String key, int priority, long expiresAtMillis) {
            this.key = key;
            this.priority = priority;
            this.expiresAtMillis = expiresAtMillis;
        }
    }

    public static final class Selection {
        public final Event focus;
        public final int otherCount;

        private Selection(Event focus, int otherCount) {
            this.focus = focus;
            this.otherCount = otherCount;
        }
    }

    public static Selection choose(Collection<Event> events, long nowMillis) {
        Event focus = null;
        int active = 0;
        for (Event candidate : events) {
            if (candidate == null || candidate.key == null || candidate.key.isEmpty()
                    || candidate.expiresAtMillis <= nowMillis) continue;
            active++;
            if (focus == null || candidate.priority > focus.priority
                    || (candidate.priority == focus.priority && candidate.key.compareTo(focus.key) < 0)) {
                focus = candidate;
            }
        }
        return new Selection(focus, Math.max(0, active - 1));
    }
}
