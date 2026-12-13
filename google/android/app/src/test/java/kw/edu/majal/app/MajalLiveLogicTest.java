package kw.edu.majal.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;
import org.junit.Before;
import org.junit.After;
import java.util.Locale;

public class MajalLiveLogicTest {

    private Locale originalLocale;

    @Before public void useArabicLocale() { originalLocale = Locale.getDefault(); Locale.setDefault(new Locale("ar")); }
    @After public void restoreLocale() { Locale.setDefault(originalLocale); }

    @Test public void expiryPreventsStaleQueueAndZeroCountdown() {
        long now = 1_000_000L;
        assertEquals(30 * 60 * 1000L, MajalLiveLogic.timeoutMs(queue("queue", 2, 0, now - 5000), now));
        assertEquals(10_000L, MajalLiveLogic.timeoutMs(launch("soon", 0, 40, now + 10_000), now));
        assertEquals(1L, MajalLiveLogic.timeoutMs(launch("soon", 0, 40, now - 1), now));
    }

    private static MajalLiveLogic.Card launch(String phase, int sold, int cap, long opensAt) {
        return new MajalLiveLogic.Card("launch:L1", "launch", phase, "مجبوس الدياي", sold, cap, 0, 0, opensAt, 0);
    }

    private static MajalLiveLogic.Card queue(String phase, int count, int alerts, long since) {
        return new MajalLiveLogic.Card("fulfil", "fulfil", phase, "", 0, 0, count, alerts, 0, since);
    }

    @Test
    public void aLaunchShowsItsNameAndTheStockLeft() {
        MajalLiveLogic.Card c = launch("live", 31, 40, 0);
        assertEquals("مجبوس الدياي", MajalLiveLogic.headline(c));
        assertEquals("المتبقي 9 من 40", MajalLiveLogic.line(c));
        assertEquals("إطلاق ستتابعه متاح الآن", MajalLiveLogic.eyebrow(c));
        assertEquals(78, MajalLiveLogic.progress(c));
    }

    @Test
    public void anUncappedOrCountingDownLaunchHasNoBar() {
        assertEquals(-1, MajalLiveLogic.progress(launch("live", 0, 0, 0)));
        assertEquals("", MajalLiveLogic.line(launch("live", 0, 0, 0)));
        assertEquals(-1, MajalLiveLogic.progress(launch("soon", 0, 40, 5000)));
        assertEquals("إطلاق ستتابعه يفتح قريبًا", MajalLiveLogic.eyebrow(launch("soon", 0, 40, 5000)));
        assertEquals(100, MajalLiveLogic.progress(launch("live", 99, 40, 0)));
    }

    @Test
    public void theQueueSaysHowManyWaitInArabicNumberForms() {
        assertEquals("طلب واحد بانتظار التسليم", MajalLiveLogic.headline(queue("queue", 1, 0, 0)));
        assertEquals("طلبان بانتظار التسليم", MajalLiveLogic.headline(queue("queue", 2, 0, 0)));
        assertEquals("7 طلبات بانتظار التسليم", MajalLiveLogic.headline(queue("queue", 7, 0, 0)));
        assertEquals("14 طلبًا بانتظار التسليم", MajalLiveLogic.headline(queue("queue", 14, 0, 0)));
        assertEquals("كل الطلبات سُلّمت", MajalLiveLogic.headline(queue("clear", 0, 0, 0)));
        assertEquals("تنبيه طاقة واحد", MajalLiveLogic.line(queue("queue", 3, 1, 0)));
        assertEquals("3 تنبيهات طاقة", MajalLiveLogic.line(queue("queue", 3, 3, 0)));
        assertEquals("", MajalLiveLogic.line(queue("queue", 3, 0, 0)));
    }

