package kw.edu.glancekit;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The clock moved a widget to its next face. */
public final class GlanceAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        GlanceKit.redraw(context);
    }
}
