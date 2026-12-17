package kw.edu.majal.app;

import android.content.Context;
import android.util.Log;
import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Map;
import kw.edu.glancekit.GlanceKit;
import org.json.JSONObject;

/**
 * Gives the widgets their key while somebody is signed in, with the page's own session (read from the WebView's cookie
 * store, never stored here). A session that merely ran out changes nothing, as on iOS: the key stays and the server
 * decides what it may still read (an administrator's stops; a signed-out or removed one is refused and wiped).
 */
final class MajalGlanceLink {
    private MajalGlanceLink() {}

    static void update(Context context) {
        Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                if (!GlanceKit.hasWidgets(app)) return;
                enroll(app);
                GlanceKit.requestRefresh(app);
            } catch (Exception error) {
                Log.w("MajalGlance", "update failed: " + error);
            }
        }).start();
    }

    private static void enroll(Context app) throws Exception {
        // Taken before asking who is signed in: a sign-out in between cancels the enrolment.
        int ticket = GlanceKit.ticket(app);
        String origin = "https://" + MainActivity.APP_LINK_HOST;
        String cookie = CookieManager.getInstance().getCookie(origin);
        if (cookie == null || cookie.isEmpty()) return;
        JSONObject me;
        HttpURLConnection connection = (HttpURLConnection) new URL(origin + "/api/v1/auth/me").openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(12000);
            connection.setRequestProperty("Cookie", cookie);
            if (connection.getResponseCode() != 200) return;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) > 0 && bytes.size() < 64 * 1024; ) bytes.write(buffer, 0, n);
            }
            me = new JSONObject(bytes.toString("UTF-8"));
        } finally {
            connection.disconnect();
        }
        JSONObject user = me.optJSONObject("user");
        String csrf = me.optString("csrfToken");
        if (user == null || user.optString("id").isEmpty() || csrf.isEmpty()) return;
        Map<String, String> proof = new HashMap<>();
        proof.put("language", "ar");
        // A new sign-in enrols again, so the key is bound to the session that is signed in now. A digest, not the token.
        proof.put("signIn", digest(csrf).substring(0, 16));
        Map<String, String> headers = new HashMap<>();
        headers.put("Cookie", cookie);
        headers.put("X-CSRF-Token", csrf);
        GlanceKit.enroll(app, ticket, user.optString("id") + "|" + user.optString("role"), proof, headers);
    }

    private static String digest(String text) throws Exception {
        StringBuilder out = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(text.getBytes("UTF-8"))) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
        return out.toString();
    }
}
