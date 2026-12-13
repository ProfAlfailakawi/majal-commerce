package kw.edu.majal.app;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;

/** Thin bridge: the page authenticates registration with its existing session; secrets stay in app-private preferences. */
@CapacitorPlugin(name = "MajalLiveFcm")
public final class MajalLiveFcmPlugin extends Plugin {
    private SharedPreferences prefs() { return getContext().getSharedPreferences("majal.live", Context.MODE_PRIVATE); }

    @PluginMethod public void registration(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) { call.resolve(new JSObject()); return; }
        SharedPreferences p = prefs();
        String device = p.getString("deviceId", ""), generation = p.getString("registrationId", "");
        if (device.isEmpty()) device = java.util.UUID.randomUUID().toString().replace("-", "");
        if (generation.isEmpty()) generation = java.util.UUID.randomUUID().toString().replace("-", "");
        final String deviceId = device, registrationId = generation;
        p.edit().putString("deviceId", deviceId).putString("registrationId", registrationId).apply();
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> {
            p.edit().putString("pendingToken", token).apply();
            JSObject out = new JSObject(); out.put("token", token); out.put("deviceId", deviceId); out.put("registrationId", registrationId);
            out.put("deviceKey", p.getString("deviceKey", "")); out.put("registeredToken", p.getString("registeredToken", ""));
            out.put("registeredUserId", p.getString("registeredUserId", "")); out.put("registeredAt", p.getLong("registeredAt", 0));
            out.put("revokeToken", p.getString("revokeToken", "")); out.put("revokeDeviceId", p.getString("revokeDeviceId", ""));
            out.put("revokeRegistrationId", p.getString("revokeRegistrationId", ""));
            call.resolve(out);
        }).addOnFailureListener(error -> call.resolve(new JSObject()));
    }

    @PluginMethod public void markRegistered(PluginCall call) {
        String token = call.getString("token", ""), key = call.getString("deviceKey", ""), deviceId = call.getString("deviceId", "");
        String registrationId = call.getString("registrationId", ""), userId = call.getString("userId", "");
        SharedPreferences p = prefs();
        boolean valid = token.length() >= 80 && token.length() <= 4096 && key.matches("[a-f0-9]{48,128}") && !userId.isEmpty()
            && deviceId.equals(p.getString("deviceId", "")) && registrationId.equals(p.getString("registrationId", ""))
            && userId.equals(p.getString("targetUser", ""));
        if (valid) p.edit().putString("deviceKey", key).putString("registeredToken", token).putString("pendingToken", token)
            .putString("registeredUserId", userId).putLong("registeredAt", System.currentTimeMillis()).apply();
        JSObject out = new JSObject(); out.put("stored", valid); call.resolve(out);
    }

    @PluginMethod public void setActiveUser(PluginCall call) {
        SharedPreferences p = prefs(); String user = call.getString("userId", ""), previous = p.getString("targetUser", "");
        p.edit().putString("targetUser", user).apply();
        if (!previous.equals(user)) { MajalLiveNotice.clear(getContext()); p.edit().remove("currentKey").remove("revision").apply(); }
        call.resolve();
    }

    @PluginMethod public void clearRevocation(PluginCall call) {
        SharedPreferences p = prefs();
        String token = call.getString("token", ""), device = call.getString("deviceId", ""), generation = call.getString("registrationId", "");
        if (token.equals(p.getString("revokeToken", "")) && device.equals(p.getString("revokeDeviceId", "")) && generation.equals(p.getString("revokeRegistrationId", "")))
            p.edit().remove("revokeToken").remove("revokeDeviceId").remove("revokeRegistrationId").apply();
        call.resolve();
    }

    @PluginMethod public void clear(PluginCall call) {
        SharedPreferences p = prefs(); boolean preserve = call.getBoolean("preserveTargetUser", false); String target = p.getString("targetUser", "");
        String token = p.getString("pendingToken", p.getString("registeredToken", "")), device = p.getString("deviceId", ""), generation = p.getString("registrationId", "");
        MajalLiveNotice.clear(getContext());
        SharedPreferences.Editor e = p.edit().remove("deviceKey").remove("deviceId").remove("registrationId").remove("pendingToken")
            .remove("registeredToken").remove("registeredUserId").remove("registeredAt").remove("currentKey").remove("revision");
        if (token.length() >= 80 && !device.isEmpty() && generation.matches("[a-f0-9]{32}"))
            e.putString("revokeToken", token).putString("revokeDeviceId", device).putString("revokeRegistrationId", generation);
        if (preserve) e.putString("targetUser", target); else e.remove("targetUser");
        e.apply();
        new Thread(() -> { revoke(token, device, generation); getActivity().runOnUiThread(call::resolve); }).start();
    }

    private static void revoke(String token, String device, String generation) {
        if (token.length() < 80 || device.isEmpty() || !generation.matches("[a-f0-9]{32}")) return;
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) new java.net.URL("https://" + MainActivity.APP_LINK_HOST + "/api/v1/live-activity/android-token/remove").openConnection();
            c.setConnectTimeout(5000); c.setReadTimeout(5000); c.setRequestMethod("POST"); c.setRequestProperty("Content-Type", "application/json"); c.setDoOutput(true);
            String body = new org.json.JSONObject().put("fcmToken", token).put("deviceId", device).put("registrationId", generation).toString();
            try (java.io.OutputStream out = c.getOutputStream()) { out.write(body.getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
            c.getResponseCode();
        } catch (Exception ignored) { /* the local key is already erased, so old messages cannot render */ }
        finally { if (c != null) c.disconnect(); }
    }
}
