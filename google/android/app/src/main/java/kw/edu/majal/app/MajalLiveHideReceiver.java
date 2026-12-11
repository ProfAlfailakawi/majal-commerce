package kw.edu.majal.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** «إخفاء» on the notification: this card only. Nothing else changes. */
public class MajalLiveHideReceiver extends BroadcastReceiver {

    static final String KEY = "key";

    @Override
    public void onReceive(Context context, Intent intent) {
        String key = intent.getStringExtra(KEY);
        if (key != null) MajalLiveNotice.hide(context, key);
    }
}
