package kw.edu.majal.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Long-press shortcuts on the launcher icon, like the Home Screen quick actions of the iPhone app.
 * They mirror the first destinations the signed-in page publishes in window.__nativeNav, are refreshed
 * when the app goes to the background, and are removed when the page publishes none (signed out).
 */
@CapacitorPlugin(name = "NavShortcuts")
public class NavShortcutsPlugin extends Plugin {

    private static final String ACTION_OPEN = "kw.edu.majal.app.OPEN_DESTINATION";
    private static final String EXTRA_ID = "destination";
    private static final int ATTEMPTS = 30;
    private final Handler handler = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        if (getActivity() != null) open(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        open(intent);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        WebView webView = getBridge().getWebView();
        if (webView == null || !onAppSite(webView)) return;
        webView.evaluateJavascript(
            "(function(){var n=window.__nativeNav;if(!n||!Array.isArray(n.items))return null;"
                + "return n.items.slice(0,4).map(function(i){return {id:String(i.id||''),label:String(i.label||'')}})})()",
            this::save);
    }

    private boolean onAppSite(WebView webView) {
        String current = webView.getUrl();
        String site = getBridge().getServerUrl();
        if (current == null || site == null) return false;
        String host = Uri.parse(site).getHost();
        return host != null && host.equalsIgnoreCase(Uri.parse(current).getHost());
    }

    private void save(String json) {
        if (json == null || "null".equals(json)) return;
        try {
            JSONArray items = new JSONArray(json);
            int limit = Math.min(4, ShortcutManagerCompat.getMaxShortcutCountPerActivity(getContext()));
            List<ShortcutInfoCompat> shortcuts = new ArrayList<>();
            for (int i = 0; i < items.length() && shortcuts.size() < limit; i++) {
                JSONObject item = items.getJSONObject(i);
                String id = item.optString("id");
                String label = item.optString("label").trim();
                if (id.isEmpty() || label.isEmpty()) continue;
                Intent intent = new Intent(getContext(), getActivity().getClass())
                    .setAction(ACTION_OPEN)
                    .putExtra(EXTRA_ID, id);
                shortcuts.add(new ShortcutInfoCompat.Builder(getContext(), "nav-" + id)
                    .setShortLabel(label)
                    .setIcon(IconCompat.createWithResource(getContext(), getContext().getApplicationInfo().icon))
                    .setIntent(intent)
                    .setRank(shortcuts.size())
                    .build());
            }
            if (shortcuts.isEmpty()) ShortcutManagerCompat.removeAllDynamicShortcuts(getContext());
            else ShortcutManagerCompat.setDynamicShortcuts(getContext(), shortcuts);
        } catch (Exception ignored) {
            // A launcher that refuses shortcuts must never break the app.
        }
    }

    private void open(Intent intent) {
        if (intent == null || !ACTION_OPEN.equals(intent.getAction())) return;
        String id = intent.getStringExtra(EXTRA_ID);
        intent.setAction(Intent.ACTION_MAIN);
        if (id != null) attempt(JSONObject.quote(id), 0);
    }

    // The page may still be loading or restoring the session. Only an id the page itself lists is opened,
    // so another app cannot drive the signed-in page through this exported activity.
    private void attempt(String quotedId, int count) {
        if (count >= ATTEMPTS) return;
        handler.postDelayed(() -> {
            WebView webView = getBridge() == null ? null : getBridge().getWebView();
            if (webView == null || !onAppSite(webView)) {
                attempt(quotedId, count + 1);
                return;
            }
            webView.evaluateJavascript(
                "(function(id){var n=window.__nativeNav,a=window.__nativeNavActions;"
                    + "if(!a||!n||!n.items||!n.items.some(function(i){return String(i.id)===id}))return false;"
                    + "var f=a.open||a.go||a.navigate;if(!f)return false;f(id);return true})(" + quotedId + ")",
                done -> { if (!"true".equals(done)) attempt(quotedId, count + 1); });
        }, 500);
    }
}
