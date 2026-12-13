package kw.edu.majal.app;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Pure decisions for Majal's ongoing notification (Android's counterpart of the iPhone Live Activity).
 * No Android types, so the unit tests run it. The reading comes from GET /api/v1/live-activity/state: a launch's public
 * name, counts and times; never a customer, phone, address or amount. The words are the iPhone card's.
 */
final class MajalLiveLogic {

    private MajalLiveLogic() {}

    /** One reading, as the server answers it. A negative number means "not given". */
    static final class Card {
        final String key, kind, phase, title;
        final int sold, cap, count, alerts;
        final long opensAtMs, sinceMs;

        Card(String key, String kind, String phase, String title, int sold, int cap, int count, int alerts, long opensAtMs, long sinceMs) {
            this.key = key;
            this.kind = kind;
            this.phase = phase;
            this.title = title;
            this.sold = sold;
            this.cap = cap;
            this.count = count;
            this.alerts = alerts;
            this.opensAtMs = opensAtMs;
            this.sinceMs = sinceMs;
        }

        boolean fulfil() { return "fulfil".equals(kind); }
        int remaining() { return cap > 0 ? Math.max(0, cap - sold) : -1; }
    }

    /** The big line: the launch's public name, or how many orders wait. */
    static String headline(Card card) {
        if (card.fulfil()) {
            if ("clear".equals(card.phase) || card.count <= 0) return "كل الطلبات سُلّمت";
            if (card.count == 1) return "طلب واحد بانتظار التسليم";
            if (card.count == 2) return "طلبان بانتظار التسليم";
            if (card.count <= 10) return card.count + " طلبات بانتظار التسليم";
            return card.count + " طلبًا بانتظار التسليم";
        }
        return card.title == null || card.title.isEmpty() ? "إطلاق ستتابعه" : card.title;
    }

    /** The small line above it. */
    static String eyebrow(Card card) {
        if (card.fulfil()) return "غرفة العمليات";
        if ("soon".equals(card.phase)) return "إطلاق ستتابعه يفتح قريبًا";
        if ("soldout".equals(card.phase)) return "نفدت الكمية";
        return "إطلاق ستتابعه متاح الآن";
    }

    /** The detail line: the stock left, or the capacity alerts. Empty when there is nothing to add. */
    static String line(Card card) {
        if (card.fulfil()) {
            if (card.alerts <= 0) return "";
            return card.alerts == 1 ? "تنبيه طاقة واحد" : card.alerts + " تنبيهات طاقة";
        }
        if ("soon".equals(card.phase)) return "";
        if (card.cap <= 0) return "";
        return "soldout".equals(card.phase) ? "نفدت الكمية" : "المتبقي " + card.remaining() + " من " + card.cap;
    }

    /** 0..100 for the progress bar (the share sold of a capped launch); -1 when there is no bar. */
    static int progress(Card card) {
        if (card.fulfil() || "soon".equals(card.phase) || card.cap <= 0) return -1;
        return Math.max(0, Math.min(100, Math.round(100f * card.sold / card.cap)));
    }

    /** The time the notification's own clock runs from: the opening (counting down) or the oldest waiting order (counting up). 0: none. */
    static long clockMs(Card card, long nowMs) {
        if ("soon".equals(card.phase) && card.opensAtMs > nowMs) return card.opensAtMs;
        if (card.fulfil() && "queue".equals(card.phase) && card.sinceMs > 0 && card.sinceMs <= nowMs) return card.sinceMs;
        return 0;
    }

    static boolean countsDown(Card card) { return "soon".equals(card.phase); }

    /** A missed job must never leave an old count or a countdown at 0:00 on the phone. */
    static long timeoutMs(Card card, long nowMs) {
        long maxAge = 30 * 60 * 1000L;
        if ("soon".equals(card.phase) && card.opensAtMs > 0) {
            return Math.max(1, Math.min(maxAge, card.opensAtMs - nowMs));
        }
        return maxAge;
    }

    /** One sound, only when a countdown has just turned into the sale being open. */
    static boolean alerts(String previousPhase, String phase) {
        return "soon".equals(previousPhase) && "live".equals(phase);
    }

    /** «إخفاء» covers one card only: this launch, or the queue. */
    static boolean hidden(String key, String hiddenKey) {
        if (key == null || key.isEmpty() || hiddenKey == null || hiddenKey.isEmpty()) return false;
        return key.equals(hiddenKey) || fingerprint(key).equals(hiddenKey);
    }

    static String fingerprint(String key) {
        if (key != null && key.matches("[a-f0-9]{64}")) return key;
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(String.valueOf(key).getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder(64);
            for (byte b : digest) out.append(String.format(java.util.Locale.ROOT, "%02x", b));
            return out.toString();
        } catch (Exception impossible) { return ""; }
    }

    /** The page a tap opens: the same destinations the iPhone card opens. */
    static String openPath(Card card) { return "/"; }
}
