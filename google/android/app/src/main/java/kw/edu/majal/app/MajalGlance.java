package kw.edu.majal.app;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The reading and its words, as apple/ios/App/Shared/MajalGlance.swift says them. No Android types, so unit tests run it.
 * It holds a status, counts, times and a launch's public name: never a person or an amount.
 */
final class MajalGlance {
    static final long LIVE_OLD_MS = 15 * 60_000L;
    static final long LIVE_EXPIRED_MS = 60 * 60_000L;

    static final class Launch {
        String id, name, state;
        /** Seconds since 1970; 0 when the launch has no hour. */
        long opensAt;
        int left = -1, cap;
    }

    String role, kind, phase;
    int count, left = -1, cap;
    long opensAt, since;
    final List<Launch> launches = new ArrayList<>();

    static MajalGlance parse(JSONObject json) {
        if (json == null || json.optString("role").isEmpty()) return null;
        MajalGlance g = new MajalGlance();
        g.role = json.optString("role");
        g.kind = json.optString("kind", "none");
        g.phase = json.optString("phase");
        g.count = json.optInt("count");
        g.left = json.optInt("left", -1);
        g.cap = json.optInt("cap");
        g.opensAt = json.optLong("opensAt");
        g.since = json.optLong("since");
        JSONArray list = json.optJSONArray("launches");
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject from = list.optJSONObject(i);
            if (from == null) continue;
            Launch l = new Launch();
            l.id = from.optString("id");
            l.name = from.optString("name");
            l.state = from.optString("state");
            l.opensAt = from.optLong("opensAt");
            l.left = from.optInt("left", -1);
            l.cap = from.optInt("cap");
            g.launches.add(l);
        }
        return g;
    }

    /** While a sale is open a reading ages in minutes. */
    boolean selling() {
        for (Launch l : launches) if ("live".equals(l.state)) return true;
        return false;
    }

    /** The next moment (ms) the face changes by the clock: a launch's hour, or a sale's next age check. */
    static long[] moments(MajalGlance g, long now) {
        if (g == null) return new long[0];
        List<Long> at = new ArrayList<>();
        if (g.opensAt * 1000 > now) at.add(g.opensAt * 1000);
        for (Launch l : g.launches) if (l.opensAt * 1000 > now) at.add(l.opensAt * 1000);
        if (g.selling()) at.add(now + LIVE_OLD_MS);
        long[] out = new long[at.size()];
        for (int i = 0; i < out.length; i++) out[i] = at.get(i);
        return out;
    }

    /** The one line for this role, and the figure beside it when a figure says more than words ("" otherwise). */
    String[] now() {
        switch (kind) {
            case "order":
                if ("delivered".equals(phase)) return new String[] {"استلمت طلبك", ""};
                return count > 1 ? new String[] {"طلباتك قيد التجهيز", "" + count} : new String[] {"طلبك قيد التجهيز", ""};
            case "fulfil":
                return count == 0 ? new String[] {"لا طلبات بانتظار التسليم", ""} : new String[] {"بانتظار التسليم", "" + count};
            case "decide":
                return count == 0 ? new String[] {"لا شيء بانتظار قرارك", ""} : new String[] {"بانتظار قرارك", "" + count};
            case "mine":
                if ("soldout".equals(phase)) return new String[] {"نفدت كمية إطلاقك", ""};
                return left < 0 || cap <= 0 ? new String[] {"إطلاقك مفتوح الآن", ""} : new String[] {"المتبقي من إطلاقك، من " + cap, "" + left};
            case "review":
                return new String[] {"approved".equals(phase) ? "اعتُمد منتجك" : "returned".equals(phase) ? "أُعيد منتجك للمراجعة" : "منتجك قيد المراجعة", ""};
            case "verify":
                return new String[] {"verified".equals(phase) ? "اكتمل توثيقك" : "action".equals(phase) ? "توثيقك يحتاج إجراء" : "توثيقك قيد المراجعة", ""};
            case "gates":
                return "ready".equals(phase) ? new String[] {"جاهز للإطلاق", ""} : new String[] {"بنود جاهزية الإطلاق", count + " من " + (cap > 0 ? cap : 7)};
            case "waitlist":
                return new String[] {"بقائمة انتظار الإطلاق القادم", "" + count};
            default:
                if ("host".equals(role)) return new String[] {"لا طلبات بانتظار التسليم", ""};
                if ("admin".equals(role)) return new String[] {"لا شيء بانتظار قرارك", ""};
                return new String[] {"لا طلبات بانتظارك", ""};
        }
    }

    /** How far the showroom's curtain is drawn: 0 closed, 1 wide open. */
    static double openness(String state, int left, int cap) {
        if ("soon".equals(state)) return 0.14;
        if ("soldout".equals(state)) return 0;
        return left < 0 || cap <= 0 ? 1 : 0.3 + 0.7 * Math.min(Math.max(left, 0), cap) / cap;
    }

    double nowOpenness() {
        switch (kind) {
            case "mine": return openness("soldout".equals(phase) ? "soldout" : "live", left, cap);
            case "gates": return (double) count / Math.max(1, cap > 0 ? cap : 7);
            case "order": return "delivered".equals(phase) ? 1 : 0.4;
            default: return count == 0 ? 1 : 0.5;
        }
    }

    /**
     * The launch's line. A widget may be drawn late, so an opening is said as a time, never as a countdown that could
     * be wrong; a hour that has passed reads «حان موعد الإطلاق».
     */
    static String stage(Launch l, long now) {
        if ("soldout".equals(l.state)) return "نفدت الكمية";
        if (!"soon".equals(l.state)) return "متاح الآن";
        if (l.opensAt == 0) return "قريباً";
        if (l.opensAt * 1000 <= now) return "حان موعد الإطلاق";
        boolean soon = l.opensAt * 1000 - now < 20 * 60 * 60_000L;
        return "يفتح " + new SimpleDateFormat(soon ? "h:mm a" : "d MMM، h:mm a", arabic()).format(new Date(l.opensAt * 1000));
    }

    static String remaining(Launch l) {
        return "live".equals(l.state) && l.left >= 0 && l.cap > 0 ? "المتبقي " + l.left + " من " + l.cap : "";
    }

    static String waiting(long since, long now) {
        long minutes = Math.max(0, (now / 1000 - since) / 60);
        String span = minutes >= 48 * 60 ? minutes / (24 * 60) + " يوم" : minutes >= 60 ? minutes / 60 + " س" : minutes + " د";
        return "الأقدم منذ " + span;
    }

    static String updated(long at) {
        return "آخر تحديث " + new SimpleDateFormat("h:mm a", arabic()).format(new Date(at));
    }

    /** Arabic words with Latin digits, like the page. */
    private static Locale arabic() {
        return Locale.forLanguageTag("ar-KW-u-nu-latn");
    }
}
