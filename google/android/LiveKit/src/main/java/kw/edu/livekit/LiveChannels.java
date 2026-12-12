package kw.edu.livekit;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;

/** Quiet ongoing updates and a separate channel for one decisive moment. */
public final class LiveChannels {
    private LiveChannels() {}

    public static void ensure(Context context, String ongoingId, String alertId,
            String ongoingName, String alertName) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel ongoing = new NotificationChannel(ongoingId, ongoingName,
                NotificationManager.IMPORTANCE_LOW);
        ongoing.setSound(null, null);
        ongoing.enableVibration(false);
        manager.createNotificationChannel(ongoing);
        manager.createNotificationChannel(new NotificationChannel(alertId, alertName,
                NotificationManager.IMPORTANCE_DEFAULT));
    }
}
