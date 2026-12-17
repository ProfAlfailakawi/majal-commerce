package kw.edu.glancekit;

import android.net.Uri;
import android.webkit.CookieManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * The page's door: {@code Capacitor.Plugins.Glance.enroll({owner, proof, headers})} and {@code .clear()}.
 * The key is made and sent natively and is never handed to the page. Every call is refused unless the page on screen
 * is the app's own site (an app may navigate to payment or sign-in pages inside the same WebView).
 */
@CapacitorPlugin(name = "Glance")
public class GlancePlugin extends Plugin {

    /** Https, the same host, the default port. */
    static boolean sameOrigin(String page, String base) {
        try {
            java.net.URI at = new java.net.URI(page);
            java.net.URI site = new java.net.URI(base);
            return "https".equalsIgnoreCase(at.getScheme()) && site.getHost().equalsIgnoreCase(at.getHost())
                && (at.getPort() == -1 || at.getPort() == 443);
        } catch (Exception error) {
            // java.net.URI rejects some addresses a WebView accepts: those are refused too.
            return false;
        }
    }

    private void onOwnSite(PluginCall call, Runnable work) {
        android.webkit.WebView webView = getBridge().getWebView();
        if (webView == null) {
            call.reject("ORIGIN");
            return;
        }
        webView.post(() -> {
            String url = webView.getUrl();
            // Only scheme and host matter; the rest of a page address may hold characters URI refuses.
            Uri at = url == null ? null : Uri.parse(url);
            String origin = at == null ? "" : at.getScheme() + "://" + at.getEncodedAuthority();
            String base;
            try {
                base = GlanceKit.app(getContext()).baseUrl();
            } catch (RuntimeException notConfigured) {
                call.reject("UNAVAILABLE"); // No kw.edu.glancekit.app in the manifest.
                return;
            }
            if (!sameOrigin(origin, base)) {
                call.reject("ORIGIN");
                return;
            }
            work.run();
        });
    }

    private static Map<String, String> strings(JSObject object) {
        Map<String, String> out = new HashMap<>();
        if (object == null) return out;
        for (Iterator<String> names = object.keys(); names.hasNext() && out.size() < 12; ) {
            String name = names.next();
            Object value = object.opt(name);
            if (value instanceof String && ((String) value).length() <= 4096) out.put(name, (String) value);
        }
        return out;
    }

    @PluginMethod
    public void enroll(PluginCall call) {
        onOwnSite(call, () -> {
            Map<String, String> headers = strings(call.getObject("headers"));
            String cookie = CookieManager.getInstance().getCookie(GlanceKit.app(getContext()).baseUrl());
            if (cookie != null) headers.put("Cookie", cookie);
            GlanceKit.enroll(getContext(), GlanceKit.ticket(getContext()), call.getString("owner", ""), strings(call.getObject("proof")), headers);
            call.resolve();
        });
    }

    @PluginMethod
    public void clear(PluginCall call) {
        onOwnSite(call, () -> {
            GlanceKit.signOut(getContext());
            call.resolve();
        });
    }
}
