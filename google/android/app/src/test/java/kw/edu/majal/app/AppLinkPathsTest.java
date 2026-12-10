package kw.edu.majal.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.util.Arrays;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;
import javax.xml.parsers.DocumentBuilderFactory;
import org.junit.Test;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

public class AppLinkPathsTest {
    private static final String ANDROID = "http://schemas.android.com/apk/res/android";

    private static File manifest() {
        for (String candidate : new String[] {"src/main/AndroidManifest.xml", "app/src/main/AndroidManifest.xml"}) {
            File f = new File(candidate);
            if (f.isFile()) return f;
        }
        throw new AssertionError("AndroidManifest.xml not found from " + new File(".").getAbsolutePath());
    }

    /** AppLinkPaths must list exactly the paths the manifest's autoVerify filter declares. */
    @Test
    public void pathsMatchTheManifestFilter() throws Exception {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(true);
        Document doc = factory.newDocumentBuilder().parse(manifest());
        Set<String> paths = new TreeSet<>();
        Set<String> prefixes = new TreeSet<>();
        Set<String> hosts = new TreeSet<>();
        int verified = 0;
        NodeList filters = doc.getElementsByTagName("intent-filter");
        for (int i = 0; i < filters.getLength(); i++) {
            Element filter = (Element) filters.item(i);
            if (!"true".equals(filter.getAttributeNS(ANDROID, "autoVerify"))) continue;
            verified++;
            NodeList data = filter.getElementsByTagName("data");
            for (int j = 0; j < data.getLength(); j++) {
                Element d = (Element) data.item(j);
                for (String unsupported : new String[] {"pathPattern", "pathAdvancedPattern", "pathSuffix"}) {
                    assertFalse("AppLinkPaths does not model android:" + unsupported, d.hasAttributeNS(ANDROID, unsupported));
                }
                if (d.hasAttributeNS(ANDROID, "path")) paths.add(d.getAttributeNS(ANDROID, "path"));
                if (d.hasAttributeNS(ANDROID, "pathPrefix")) prefixes.add(d.getAttributeNS(ANDROID, "pathPrefix"));
                if (d.hasAttributeNS(ANDROID, "host")) hosts.add(d.getAttributeNS(ANDROID, "host"));
            }
        }
        assertTrue("no autoVerify intent filter in the manifest", verified > 0);
        assertEquals(Collections.singleton(MainActivity.APP_LINK_HOST), hosts);
        assertEquals(paths, new TreeSet<>(Arrays.asList(AppLinkPaths.PATHS)));
        assertEquals(prefixes, new TreeSet<>(Arrays.asList(AppLinkPaths.PATH_PREFIXES)));
    }

    @Test
    public void declaredPathsOpenInTheApp() {
        for (String p : AppLinkPaths.PATHS) {
            assertTrue(p, AppLinkPaths.allows(p, -1));
            assertTrue(p, AppLinkPaths.allows(p, 443));
        }
        for (String prefix : AppLinkPaths.PATH_PREFIXES) {
            assertTrue(prefix, AppLinkPaths.allows(prefix + "item-1", -1));
        }
        assertEquals(Arrays.asList(AppLinkPaths.PATHS).contains("/"), AppLinkPaths.allows("", -1));
        assertEquals(Arrays.asList(AppLinkPaths.PATHS).contains("/"), AppLinkPaths.allows(null, -1));
    }

    @Test
    public void otherPathsGoToTheBrowser() {
        assertFalse(AppLinkPaths.allows("/__not-an-app-link__", -1));
        assertFalse(AppLinkPaths.allows("/__not-an-app-link__/", -1));
        for (String p : AppLinkPaths.PATHS) {
            assertFalse(p, AppLinkPaths.allows(p, 8443));
            if (!p.equals("/")) {
                assertFalse(p, AppLinkPaths.allows(p + "/../__not-an-app-link__", -1));
                assertFalse(p, AppLinkPaths.allows(p + "x", -1));
            }
        }
        for (String prefix : AppLinkPaths.PATH_PREFIXES) {
            assertFalse(prefix, AppLinkPaths.allows(prefix + "../__not-an-app-link__", -1));
            assertFalse(prefix, AppLinkPaths.allows(prefix + "./x", -1));
            assertFalse(prefix, AppLinkPaths.allows(prefix + "..\\__not-an-app-link__", -1));
            assertFalse(prefix, AppLinkPaths.allows(prefix + ".\n./__not-an-app-link__", -1));
            String bare = prefix.substring(0, prefix.length() - 1);
            assertEquals(bare, Arrays.asList(AppLinkPaths.PATHS).contains(bare), AppLinkPaths.allows(bare, -1));
        }
    }
}
