package kw.edu.majal.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** Android App Links: the host verified by https://majal.web.app/.well-known/assetlinks.json */
    static final String APP_LINK_HOST = "majal.web.app";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState == null) openAppLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openAppLink(intent);
    }

    /**
     * Mirrors the exclusions in apple-app-site-association for Android versions before 15,
     * which ignore the manifest's uri-relative-filter-group: such links go back to the browser.
     */
    static boolean staysInBrowser(Uri uri) {
        return false;
    }

    /** Loads a verified link (https://majal.web.app/...) inside the app, like a universal link on iOS. */
    private void openAppLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri uri = intent.getData();
        if (uri == null || !"https".equals(uri.getScheme()) || !APP_LINK_HOST.equalsIgnoreCase(uri.getHost())) return;
        // MainActivity is exported, so another app can send an explicit ACTION_VIEW for any URL on this
        // host (explicit intents skip the intent filter). Only the paths the manifest's App Links filter
        // claims open in the signed-in WebView; anything else goes to the browser.
        if (!AppLinkPaths.allows(uri.getPath(), uri.getPort()) || staysInBrowser(uri)) {
            openInBrowser(uri);
            return;
        }
        WebView webView = getBridge() == null ? null : getBridge().getWebView();
        if (webView != null) webView.post(() -> webView.loadUrl(uri.toString()));
    }

    private void openInBrowser(Uri uri) {
        Intent browser = new Intent(Intent.ACTION_VIEW, uri);
        browser.addCategory(Intent.CATEGORY_BROWSABLE);
        browser.setSelector(Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_BROWSER));
        try {
            startActivity(browser);
        } catch (ActivityNotFoundException ignored) {
            // No browser installed: the app stays on its current page.
        }
    }
}