    @Test
    public void theClockCountsDownToTheOpeningAndUpFromTheOldestWaitingOrder() {
        long now = 1_000_000;
        assertEquals(now + 600_000, MajalLiveLogic.clockMs(launch("soon", 0, 40, now + 600_000), now));
        assertTrue(MajalLiveLogic.countsDown(launch("soon", 0, 40, now + 600_000)));
        assertEquals("a passed opening has no clock", 0, MajalLiveLogic.clockMs(launch("soon", 0, 40, now - 1), now));
        assertEquals(now - 90_000, MajalLiveLogic.clockMs(queue("queue", 2, 0, now - 90_000), now));
        assertFalse(MajalLiveLogic.countsDown(queue("queue", 2, 0, now - 90_000)));
        assertEquals(0, MajalLiveLogic.clockMs(queue("queue", 2, 0, 0), now));
        assertEquals(0, MajalLiveLogic.clockMs(launch("live", 3, 40, 0), now));
    }

    @Test
    public void soundOnlyWhenTheCountdownBecomesTheOpenSale() {
        assertTrue(MajalLiveLogic.alerts("soon", "live"));
        assertFalse(MajalLiveLogic.alerts("live", "live"));
        assertFalse(MajalLiveLogic.alerts("", "live"));
        assertFalse(MajalLiveLogic.alerts("soon", "soon"));
        assertFalse(MajalLiveLogic.alerts("queue", "queue"));
    }

    @Test
    public void hidingCoversOneCardOnly() {
        assertTrue(MajalLiveLogic.hidden("launch:L1", "launch:L1"));
        assertFalse(MajalLiveLogic.hidden("launch:L2", "launch:L1"));
        String fingerprint = MajalLiveLogic.fingerprint("launch:L1");
        assertTrue(MajalLiveLogic.hidden("launch:L1", fingerprint));
        assertTrue(MajalLiveLogic.hidden(fingerprint, fingerprint));
        assertFalse(MajalLiveLogic.hidden("fulfil", ""));
        assertFalse(MajalLiveLogic.hidden("", ""));
        assertFalse(MajalLiveLogic.hidden(null, "x"));
    }

    @Test public void aPushCardUsesFixedWordsWhenThePayloadHasNoLaunchName() {
        MajalLiveLogic.Card card = new MajalLiveLogic.Card("a".repeat(64), "launch", "live", "", 3, 10, 0, 0, 0, 0);
        assertEquals("إطلاق ستتابعه", MajalLiveLogic.headline(card));
    }

    @Test public void everyServerRoleHasFixedArabicAndEnglishWordsWithoutPayloadText() {
        Locale original = Locale.getDefault();
        try {
            Locale.setDefault(new Locale("ar"));
            assertEquals("تم تسليم الطلب", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "order", "delivered", "private", 0, 0, 0, 0, 0, 0)));
            assertEquals("بانتظار قرارك", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "decide", "queue", "", 0, 0, 2, 0, 0, 0)));
            assertEquals("جاهز للإطلاق", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "gates", "ready", "", 0, 7, 7, 0, 0, 0)));
            assertEquals("طلبك قيد المراجعة", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "review", "pending", "", 0, 0, 0, 0, 0, 0)));
            assertEquals("يلزم إجراء للتحقق", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "verify", "action", "", 0, 0, 0, 0, 0, 0)));
            assertEquals("قائمة انتظار الافتتاح", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "waitlist", "waiting", "", 0, 0, 0, 0, 0, 0)));
            assertEquals("طلبان بانتظار القرار", MajalLiveLogic.line(new MajalLiveLogic.Card("x", "decide", "queue", "", 0, 0, 2, 0, 0, 0)));
            Locale.setDefault(Locale.ENGLISH);
            assertEquals("Order handed over", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "order", "delivered", "private", 0, 0, 0, 0, 0, 0)));
            assertEquals("Verification in progress", MajalLiveLogic.headline(new MajalLiveLogic.Card("x", "verify", "pending", "", 0, 0, 0, 0, 0, 0)));
        } finally { Locale.setDefault(original); }
    }
}
