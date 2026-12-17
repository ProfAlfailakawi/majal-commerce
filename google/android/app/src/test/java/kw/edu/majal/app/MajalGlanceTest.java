package kw.edu.majal.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

public class MajalGlanceTest {
    private static MajalGlance of(String json) throws Exception {
        return MajalGlance.parse(new JSONObject(json));
    }

    @Test public void wordsFollowTheRole() throws Exception {
        assertArrayEquals(new String[] {"بانتظار التسليم", "3"}, of("{\"role\":\"host\",\"kind\":\"fulfil\",\"count\":3}").now());
        assertArrayEquals(new String[] {"لا شيء بانتظار قرارك", ""}, of("{\"role\":\"admin\",\"kind\":\"none\"}").now());
        assertArrayEquals(new String[] {"المتبقي من إطلاقك، من 40", "8"}, of("{\"role\":\"creator\",\"kind\":\"mine\",\"left\":8,\"cap\":40}").now());
        assertNull(MajalGlance.parse(null));
        assertNull(of("{}"));
    }

    @Test public void aLaunchNeverCountsPastItsHour() throws Exception {
        MajalGlance g = of("{\"role\":\"buyer\",\"launches\":[{\"id\":\"a\",\"name\":\"x\",\"state\":\"soon\",\"opensAt\":1000}]}");
        assertEquals("حان موعد الإطلاق", MajalGlance.stage(g.launches.get(0), 2_000_000));
        assertTrue(MajalGlance.stage(g.launches.get(0), 0).startsWith("يفتح "));
        assertArrayEquals(new long[] {1_000_000}, MajalGlance.moments(g, 0));
        assertEquals("", MajalGlance.remaining(g.launches.get(0)));
    }

    @Test public void anOpenSaleIsLookedAtAgainInMinutes() throws Exception {
        MajalGlance g = of("{\"role\":\"buyer\",\"launches\":[{\"state\":\"live\",\"left\":4,\"cap\":10}]}");
        assertTrue(g.selling());
        assertArrayEquals(new long[] {5 + MajalGlance.LIVE_OLD_MS}, MajalGlance.moments(g, 5));
        assertEquals("المتبقي 4 من 10", MajalGlance.remaining(g.launches.get(0)));
    }
}
