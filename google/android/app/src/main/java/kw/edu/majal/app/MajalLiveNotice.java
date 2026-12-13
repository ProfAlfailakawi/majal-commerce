package kw.edu.majal.app;

import android.Manifest;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.graphics.Color;
import android.webkit.CookieManager;
import androidx.core.app.NotificationChannelCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;
import kw.edu.livekit.LivePrivacy;
import kw.edu.livekit.LiveFcm;

/**
 * The ongoing notification for the person's highest-priority current card. Android has no Live Activity; data-only FCM
 * starts and updates it while the app is closed, with JobScheduler as a slower fallback (the system may delay it in Doze).
 * The countdown and the waiting time run on the notification's own
 * clock between reads. It carries no amount, name, address or dish. The session is the page's own cookie, read from the
 * WebView's cookie store; nothing is stored here.
 */
final class MajalLiveNotice {

    private static final String TAG = "MajalLive";
    private static final String PREFS = "majal.live";
    private static final String CHANNEL = "majal_live";
    private static final String ALERTS = "majal_live_alerts";
    private static final int ID = 4301;
    private static final int JOB_ID = 4302;

    private MajalLiveNotice() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void hide(Context context, String key) {
        prefs(context).edit().putString("hidden", MajalLiveLogic.fingerprint(key)).remove("shown").remove("phase").apply();
        clear(context);
    }

    /** Apply a verified data-only event locally; the FCM receiver performs no network work. */
    static boolean applyFcm(Context context, java.util.Map<String, String> data) {
        SharedPreferences p = prefs(context);
        String targetUser = p.getString("targetUser", "");
        if (targetUser.isEmpty() || !targetUser.equals(p.getString("registeredUserId", ""))) return false;
        String deviceKey = p.getString("deviceKey", "");
        if (deviceKey.isEmpty() || !sha256(deviceKey).equals(data.get("liveDeviceKeyHash"))) return false;
        LiveFcm.Event event = LiveFcm.parse(data, System.currentTimeMillis());
        if (event == null || !event.key.matches("[a-f0-9]{64}") || !validKind(event.kind)) return false;
        long revision = number(data.get("liveRevision"), -1);
        if (revision < 1 || revision <= p.getLong("fcmRevision", 0)) return false;
        String current = p.getString("fcmCurrentKey", "");
        if ("update".equals(event.action) && !event.key.equals(current)) return false;
        if ("end".equals(event.action)) {
            if (!event.key.equals(current)) return false;
            clear(context);
            p.edit().remove("shown").remove("phase").remove("fcmCurrentKey").putLong("fcmRevision", revision).apply();
            return true;
        }
        if (!"start".equals(event.action) && !"update".equals(event.action)) return false;
        long opens = number(data.get("liveOpensAt"), 0), since = number(data.get("liveSinceAt"), 0);
        MajalLiveLogic.Card card = new MajalLiveLogic.Card(event.key, event.kind, safePhase(data.get("livePhase")), "",
            (int) number(data.get("liveSold"), 0), (int) number(data.get("liveCap"), 0), (int) number(data.get("liveCount"), 0),
            (int) number(data.get("liveAlerts"), 0), opens, since, (int) number(data.get("liveStep"), 0), (int) number(data.get("liveSteps"), 0));
        if (MajalLiveLogic.hidden(card.key, p.getString("hidden", ""))) return false;
        if (!show(context, card, false)) return false;
        p.edit().putString("shown", card.key).putString("phase", card.phase).putString("fcmCurrentKey", card.key).putLong("fcmRevision", revision).apply();
        schedule(context);
        return true;
    }

    private static String canonicalKey(String key) {
        return key != null && key.matches("[a-f0-9]{64}") ? key : MajalLiveLogic.fingerprint(key == null ? "" : key);
    }

    private static boolean validKind(String kind) { return "launch".equals(kind) || "fulfil".equals(kind) || "order".equals(kind) || "decide".equals(kind) || "gates".equals(kind) || "mine".equals(kind) || "review".equals(kind) || "verify".equals(kind) || "waitlist".equals(kind); }
    private static String safePhase(String phase) { return phase != null && phase.matches("[a-z_]{1,32}") ? phase : "clear"; }
    private static long number(String value, long fallback) { try { return value == null || value.isEmpty() ? fallback : Math.max(0, Math.min(1_000_000_000_000L, Long.parseLong(value))); } catch (Exception ignored) { return fallback; } }
    private static String sha256(String value) {
        try {
            byte[] bytes = java.security.MessageDigest.getInstance("SHA-256").digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder(64); for (byte b : bytes) out.append(String.format(java.util.Locale.ROOT, "%02x", b)); return out.toString();
        } catch (Exception impossible) { return ""; }
    }

