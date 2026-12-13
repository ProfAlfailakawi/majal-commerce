package kw.edu.majal.app;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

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
        final int sold, cap, count, alerts, step, steps;
        final long opensAtMs, sinceMs;

        Card(String key, String kind, String phase, String title, int sold, int cap, int count, int alerts, long opensAtMs, long sinceMs) {
            this(key, kind, phase, title, sold, cap, count, alerts, opensAtMs, sinceMs, 0, 0);
        }

        Card(String key, String kind, String phase, String title, int sold, int cap, int count, int alerts, long opensAtMs, long sinceMs, int step, int steps) {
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
            this.step = step;
            this.steps = steps;
        }

        boolean fulfil() { return "fulfil".equals(kind); }
        int remaining() { return cap > 0 ? Math.max(0, cap - sold) : -1; }
    }

    static boolean english() { return "en".equals(Locale.getDefault().getLanguage()); }

    private static String countLine(int count, boolean en, String one, String two, String many, String oneEn, String manyEn) {
        int n = Math.max(0, count);
        if (en) return n + " " + (n == 1 ? oneEn : manyEn);
        if (n == 1) return one;
        if (n == 2) return two;
        if (n <= 10) return n + " " + many;
        return n + " " + one.replace(" واحد", "ًا");
    }

    /** A fixed, role-safe headline; only a public launch title can be supplied by the authenticated page path. */
    static String headline(Card card) {
        boolean en = english();
        switch (card.kind) {
            case "fulfil":
                if ("clear".equals(card.phase) || card.count <= 0) return en ? "All orders handed over" : "كل الطلبات سُلّمت";
                return countLine(card.count, en, "طلب واحد بانتظار التسليم", "طلبان بانتظار التسليم", "طلبات بانتظار التسليم", "order waiting", "orders waiting");
            case "order": return "delivered".equals(card.phase) ? (en ? "Order handed over" : "تم تسليم الطلب") : (en ? "Order in progress" : "طلبك قيد التنفيذ");
            case "decide": return "clear".equals(card.phase) ? (en ? "Decisions complete" : "اكتملت القرارات") : (en ? "Waiting for your decision" : "بانتظار قرارك");
            case "gates": return "ready".equals(card.phase) ? (en ? "Ready to launch" : "جاهز للإطلاق") : (en ? "Launch readiness" : "جاهزية الإطلاق");
            case "mine":
                if ("soldout".equals(card.phase)) return en ? "Your launch is complete" : "اكتملت كمية إطلاقك";
                if ("soon".equals(card.phase)) return en ? "Your launch opens soon" : "إطلاقك يفتح قريبًا";
                return en ? "Your launch is live" : "إطلاقك متاح الآن";
            case "review":
                if ("approved".equals(card.phase)) return en ? "Review complete" : "اكتملت المراجعة";
                if ("returned".equals(card.phase)) return en ? "Review needs attention" : "المراجعة تحتاج إجراء";
                return en ? "Review in progress" : "طلبك قيد المراجعة";
            case "verify":
                if ("verified".equals(card.phase)) return en ? "Verification complete" : "اكتمل التحقق";
                if ("action".equals(card.phase)) return en ? "Action needed" : "يلزم إجراء للتحقق";
                return en ? "Verification in progress" : "التحقق قيد المراجعة";
            case "waitlist": return en ? "Waiting list" : "قائمة انتظار الافتتاح";
            case "launch":
                if (card.title != null && !card.title.isEmpty()) return card.title;
                return en ? "Followed launch" : "إطلاق ستتابعه";
            default: return en ? "App update" : "تحديث التطبيق";
        }
    }

    /** The small line above it. */
    static String eyebrow(Card card) {
        boolean en = english();
        switch (card.kind) {
            case "fulfil": return en ? "Operations" : "غرفة العمليات";
            case "order": return en ? "Order" : "الطلب";
            case "decide": return en ? "Decision queue" : "قائمة القرارات";
            case "gates": return en ? "Launch gates" : "متطلبات الإطلاق";
            case "mine": return en ? "Your launch" : "إطلاقك";
            case "review": return en ? "Product review" : "مراجعة المنتج";
            case "verify": return en ? "Supplier verification" : "التحقق من المورد";
            case "waitlist": return en ? "Opening waitlist" : "قائمة انتظار الافتتاح";
            default:
                if ("soon".equals(card.phase)) return en ? "Followed launch opens soon" : "إطلاق ستتابعه يفتح قريبًا";
                if ("soldout".equals(card.phase)) return en ? "Sold out" : "نفدت الكمية";
                return en ? "Followed launch" : "إطلاق ستتابعه متاح الآن";
        }
    }

    /** The detail line: the stock left, or the capacity alerts. Empty when there is nothing to add. */
    static String line(Card card) {
        boolean en = english();
        if (card.fulfil()) {
            if (card.alerts <= 0) return "";
            return en ? card.alerts + (card.alerts == 1 ? " capacity alert" : " capacity alerts")
                : card.alerts == 1 ? "تنبيه طاقة واحد" : card.alerts + " تنبيهات طاقة";
        }
        if ("launch".equals(card.kind) || "mine".equals(card.kind)) {
            if ("soon".equals(card.phase) || card.cap <= 0) return "";
            return "soldout".equals(card.phase) ? (en ? "Sold out" : "نفدت الكمية")
                : en ? card.remaining() + " of " + card.cap + " left" : "المتبقي " + card.remaining() + " من " + card.cap;
        }
        if ("decide".equals(card.kind) && card.count > 0)
            return en ? card.count + (card.count == 1 ? " item waiting" : " items waiting")
                : countLine(card.count, false, "طلب واحد بانتظار القرار", "طلبان بانتظار القرار", "طلبات بانتظار القرار", "", "");
        if ("gates".equals(card.kind) && card.cap > 0) return en ? card.count + " of " + card.cap + " ready" : "اكتمل " + card.count + " من " + card.cap;
        if ("waitlist".equals(card.kind) && card.count > 0) return en ? card.count + (card.count == 1 ? " person waiting" : " people waiting") : card.count + " بانتظار الافتتاح";
        if (("review".equals(card.kind) || "verify".equals(card.kind)) && card.steps > 0) return en ? "Step " + card.step + " of " + card.steps : "المرحلة " + card.step + " من " + card.steps;
        return "";
    }

    /** 0..100 for the progress bar (the share sold of a capped launch); -1 when there is no bar. */
    static int progress(Card card) {
        if ((!"launch".equals(card.kind) && !"mine".equals(card.kind)) || "soon".equals(card.phase) || card.cap <= 0) return -1;
        return Math.max(0, Math.min(100, Math.round(100f * card.sold / card.cap)));
    }

    /** The time the notification's own clock runs from: the opening (counting down) or the oldest waiting order (counting up). 0: none. */
    static long clockMs(Card card, long nowMs) {
        if (("soon".equals(card.phase) && card.opensAtMs > nowMs)) return card.opensAtMs;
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
