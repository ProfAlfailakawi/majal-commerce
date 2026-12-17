package kw.edu.majal.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import kw.edu.glancekit.GlanceApp;
import kw.edu.glancekit.GlanceLimits;
import kw.edu.glancekit.GlanceState;
import kw.edu.glancekit.GlanceWidgetProvider;
import org.json.JSONObject;

/** Majal's half of GlanceKit: where the reading comes from and what the two widgets look like. A tap only opens the app. */
public final class MajalGlanceApp implements GlanceApp {
    private static final int[] LINE = {R.id.gw_line0, R.id.gw_line1, R.id.gw_line2};
    private static final int[] ROW = {R.id.gw_row0, R.id.gw_row1, R.id.gw_row2};
    private static final int[] ROW_STAGE = {R.id.gw_row_stage0, R.id.gw_row_stage1, R.id.gw_row_stage2};
    private static final int[] WINDOW = {R.drawable.gw_window_0, R.drawable.gw_window_1, R.drawable.gw_window_2, R.drawable.gw_window_3, R.drawable.gw_window_4};
    private static final double[] OPEN = {0, 0.14, 0.4, 0.7, 1};
    private static final int WIDE_DP = 220;
    private static final int TALL_DP = 180;

    @Override public String baseUrl() { return "https://" + MainActivity.APP_LINK_HOST; }
    @Override public String apiPath() { return "/api/v1/widget"; }
    // As on iOS: hours in general; an open sale ages in minutes (see render).
    @Override public GlanceLimits limits() { return new GlanceLimits(6 * 60, 24 * 60); }
    @Override public boolean isActive(JSONObject reading) { return true; }
    @Override public long[] moments(JSONObject reading, long now) { return MajalGlance.moments(MajalGlance.parse(reading), now); }

    @Override
    @SuppressWarnings("unchecked")
    public Class<? extends GlanceWidgetProvider>[] providers() {
        return new Class[] {MajalNowWidget.class, MajalLaunchWidget.class};
    }

    @Override
    public RemoteViews render(Context context, Class<? extends GlanceWidgetProvider> provider, int widthDp, int heightDp, GlanceState state) {
        long now = System.currentTimeMillis();
        MajalGlance g = MajalGlance.parse(state.reading);
        boolean old = state.kind == GlanceState.Kind.OLD;
        if (g != null && g.selling()) {
            long passed = now - state.checkedAt;
            if (passed >= MajalGlance.LIVE_EXPIRED_MS) return calm(context, "القراءة قديمة. افتح مجال");
            old |= passed >= MajalGlance.LIVE_OLD_MS;
        }
        if (state.locked) return calm(context, "افتح مجال");
        if (g == null) {
            return calm(context, state.kind == GlanceState.Kind.EXPIRED ? "القراءة قديمة. افتح مجال" : "افتح مجال لتظهر هنا");
        }
        boolean wide = widthDp >= WIDE_DP;
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_majal);
        views.setTextViewText(R.id.gw_time, old ? MajalGlance.updated(state.checkedAt) : "");
        if (old && !wide) views.setViewVisibility(R.id.gw_title, View.GONE);
        for (int line : LINE) views.setViewVisibility(line, View.GONE);
        String spoken = provider == MajalLaunchWidget.class ? launch(views, g, wide, heightDp >= TALL_DP, old, now)
            : nowFace(views, g, wide, old, now);
        views.setContentDescription(android.R.id.background, old ? spoken + ". " + MajalGlance.updated(state.checkedAt) : spoken);
        views.setOnClickPendingIntent(android.R.id.background, open(context));
        return views;
    }

    private static String nowFace(RemoteViews views, MajalGlance g, boolean wide, boolean old, long now) {
        String[] words = g.now();
        boolean number = !words[1].isEmpty();
        views.setTextViewText(R.id.gw_title, "مجال");
        text(views, R.id.gw_number, R.id.gw_number_dim, words[1], old);
        text(views, R.id.gw_line, R.id.gw_line_dim, words[0], old);
        show(views, R.id.gw_support, g.since > 0 && g.count > 0 && (!"order".equals(g.kind) || "received".equals(g.phase)) ? MajalGlance.waiting(g.since, now) : "");
        show(views, R.id.gw_note, "");
        window(views, g.nowOpenness(), wide, !wide && !number);
        return (number ? words[1] + " " : "") + words[0];
    }

    private static String launch(RemoteViews views, MajalGlance g, boolean wide, boolean tall, boolean old, long now) {
        views.setTextViewText(R.id.gw_title, wide ? "إطلاقات مجال" : "مجال");
        text(views, R.id.gw_number, R.id.gw_number_dim, "", old);
        if (g.launches.isEmpty()) {
            text(views, R.id.gw_line, R.id.gw_line_dim, "لا إطلاقات الآن", old);
            show(views, R.id.gw_support, "");
            show(views, R.id.gw_note, "");
            window(views, 0, wide, !wide);
            return "لا إطلاقات الآن";
        }
        MajalGlance.Launch first = g.launches.get(0);
        String stage = MajalGlance.stage(first, now);
        text(views, R.id.gw_line, R.id.gw_line_dim, first.name, old);
        show(views, R.id.gw_support, stage);
        // An old count is not repeated as if it were current.
        show(views, R.id.gw_note, old ? "" : MajalGlance.remaining(first));
        window(views, MajalGlance.openness(first.state, old ? -1 : first.left, first.cap), wide, !wide);
        for (int i = 0; tall && i < LINE.length && i + 1 < g.launches.size(); i++) {
            MajalGlance.Launch other = g.launches.get(i + 1);
            views.setViewVisibility(LINE[i], View.VISIBLE);
            views.setTextViewText(ROW[i], other.name);
            views.setTextViewText(ROW_STAGE[i], MajalGlance.stage(other, now));
        }
        return first.name + "، " + stage;
    }

    /** The window stands beside the words when there is room, above them on a small widget with no figure. */
    private static void window(RemoteViews views, double openness, boolean wide, boolean above) {
        int nearest = 0;
        for (int i = 1; i < OPEN.length; i++) if (Math.abs(OPEN[i] - openness) < Math.abs(OPEN[nearest] - openness)) nearest = i;
        views.setImageViewResource(R.id.gw_side, WINDOW[nearest]);
        views.setImageViewResource(R.id.gw_top, WINDOW[nearest]);
        views.setViewVisibility(R.id.gw_side, wide ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.gw_top, above ? View.VISIBLE : View.INVISIBLE);
    }

    private static void show(RemoteViews views, int id, String words) {
        views.setTextViewText(id, words);
        views.setViewVisibility(id, words.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** An old reading is drawn by the dimmed twin, so the colours still follow light and dark. */
    private static void text(RemoteViews views, int id, int dim, String words, boolean old) {
        show(views, id, old ? "" : words);
        show(views, dim, old ? words : "");
    }

    /** Signed out, nothing yet, too old, or on a lock screen: words only. */
    private static RemoteViews calm(Context context, String words) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_majal_calm);
        views.setTextViewText(R.id.gw_words, words);
        views.setOnClickPendingIntent(android.R.id.background, open(context));
        return views;
    }

    private static PendingIntent open(Context context) {
        Intent intent = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN);
        return PendingIntent.getActivity(context, 40, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
