package kw.edu.glancekit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Test;

public class GlanceSessionTest {
    private static final long NOW = 1_800_000_000_000L;
    private static final GlanceLimits LIMITS = new GlanceLimits(45, 180);

    private static final class Memory implements GlanceStorage {
        String text;
        @Override public String read() { return text; }
        @Override public void write(String value) { text = value; }
    }

    private static final class Server implements GlanceHttp {
        final List<String> calls = new ArrayList<>();
        final List<String> bodies = new ArrayList<>();
        int status = 200;
        String body = "{\"reading\":{\"n\":1},\"hash\":\"h1\"}";
        Runnable during = () -> {};
        @Override public Response post(String url, Map<String, String> headers, String sent) {
            calls.add(url.substring(url.lastIndexOf('/') + 1));
            bodies.add(sent);
            Runnable now = during;
            during = () -> {};
            now.run();
            return new Response(status, body);
        }
    }

    private final Memory memory = new Memory();
    private final Server server = new Server();
    private final GlanceSession session = new GlanceSession(memory, server, "https://x.test", "/api/widget");

    private GlanceState.Kind kind(long now) {
        return session.state(LIMITS, reading -> true, now).kind;
    }

    private boolean enroll(String owner) {
        return session.enroll(session.ticket(), owner, Collections.singletonMap("phone", owner), Collections.emptyMap(), NOW);
    }

    @Test
    public void enrolsReadsAndAges() throws Exception {
        assertEquals(GlanceState.Kind.SIGNED_OUT, kind(NOW));
        assertTrue(enroll("a"));
        assertEquals(64, new JSONObject(server.bodies.get(0)).getString("key").length());
        assertEquals(GlanceState.Kind.EXPIRED, kind(NOW)); // never read yet
        session.refresh("token", NOW);
        assertEquals("token", new JSONObject(server.bodies.get(1)).getString("fcm"));
        assertEquals(GlanceState.Kind.FRESH, kind(NOW));
        assertEquals(GlanceState.Kind.OLD, kind(NOW + 45 * 60_000L));
        assertEquals(GlanceState.Kind.EXPIRED, kind(NOW + 180 * 60_000L));
        assertEquals(GlanceState.Kind.FRESH, session.state(LIMITS, reading -> false, NOW + 999 * 60_000L).kind);
        server.body = "{\"same\":true}";
        session.refresh(null, NOW + 60_000);
        assertEquals("h1", new JSONObject(server.bodies.get(2)).getString("known"));
        server.status = 503;
        session.refresh(null, NOW + 120_000);
        assertEquals(GlanceState.Kind.FRESH, kind(NOW + 120_000)); // an outage keeps the reading
        server.status = 204;
        session.refresh(null, NOW);
        assertEquals(GlanceState.Kind.EMPTY, kind(NOW));
    }

    @Test
    public void theSameProofIsNotSentAgainWithinAWeek() {
        assertTrue(enroll("a"));
        assertFalse(enroll("a"));
        assertEquals(1, server.calls.size());
    }

    @Test
    public void signingOutWipesFirstAndTellsTheServerUntilItAnswers() {
        enroll("a");
        session.refresh(null, NOW);
        server.status = 0;
        assertTrue(session.clear());
        assertEquals(GlanceState.Kind.SIGNED_OUT, kind(NOW));
        assertFalse(memory.text.contains("reading"));
        assertFalse(session.flushWithdrawn());
        server.status = 200;
        assertTrue(session.flushWithdrawn());
        assertNull(memory.text == null ? null : new JSONObject0(memory.text).withdrawn());
    }

    private static final class JSONObject0 {
        private final String text;
        JSONObject0(String text) { this.text = text; }
        Object withdrawn() {
            try { return new JSONObject(text).opt("withdrawn"); } catch (Exception error) { throw new AssertionError(error); }
        }
    }

    @Test
    public void aRefusedKeyWipesEverything() {
        enroll("a");
        session.refresh(null, NOW);
        server.status = 401;
        session.refresh(null, NOW);
        assertEquals(GlanceState.Kind.SIGNED_OUT, kind(NOW));
    }

    @Test
    public void anotherAccountWithdrawsTheFirstKey() {
        enroll("a");
        enroll("b");
        assertEquals("[enroll, revoke, enroll]", server.calls.toString());
    }

    @Test
    public void aSignOutDuringARequestWins() {
        server.during = session::clear;
        assertFalse(enroll("a"));
        assertEquals(GlanceState.Kind.SIGNED_OUT, kind(NOW));
        assertEquals("[enroll, revoke]", server.calls.toString());
        enroll("a");
        server.during = session::clear;
        assertNull(session.refresh(null, NOW));
        assertEquals(GlanceState.Kind.SIGNED_OUT, kind(NOW));
    }

    @Test
    public void aSignOutBetweenTheQuestionAndTheEnrolmentCancelsIt() {
        int ticket = session.ticket();
        session.clear(); // signed out while the app was still asking which order this is
        assertFalse(session.enroll(ticket, "a", Collections.singletonMap("phone", "a"), Collections.emptyMap(), NOW));
        assertTrue(server.calls.isEmpty());
        assertEquals(GlanceState.Kind.SIGNED_OUT, kind(NOW));
    }

    @Test
    public void aNudgeDuringARunIsNeverLost() {
        GlanceNudge nudge = new GlanceNudge();
        assertTrue(nudge.nudge()); // book
        nudge.begin();
        assertFalse(nudge.nudge()); // the run will see it
        assertTrue(nudge.finish());
        nudge.begin();
        assertFalse(nudge.finish());
        assertTrue(nudge.nudge()); // ended: book again
    }

    @Test
    public void pollingSlowsWhileNothingChanges() {
        enroll("a");
        session.refresh(null, NOW);
        server.body = "{\"same\":true}";
        session.refresh(null, NOW + 3 * 3600_000L);
        assertEquals(3 * 3600_000L, session.unchangedFor(NOW + 3 * 3600_000L));
        assertEquals(30 * 60_000L, GlanceNudge.activeDelayMs(0));
        assertEquals(3600_000L, GlanceNudge.activeDelayMs(3 * 3600_000L));
        assertEquals(2 * 3600_000L, GlanceNudge.activeDelayMs(24 * 3600_000L));
        server.body = "{\"reading\":{\"n\":2},\"hash\":\"h2\"}";
        session.refresh(null, NOW + 4 * 3600_000L);
        assertEquals(0, session.unchangedFor(NOW + 4 * 3600_000L));
    }

    @Test
    public void onlyTheAppsOwnOriginMayCall() {
        assertTrue(GlancePlugin.sameOrigin("https://x.test/a", "https://x.test"));
        assertFalse(GlancePlugin.sameOrigin("http://x.test", "https://x.test"));
        assertFalse(GlancePlugin.sameOrigin("https://x.test.evil.com", "https://x.test"));
        assertFalse(GlancePlugin.sameOrigin("https://x.test@evil.com", "https://x.test"));
        assertFalse(GlancePlugin.sameOrigin("https://pay.example", "https://x.test"));
        assertFalse(GlancePlugin.sameOrigin("", "https://x.test"));
    }
}
