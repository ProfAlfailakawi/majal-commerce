package kw.edu.livekit;

import android.app.Notification;
import android.content.Context;
import android.os.Build;
import androidx.core.app.NotificationCompat;

/** Platform-owned surfaces. Call only for an active, user-initiated event. */
public final class LiveNotificationBuilder {
    private LiveNotificationBuilder() {}

    public static Notification build(Context context, String channelId, int icon,
            String kind, String title, String detail, long expiresAtMillis,
            boolean english, boolean requestPromotion) {
        Notification publicVersion = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(icon)
                .setContentTitle(LivePrivacy.publicTitle(kind, english))
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .build();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(icon)
                .setContentTitle(title)
                .setContentText(detail)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(publicVersion)
                .setTimeoutAfter(Math.max(1L, expiresAtMillis - System.currentTimeMillis()));
        if (requestPromotion && Build.VERSION.SDK_INT >= 36) {
            builder.setRequestPromotedOngoing(true);
        }
        return builder.build();
    }
}