    private static void clear(Context context) {
        NotificationManagerCompat.from(context).cancel(ID);
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs != null) jobs.cancel(JOB_ID);
    }

    private static void schedule(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null || jobs.getPendingJob(JOB_ID) != null) return;
        jobs.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, MajalLiveJobService.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(15 * 60 * 1000L)
            .build());
    }

    /** Blocking: call off the main thread. Returns whether a card is up now. */
    static synchronized boolean refresh(Context context) {
        SharedPreferences p = prefs(context);
        try {
            String cookie = CookieManager.getInstance().getCookie("https://" + MainActivity.APP_LINK_HOST);
            if (cookie == null || cookie.isEmpty()) return signedOut(context, p);
            JSONObject answer = get(cookie);
            if (answer == null) return !p.getString("shown", "").isEmpty();
            if (answer.optBoolean("signedOut")) return signedOut(context, p);
            JSONObject json = answer.optJSONObject("card");
            if (json == null) {
                // Nothing to follow now: take the card away, forget what was hidden (the event is over).
                clear(context);
                p.edit().remove("shown").remove("phase").remove("hidden").apply();
                return false;
            }
            MajalLiveLogic.Card card = card(json);
            if (MajalLiveLogic.hidden(card.key, p.getString("hidden", ""))) return false;
            // A real card is the only moment at which MainActivity may explain and request Android 13+ notification access.
            if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return true;
            boolean alert = MajalLiveLogic.alerts(canonicalKey(card.key).equals(canonicalKey(p.getString("shown", ""))) ? p.getString("phase", "") : "", card.phase);
            if (!show(context, card, alert)) return false;
            p.edit().putString("shown", canonicalKey(card.key)).putString("phase", card.phase).apply();
            schedule(context);
            return true;
        } catch (Exception error) {
            // Offline or a bad answer: keep what is shown; the next run reads again.
            Log.w(TAG, "refresh failed: " + error);
            return !p.getString("shown", "").isEmpty();
        }
    }

    /** Signed out: nothing of the last person stays on the screen. */
    private static boolean signedOut(Context context, SharedPreferences p) {
        clear(context);
        p.edit().clear().apply();
        return false;
    }

    private static MajalLiveLogic.Card card(JSONObject json) {
        return new MajalLiveLogic.Card(json.optString("key"), json.optString("kind"), json.optString("phase"), json.optString("title"),
            json.optInt("sold"), json.optInt("cap"), json.optInt("count"), json.optInt("alerts"),
            json.optLong("opensAtMs", 0), json.optLong("sinceMs", 0), json.optInt("step"), json.optInt("steps"));
    }

    /** GET with the page's own session. A 401 means signed out ({signedOut: true}); any other failure is null. */
    private static JSONObject get(String cookie) throws Exception {
        URL url = new URL("https://" + MainActivity.APP_LINK_HOST + "/api/v1/live-activity/state");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(15000);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            if (status == 401) return new JSONObject().put("signedOut", true);
            if (status != 200) return null;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) > 0; ) bytes.write(buffer, 0, n);
            }
            return new JSONObject(bytes.toString("UTF-8"));
        } finally {
            connection.disconnect();
        }
    }

    private static boolean show(Context context, MajalLiveLogic.Card card, boolean alert) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        boolean english = MajalLiveLogic.english();
        manager.createNotificationChannel(new NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
            .setName(english ? "Live card" : "متابعة البطاقة").build());
        manager.createNotificationChannel(new NotificationChannelCompat.Builder(ALERTS, NotificationManagerCompat.IMPORTANCE_DEFAULT)
            .setName(english ? "Launch opening" : "فتح البيع").build());

        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + MainActivity.APP_LINK_HOST + MajalLiveLogic.openPath(card)), context, MainActivity.class);
        Intent hide = new Intent(context, MajalLiveHideReceiver.class).putExtra(MajalLiveHideReceiver.KEY, card.key);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        String line = MajalLiveLogic.line(card);
        Notification publicVersion = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_majal_live)
            .setContentTitle(LivePrivacy.publicTitle("unknown", english))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, alert ? ALERTS : CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_majal_live)
            .setContentTitle(MajalLiveLogic.headline(card))
            .setContentText(line.isEmpty() ? MajalLiveLogic.eyebrow(card) : line)
            .setSubText(MajalLiveLogic.eyebrow(card))
            .setContentIntent(PendingIntent.getActivity(context, 0, open, flags))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setColor(Color.rgb(199, 165, 91))
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setOnlyAlertOnce(!alert)
            .setOngoing(true)
            .setTimeoutAfter(MajalLiveLogic.timeoutMs(card, System.currentTimeMillis()))
            .addAction(0, english ? "Hide" : "إخفاء", PendingIntent.getBroadcast(context, 1, hide, flags));
        long clock = MajalLiveLogic.clockMs(card, System.currentTimeMillis());
        if (clock > 0) {
            // The system's own clock runs it between reads: a countdown to the opening, or the oldest order's waiting time.
            builder.setShowWhen(true).setWhen(clock).setUsesChronometer(true).setChronometerCountDown(MajalLiveLogic.countsDown(card));
        } else {
            builder.setShowWhen(false);
        }
        int progress = MajalLiveLogic.progress(card);
        if (progress >= 0) builder.setProgress(100, progress, false);
        // Merchant queue updates remain ordinary ongoing notifications.
        try {
            manager.notify(ID, builder.build());
            return true;
        } catch (SecurityException refused) {
            Log.w(TAG, "notification refused: " + refused);
            return false;
        }
    }
}
