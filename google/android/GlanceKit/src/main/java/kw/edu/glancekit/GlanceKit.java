package kw.edu.glancekit;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.util.Log;
import android.widget.RemoteViews;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The front door. Every method is safe to call from the main thread and never throws into the app. */
public final class GlanceKit {
    private static final String TAG = "GlanceKit";
    static final int JOB_REFRESH = 0x676c01;
    static final int JOB_PERIODIC = 0x676c02;
    static final int JOB_ACTIVE = 0x676c03;
    static final int JOB_REVOKE = 0x676c04;
    private static final long PERIOD_MS = 6L * 60 * 60 * 1000;
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    private static final Object DRAWING = new Object();

    private static GlanceApp app;
    private static GlanceSession session;

    private GlanceKit() {}

    public static synchronized GlanceApp app(Context context) {
        if (app != null) return app;
        try {
            ApplicationInfo info = context.getPackageManager().getApplicationInfo(context.getPackageName(), PackageManager.GET_META_DATA);
            app = (GlanceApp) Class.forName(info.metaData.getString("kw.edu.glancekit.app")).getDeclaredConstructor().newInstance();
        } catch (Exception error) {
            throw new IllegalStateException("kw.edu.glancekit.app is missing from the manifest", error);
        }
        return app;
    }

    public static synchronized GlanceSession session(Context context) {
        if (session == null) {
            GlanceApp mine = app(context);
            session = new GlanceSession(new GlanceVault(context.getApplicationContext()), GlanceHttp.PLATFORM, mine.baseUrl(), mine.apiPath());
        }
        return session;
    }

    private static int[] ids(Context context, Class<?> provider) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, provider));
    }

    public static boolean hasWidgets(Context context) {
        for (Class<?> provider : app(context).providers()) if (ids(context, provider).length > 0) return true;
        return false;
    }

    /** Draws every placed widget from what is saved, and books the next change of face. */
    public static void redraw(Context context) {
        // Reading the state and putting it on screen is one step: an older drawing never lands after a sign-out's.
        synchronized (DRAWING) {
            try {
                Context at = context.getApplicationContext();
                GlanceApp mine = app(at);
                GlanceState state = session(at).state(mine, System.currentTimeMillis());
                AppWidgetManager manager = AppWidgetManager.getInstance(at);
                for (Class<? extends GlanceWidgetProvider> provider : mine.providers()) {
                    for (int id : ids(at, provider)) {
                        Bundle options = manager.getAppWidgetOptions(id);
                        boolean locked = (options.getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY) & AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD) != 0;
                        // Launchers report the upright size as (min width, max height), the sideways one as (max width, min height).
                        boolean upright = at.getResources().getConfiguration().orientation != android.content.res.Configuration.ORIENTATION_LANDSCAPE;
                        RemoteViews views = mine.render(at, provider,
                            options.getInt(upright ? AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH),
                            options.getInt(upright ? AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT),
                            locked ? state.onLockScreen() : state);
                        manager.updateAppWidget(id, views);
                    }
                }
                book(at, mine, state);
            } catch (Exception error) {
                Log.w(TAG, "redraw failed: " + error);
            }
        }
    }

    /** An inexact, non-waking alarm at the next moment the face changes by the clock. No permission is needed. */
    private static void book(Context context, GlanceApp mine, GlanceState state) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        PendingIntent ring = PendingIntent.getBroadcast(context, 0, new Intent(context, GlanceAlarmReceiver.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarms.cancel(ring);
        if (!hasWidgets(context)) return;
        long now = System.currentTimeMillis();
        long next = Long.MAX_VALUE;
        for (long at : mine.moments(state.reading, now)) if (at > now) next = Math.min(next, at);
        if (state.reading != null && mine.isActive(state.reading)) {
            for (long at : new long[] {state.checkedAt + mine.limits().oldMs, state.checkedAt + mine.limits().expiredMs}) if (at > now) next = Math.min(next, at);
        }
        if (next != Long.MAX_VALUE) alarms.set(AlarmManager.RTC, next + 1000, ring);
    }

    private static JobInfo.Builder job(Context context, int id) {
        return new JobInfo.Builder(id, new ComponentName(context, GlanceJobService.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    /** Asks for a new reading soon. Calls that arrive close together become one. */
    public static void requestRefresh(Context context) {
        try {
            JobScheduler jobs = context.getSystemService(JobScheduler.class);
            if (jobs == null || !session(context).signedIn() || !hasWidgets(context)) return;
            // A run already on its way reads once more; otherwise book one (replacing one that has not started).
            if (GlanceJobService.NUDGE.nudge()) jobs.schedule(job(context, JOB_REFRESH).build());
            ensurePeriodic(context);
        } catch (Exception error) {
            Log.w(TAG, "refresh not booked: " + error);
        }
    }

    private static void ensurePeriodic(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs != null && jobs.getPendingJob(JOB_PERIODIC) == null) {
            jobs.schedule(job(context, JOB_PERIODIC).setPeriodic(PERIOD_MS).setPersisted(true).build());
        }
    }

    /** While something is running the widget looks again in half an hour, whether or not a push arrives. */
    static void bookActive(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        GlanceState state = session(context).state(app(context), System.currentTimeMillis());
        if (hasWidgets(context) && state.reading != null && app(context).isActive(state.reading)) {
            long delay = GlanceNudge.activeDelayMs(session(context).unchangedFor(System.currentTimeMillis()));
            jobs.schedule(job(context, JOB_ACTIVE).setMinimumLatency(delay).build());
        }
    }

    static void cancelJobs(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs == null) return;
        jobs.cancel(JOB_REFRESH);
        jobs.cancel(JOB_PERIODIC);
        jobs.cancel(JOB_ACTIVE);
    }

    /** {@link GlanceSession#ticket}: take it before asking whatever leads to {@link #enroll}. */
    public static int ticket(Context context) {
        try {
            return session(context).ticket();
        } catch (Exception error) {
            return -1; // No enrolment can use it.
        }
    }

    /**
     * Gives this phone's widgets their key, in the background. Nothing is sent while no widget is placed.
     * See {@link GlanceSession#enroll} for the arguments.
     */
    public static void enroll(Context context, int ticket, String owner, Map<String, String> proof, Map<String, String> headers) {
        Context at = context.getApplicationContext();
        WORK.execute(() -> {
            try {
                if (!hasWidgets(at)) return;
                boolean given = session(at).enroll(ticket, owner, proof, headers, System.currentTimeMillis());
                redraw(at);
                if (given) requestRefresh(at);
            } catch (Exception error) {
                Log.w(TAG, "enroll failed: " + error);
            }
        });
    }

    /** Signing out: the widgets are wiped and redrawn now; the server is told until it answers. */
    public static void signOut(Context context) {
        try {
            Context at = context.getApplicationContext();
            if (!session(at).clear()) return;
            redraw(at);
            cancelJobs(at);
            JobScheduler jobs = at.getSystemService(JobScheduler.class);
            if (jobs != null) jobs.schedule(job(at, JOB_REVOKE).setPersisted(true).build());
        } catch (Exception error) {
            Log.w(TAG, "sign-out failed: " + error);
        }
    }

    /** From the app's one FirebaseMessagingService, before its own parsing. True when the message was a widget's. */
    public static boolean onMessage(Context context, Map<String, String> data) {
        if (data == null || !"1".equals(data.get("glance"))) return false;
        requestRefresh(context);
        return true;
    }

    public static void onNewToken(Context context) {
        requestRefresh(context);
    }
}
