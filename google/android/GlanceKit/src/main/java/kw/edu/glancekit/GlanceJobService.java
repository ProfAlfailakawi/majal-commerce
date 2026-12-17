package kw.edu.glancekit;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.util.Log;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.concurrent.TimeUnit;

/** Reads the widgets' snapshot, or tells the server about withdrawn keys. It never opens the WebView. */
public final class GlanceJobService extends JobService {
    static final GlanceNudge NUDGE = new GlanceNudge();
    /** Reads in one run before the rest is left to a retry. */
    private static final int ROUNDS = 3;

    @Override
    public boolean onStartJob(JobParameters params) {
        boolean nudged = params.getJobId() == GlanceKit.JOB_REFRESH;
        // Marked before the thread starts, so a nudge from now on is seen by this run.
        if (nudged) NUDGE.begin();
        new Thread(() -> {
            boolean retry = false;
            boolean ended = false;
            try {
                GlanceSession session = GlanceKit.session(this);
                if (params.getJobId() == GlanceKit.JOB_REVOKE) {
                    retry = !session.flushWithdrawn();
                } else {
                    int rounds = 0;
                    boolean more;
                    do {
                        if (nudged) NUDGE.begin();
                        session.flushWithdrawn();
                        GlanceAnswer answer = session.refresh(token(), System.currentTimeMillis());
                        retry = answer != null && answer.kind == GlanceAnswer.Kind.FAILED;
                        GlanceKit.redraw(this);
                        more = nudged && !retry && NUDGE.finish();
                        ended = nudged && !retry && !more;
                    } while (more && ++rounds < ROUNDS);
                    if (more) retry = true;
                    GlanceKit.bookActive(this);
                }
            } catch (Exception error) {
                Log.w("GlanceKit", "job failed: " + error);
            }
            // Not after finish() ended the run: a newer run may already have begun.
            if (nudged && !ended) NUDGE.stopped();
            // The periodic job comes round by itself.
            jobFinished(params, retry && params.getJobId() != GlanceKit.JOB_PERIODIC);
        }).start();
        return true;
    }

    /** Null without google-services.json or Google Play services: the widgets then rely on their own schedule. */
    private static String token() {
        try {
            return Tasks.await(FirebaseMessaging.getInstance().getToken(), 10, TimeUnit.SECONDS);
        } catch (Exception unavailable) {
            return null;
        }
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (params.getJobId() == GlanceKit.JOB_REFRESH) NUDGE.stopped();
        return true;
    }
}
