package kw.edu.majal.app;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import java.util.Locale;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import kw.edu.glancekit.GlancePlugin;

public class MainActivity extends BridgeActivity {

    /** Android App Links: the host verified by https://majal.web.app/.well-known/assetlinks.json */
    static final String APP_LINK_HOST = "majal.web.app";

    private static final int NOTIFICATIONS_REQUEST = 71;
    private boolean resumed;
    private boolean askingNotifications;
    private boolean showingNotificationRationale;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MajalLiveFcmPlugin.class);
        registerPlugin(NavShortcutsPlugin.class);
        registerPlugin(GlancePlugin.class); // The page's sign-out wipes the widgets at once.
        super.onCreate(savedInstanceState);
        // The page appears over the ground of the opening frame (day and night), never over a flash of another colour.
        if (getBridge() != null) getBridge().getWebView().setBackgroundColor(getColor(R.color.splash_background));
        if (savedInstanceState == null) openAppLink(getIntent());
    }

    /** The followed launch's (or the queue's) ongoing notification is refreshed on the way in and on the way out. */
    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
        refreshLiveNotice();
        MajalGlanceLink.update(this);
    }

    @Override
    public void onPause() {
        resumed = false;
        refreshLiveNotice();
        MajalGlanceLink.update(this);
        super.onPause();
    }

    /** Reads the person's own card with the page's session; no page is changed and no payment screen is touched. */
    private void refreshLiveNotice() {
        android.content.Context app = getApplicationContext();
        new Thread(() -> {
            boolean shown = MajalLiveNotice.refresh(app);
            // Android 13+: asked only once there is a card to show, and only while on screen so the prompt can really appear.
            if (shown && Build.VERSION.SDK_INT >= 33) runOnUiThread(this::askForNotifications);
        }).start();
    }

    private void askForNotifications() {
        if (!resumed || askingNotifications
            || ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            || getPreferences(MODE_PRIVATE).getBoolean("askedNotifications", false) || showingNotificationRationale) return;
        showingNotificationRationale = true;
        boolean arabic = "ar".equals(Locale.getDefault().getLanguage());
        new androidx.appcompat.app.AlertDialog.Builder(this)
            .setTitle(arabic ? "بطاقة مجال الحية" : "Majal live card")
            .setMessage(arabic ? "تظهر لك البطاقة تحديثاً قائماً يخص حسابك. اسمح بالإشعارات لعرضها على شاشة القفل." : "The live card shows a current update for your account. Allow notifications to see it on your lock screen.")
            .setPositiveButton(arabic ? "متابعة" : "Continue", (dialog, which) -> {
                showingNotificationRationale = false;
                askingNotifications = true;
                ActivityCompat.requestPermissions(this, new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATIONS_REQUEST);
            })
            .setNegativeButton(arabic ? "ليس الآن" : "Not now", (dialog, which) -> {
                showingNotificationRationale = false;
                getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotifications", true).apply();
            })
            .setOnCancelListener(dialog -> {
                showingNotificationRationale = false;
                getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotifications", true).apply();
            })
            .show();
    }

    /** «Asked» is remembered only once the prompt was answered; an interrupted one returns no results. */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != NOTIFICATIONS_REQUEST || grantResults.length == 0) return;
        askingNotifications = false;
        getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotifications", true).apply();
        if (grantResults[0] == PackageManager.PERMISSION_GRANTED) refreshLiveNotice();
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
