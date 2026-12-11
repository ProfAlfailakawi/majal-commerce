package kw.edu.majal.app;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** The periodic re-read of the reading while its notification is up. */
public class MajalLiveJobService extends JobService {

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            MajalLiveNotice.refresh(getApplicationContext());
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
