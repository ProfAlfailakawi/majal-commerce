package kw.edu.majal.app;

/**
 * The paths that the autoVerify App Links intent filter in AndroidManifest.xml declares for
 * MainActivity.APP_LINK_HOST. Keep these lists identical to that filter's android:path and
 * android:pathPrefix entries: AppLinkPathsTest reads the manifest and fails the build when they differ.
 *
 * MainActivity is exported, so any installed app can send it an explicit ACTION_VIEW for any URL on
 * the host; explicit intents skip the intent filter. MainActivity.openAppLink loads a link in the
 * signed-in WebView only when {@link #allows} is true, and sends everything else to the browser.
 */
final class AppLinkPaths {
    /** android:path entries of the App Links filter (exact match). */
    static final String[] PATHS = {
        "/",
        "/terms",
        "/privacy",
        "/refund",
        "/compliance",
    };

    /** android:pathPrefix entries of the App Links filter. */
    static final String[] PATH_PREFIXES = {};

    private AppLinkPaths() {}

    /**
     * True when a link with this decoded path (Uri.getPath()) and port (Uri.getPort()) is one the
     * manifest's App Links filter claims. Dot segments, backslashes and control characters are refused,
     * because the WebView would normalise them into a different path than the one checked here.
     */
    static boolean allows(String path, int port) {
        if (port != -1 && port != 443) return false;
        String p = path == null || path.isEmpty() ? "/" : path;
        for (int i = 0; i < p.length(); i++) {
            char c = p.charAt(i);
            if (c < 0x20 || c == 0x7f || c == '\\') return false;
        }
        for (String segment : p.split("/", -1)) {
            if (segment.equals(".") || segment.equals("..")) return false;
        }
        for (String exact : PATHS) {
            if (p.equals(exact)) return true;
        }
        for (String prefix : PATH_PREFIXES) {
            if (p.startsWith(prefix)) return true;
        }
        return false;
    }
}
