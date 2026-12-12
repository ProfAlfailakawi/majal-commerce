package kw.edu.livekit;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Base receiver for app-specific hide actions. The app still cancels its own fixed notification ID. */
public abstract class LiveHideReceiver extends BroadcastReceiver {
    @Override public final void onReceive(Context context, Intent intent) {
        String kind = intent == null ? null : intent.getStringExtra("liveKind");
        String key = intent == null ? null : intent.getStringExtra("liveKey");
        if (kind == null || key == null || !kind.matches("[a-z_]{1,32}")
                || !key.matches("[A-Za-z0-9_-]{1,128}")) return;
        new LiveCalmStore(context).hide(kind, key);
        onHidden(context, kind, key);
    }

    protected abstract void onHidden(Context context, String kind, String key);
}
