package kw.edu.livekit;

import static org.junit.Assert.*;

import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class LiveCoreTest {
    @Test public void picksOneHighestActiveEventAndCountsOthers() {
        LivePriority.Selection result = LivePriority.choose(Arrays.asList(
                new LivePriority.Event("late", 9, 90),
                new LivePriority.Event("urgent", 8, 110),
                new LivePriority.Event("b", 2, 110),
                new LivePriority.Event("a", 2, 110)), 100);
        assertEquals("urgent", result.focus.key);
        assertEquals(2, result.otherCount);
    }

    @Test public void hiddenOrExpiredEventsStayHidden() {
        assertFalse(LiveCalmPolicy.shouldShow("event", "event", 200, 100));
        assertFalse(LiveCalmPolicy.shouldShow("event", "", 100, 100));
        assertTrue(LiveCalmPolicy.shouldShow("new", "event", 200, 100));
    }

    @Test public void asksAfterThreeHidesOnlyOnce() {
        assertFalse(LiveCalmPolicy.shouldOfferDisable(2, false));
        assertTrue(LiveCalmPolicy.shouldOfferDisable(3, false));
        assertFalse(LiveCalmPolicy.shouldOfferDisable(4, true));
    }

    @Test public void quietHoursCanCrossMidnight() {
        assertTrue(LiveCalmPolicy.inQuietHours(23 * 60, 22 * 60, 7 * 60));
        assertTrue(LiveCalmPolicy.inQuietHours(6 * 60, 22 * 60, 7 * 60));
        assertFalse(LiveCalmPolicy.inQuietHours(12 * 60, 22 * 60, 7 * 60));
    }

    @Test public void lockScreenTextComesFromFixedVocabulary() {
        assertEquals("تحديث التطبيق", LivePrivacy.publicTitle("secret_free_text", false));
        assertEquals("Order update", LivePrivacy.publicTitle("order", true));
    }

    @Test public void rejectsStaleAndMalformedFcmData() {
        Map<String, String> data = new HashMap<>();
        data.put("liveVersion", "1"); data.put("liveAction", "start");
        data.put("liveKind", "order"); data.put("liveKey", "opaque_1");
        data.put("liveExpiresAt", "200");
        assertNotNull(LiveFcm.parse(data, 100));
        assertNull(LiveFcm.parse(data, 200));
        data.put("liveKey", "person@example.com");
        assertNull(LiveFcm.parse(data, 100));
    }
}
