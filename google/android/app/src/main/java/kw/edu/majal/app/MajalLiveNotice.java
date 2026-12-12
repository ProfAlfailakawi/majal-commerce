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

/**
 * The ongoing notification for a launch the person follows, or a host's queue. Android has no Live Activity and this app
 * has no Firebase Cloud Messaging, so the reading is fetched when the app is opened or left and then about every 15 minutes
 * by JobScheduler (free; the system may delay it in Doze). The countdown and the waiting time run on the notification's own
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
        prefs(context).edit().putString("hidden", key).remove("shown").remove("phase").apply();
        clear(context);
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
            boolean alert = MajalLiveLogic.alerts(card.key.equals(p.getString("shown", "")) ? p.getString("phase", "") : "", card.phase);
            show(context, card, alert);
            p.edit().putString("shown", card.key).putString("phase", card.phase).apply();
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
            json.optLong("opensAtMs", 0), json.optLong("sinceMs", 0));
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

    private static void show(Context context, MajalLiveLogic.Card card, boolean alert) {
        if (Build.VERSION.SDK_INT >= 33
            && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        manager.createNotificationChannel(new NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
            .setName("متابعة الإطلاق").build());
        manager.createNotificationChannel(new NotificationChannelCompat.Builder(ALERTS, NotificationManagerCompat.IMPORTANCE_DEFAULT)
            .setName("فتح البيع").build());

        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("https://" + MainActivity.APP_LINK_HOST + MajalLiveLogic.openPath(card)), context, MainActivity.class);
        Intent hide = new Intent(context, MajalLiveHideReceiver.class).putExtra(MajalLiveHideReceiver.KEY, card.key);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        String line = MajalLiveLogic.line(card);
        Notification publicVersion = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setContentTitle(LivePrivacy.publicTitle("unknown", false))
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, alert ? ALERTS : CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher_foreground)
            .setContentTitle(MajalLiveLogic.headline(card))
            .setContentText(line.isEmpty() ? MajalLiveLogic.eyebrow(card) : line)
            .setSubText(MajalLiveLogic.eyebrow(card))
            .setContentIntent(PendingIntent.getActivity(context, 0, open, flags))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setOnlyAlertOnce(!alert)
            .setOngoing(true)
            .setTimeoutAfter(MajalLiveLogic.timeoutMs(card, System.currentTimeMillis()))
            .addAction(0, "إخفاء", PendingIntent.getBroadcast(context, 1, hide, flags));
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
        } catch (SecurityException refused) {
            Log.w(TAG, "notification refused: " + refused);
        }
    }
}
