package kw.edu.glancekit;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/**
 * Each widget of an app is a subclass, listed by {@link GlanceApp#providers()}. Keep its class name for good:
 * renaming it removes the widgets people have placed. The system calls onUpdate after a restart and an app update too.
 */
public abstract class GlanceWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        GlanceKit.redraw(context);
        GlanceKit.requestRefresh(context);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        GlanceKit.redraw(context);
    }

    @Override
    public void onDisabled(Context context) {
        if (!GlanceKit.hasWidgets(context)) GlanceKit.cancelJobs(context);
    }
}
