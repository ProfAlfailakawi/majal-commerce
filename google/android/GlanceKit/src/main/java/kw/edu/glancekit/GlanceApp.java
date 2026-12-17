package kw.edu.glancekit;

import android.content.Context;
import android.widget.RemoteViews;
import org.json.JSONObject;

/**
 * Everything that belongs to one app. Named in its manifest:
 * {@code <meta-data android:name="kw.edu.glancekit.app" android:value="…"/>} inside {@code <application>}.
 * It needs a public constructor without arguments, because the system may start the process for a widget alone.
 */
public interface GlanceApp {
    /** https://host, the only place the key is ever sent. */
    String baseUrl();

    /** The routes: {@code <path>/enroll}, {@code <path>/snapshot}, {@code <path>/revoke}. */
    String apiPath();

    GlanceLimits limits();

    /** A reading with nothing running never looks old. */
    boolean isActive(JSONObject reading);

    /** The instants (ms) after {@code now} at which the words change by the clock alone. */
    long[] moments(JSONObject reading, long now);

    Class<? extends GlanceWidgetProvider>[] providers();

    /** Draws one placed widget. {@code state.locked} asks for the face that shows nothing personal. */
    RemoteViews render(Context context, Class<? extends GlanceWidgetProvider> provider, int widthDp, int heightDp, GlanceState state);
}
