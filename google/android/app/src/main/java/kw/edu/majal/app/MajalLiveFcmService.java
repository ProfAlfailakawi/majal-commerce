package kw.edu.majal.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import kw.edu.glancekit.GlanceKit;

/** Data-only live card events render locally; there is no network call in this service. */
public final class MajalLiveFcmService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage message) {
        if (GlanceKit.onMessage(this, message.getData())) return;
        MajalLiveNotice.applyFcm(getApplicationContext(), message.getData());
    }

    @Override public void onNewToken(String token) {
        GlanceKit.onNewToken(this);
        SharedPreferences p = getSharedPreferences("majal.live", Context.MODE_PRIVATE);
        p.edit().remove("registeredToken").remove("registeredAt").apply();
    }
}
