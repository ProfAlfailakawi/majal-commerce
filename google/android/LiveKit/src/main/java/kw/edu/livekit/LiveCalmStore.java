package kw.edu.livekit;

import android.content.Context;
import android.content.SharedPreferences;

/** Local-only hide and engagement state. No analytics are sent from this store. */
public final class LiveCalmStore {
    private final SharedPreferences prefs;

    public LiveCalmStore(Context context) {
        prefs = context.getSharedPreferences("livekit.calm", Context.MODE_PRIVATE);
    }

    public boolean isHidden(String eventKey) {
        return eventKey != null && eventKey.equals(prefs.getString("hidden", ""));
    }

    public void hide(String kind, String eventKey) {
        int hides = prefs.getInt("hides." + kind, 0) + 1;
        prefs.edit().putString("hidden", eventKey).putInt("hides." + kind, hides).apply();
    }

    public boolean shouldOfferDisable(String kind) {
        return LiveCalmPolicy.shouldOfferDisable(prefs.getInt("hides." + kind, 0),
                prefs.getBoolean("asked." + kind, false));
    }

    public void markAsked(String kind) {
        prefs.edit().putBoolean("asked." + kind, true).apply();
    }

    public void recordOpen(String kind) {
        prefs.edit().putInt("opens." + kind, prefs.getInt("opens." + kind, 0) + 1).apply();
    }

    public int hideCount(String kind) { return prefs.getInt("hides." + kind, 0); }
    public int openCount(String kind) { return prefs.getInt("opens." + kind, 0); }
}
