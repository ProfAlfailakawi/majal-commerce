package kw.edu.glancekit;

import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The key and the reading: enrol, read, withdraw. No Android types, so the unit tests run it.
 * The lock covers the stored document only and is never held during a request, so signing out is immediate.
 */
public final class GlanceSession {
    /** The same enrolment is repeated once a week, so a device in use never ages out at the server. */
    static final long RENEW_AFTER_MS = 7L * 24 * 60 * 60 * 1000;
    private static final int WITHDRAWN_KEPT = 10;

    private final GlanceStorage storage;
    private final GlanceHttp http;
    private final String base;
    private final Object lock = new Object();
    private final Object enrolling = new Object();
    /** Moved by every sign-out: an enrolment asked before it is dropped. */
    private int generation;

    public GlanceSession(GlanceStorage storage, GlanceHttp http, String baseUrl, String apiPath) {
        this.storage = storage;
        this.http = http;
        this.base = baseUrl + apiPath;
    }

    private JSONObject load() {
        try {
            String text = storage.read();
            return text == null ? new JSONObject() : new JSONObject(text);
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private void save(JSONObject value) {
        storage.write(value.length() == 0 ? null : value.toString());
    }

    public static boolean validKey(String key) {
        return key != null && key.matches("[a-f0-9]{64}");
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
        return out.toString();
    }

    static String randomKey(int bytes) {
        byte[] random = new byte[bytes];
        new SecureRandom().nextBytes(random);
        return hex(random);
    }

    private static String digest(String text) {
        try {
            return hex(MessageDigest.getInstance("SHA-256").digest(text.getBytes("UTF-8")));
        } catch (Exception impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public boolean signedIn() {
        synchronized (lock) {
            return validKey(load().optString("key"));
        }
    }

    public GlanceState state(GlanceApp app, long now) {
        return state(app.limits(), app::isActive, now);
    }

    /** How long the reading has said the same thing. */
    long unchangedFor(long now) {
        synchronized (lock) {
            long changedAt = load().optLong("changedAt");
            return changedAt == 0 ? 0 : Math.max(0, now - changedAt);
        }
    }

    interface Active {
        boolean of(JSONObject reading);
    }

    GlanceState state(GlanceLimits limits, Active active, long now) {
        JSONObject saved;
        synchronized (lock) {
            saved = load();
        }
        if (!validKey(saved.optString("key"))) return new GlanceState(GlanceState.Kind.SIGNED_OUT, null, 0, false);
        long checkedAt = saved.optLong("checkedAt");
        JSONObject reading = saved.optJSONObject("reading");
        // Never read yet is not the same as nothing to show.
        if (checkedAt == 0) return new GlanceState(GlanceState.Kind.EXPIRED, null, 0, false);
        if (reading == null) return new GlanceState(GlanceState.Kind.EMPTY, null, checkedAt, false);
        GlanceLimits.Age age = active.of(reading) ? limits.age(checkedAt, now) : GlanceLimits.Age.FRESH;
        if (age == GlanceLimits.Age.EXPIRED) return new GlanceState(GlanceState.Kind.EXPIRED, null, checkedAt, false);
        return new GlanceState(age == GlanceLimits.Age.OLD ? GlanceState.Kind.OLD : GlanceState.Kind.FRESH, reading, checkedAt, false);
    }

    /** Take this before asking anything that leads to {@link #enroll}: a sign-out in between then cancels the enrolment. */
    public int ticket() {
        synchronized (lock) {
            return generation;
        }
    }

    /**
     * {@code owner} names the account on this phone only (kept as a hash, never sent). {@code proof} is what the server
     * checks; {@code headers} carries the app's own session where it needs one. Blocking. True when a key was (re)given.
     */
    public boolean enroll(int asked, String owner, Map<String, String> proof, Map<String, String> headers, long now) {
        if (owner == null || owner.isEmpty()) return false;
        synchronized (enrolling) {
            String ownerHash = digest(owner);
            String proofHash = digest(new TreeMap<>(proof).toString());
            String known;
            synchronized (lock) {
                if (asked != generation) return false;
                known = load().optString("owner");
            }
            if (!known.isEmpty() && !known.equals(ownerHash)) clear();
            flushWithdrawn();
            final int mine;
            final String key;
            final String deviceId;
            synchronized (lock) {
                mine = generation;
                JSONObject saved = load();
                long last = saved.optLong("enrolledAt");
                if (validKey(saved.optString("key")) && proofHash.equals(saved.optString("proof")) && now >= last && now - last < RENEW_AFTER_MS) return false;
                key = validKey(saved.optString("key")) ? saved.optString("key") : randomKey(32);
                deviceId = saved.optString("deviceId").isEmpty() ? randomKey(16) : saved.optString("deviceId");
                put(saved, "deviceId", deviceId);
                save(saved);
            }
            JSONObject body = new JSONObject();
            for (Map.Entry<String, String> entry : proof.entrySet()) put(body, entry.getKey(), entry.getValue());
            put(body, "key", key);
            put(body, "deviceId", deviceId);
            int status = http.post(base + "/enroll", headers, body.toString()).status;
            if (status < 200 || status >= 300) return false;
            synchronized (lock) {
                if (mine == generation) {
                    JSONObject saved = load();
                    put(saved, "key", key);
                    put(saved, "owner", ownerHash);
                    put(saved, "proof", proofHash);
                    put(saved, "enrolledAt", now);
                    save(saved);
                    return true;
                }
                // Signed out while the server was answering: the key it just accepted is withdrawn, never kept.
                JSONObject saved = load();
                remember(saved, key);
                save(saved);
            }
            flushWithdrawn();
            return false;
        }
    }

    /** Blocking. Null when nothing was asked (signed out) or the answer no longer belongs to anyone here. */
    public GlanceAnswer refresh(String fcmToken, long now) {
        String key;
        String known;
        synchronized (lock) {
            JSONObject saved = load();
            key = saved.optString("key");
            known = saved.optString("hash");
        }
        if (!validKey(key)) return null;
        JSONObject body = new JSONObject();
        if (!known.isEmpty()) put(body, "known", known);
        if (fcmToken != null && !fcmToken.isEmpty()) put(body, "fcm", fcmToken);
        GlanceHttp.Response reply = http.post(base + "/snapshot", bearer(key), body.toString());
        GlanceAnswer answer = GlanceAnswer.decode(reply.status, reply.body);
        synchronized (lock) {
            JSONObject saved = load();
            if (!key.equals(saved.optString("key"))) return null;
            switch (answer.kind) {
                case READING:
                    if (!answer.hash.equals(saved.optString("hash"))) put(saved, "changedAt", now);
                    put(saved, "reading", answer.reading);
                    put(saved, "hash", answer.hash);
                    put(saved, "checkedAt", now);
                    break;
                case SAME:
                    put(saved, "checkedAt", now);
                    break;
                case EMPTY:
                    saved.remove("reading");
                    saved.remove("hash");
                    put(saved, "checkedAt", now);
                    break;
                case REFUSED:
                    for (String name : new String[] {"key", "owner", "proof", "enrolledAt", "reading", "hash", "checkedAt", "changedAt"}) saved.remove(name);
                    break;
                default:
                    return answer;
            }
            save(saved);
        }
        return answer;
    }

    /**
     * Signing out, or another person: the key and the reading go at once, whatever the network does.
     * The withdrawn key waits for {@link #flushWithdrawn}. True when something was there.
     */
    public boolean clear() {
        synchronized (lock) {
            generation++;
            JSONObject saved = load();
            String key = saved.optString("key");
            boolean had = validKey(key);
            for (String name : new String[] {"key", "owner", "proof", "enrolledAt", "reading", "hash", "checkedAt", "changedAt"}) saved.remove(name);
            if (had) remember(saved, key);
            save(saved);
            return had;
        }
    }

    /** Blocking: tells the server about withdrawn keys. True when none is left. */
    public boolean flushWithdrawn() {
        String[] waiting;
        synchronized (lock) {
            JSONArray list = load().optJSONArray("withdrawn");
            waiting = new String[list == null ? 0 : list.length()];
            for (int i = 0; i < waiting.length; i++) waiting[i] = list.optString(i);
        }
        boolean all = true;
        for (String key : waiting) {
            int status = http.post(base + "/revoke", bearer(key), "{}").status;
            if (!(status >= 200 && status < 300) && status != 401) {
                all = false;
                continue;
            }
            synchronized (lock) {
                JSONObject saved = load();
                JSONArray left = new JSONArray();
                JSONArray list = saved.optJSONArray("withdrawn");
                for (int i = 0; list != null && i < list.length(); i++) if (!key.equals(list.optString(i))) left.put(list.optString(i));
                if (left.length() == 0) saved.remove("withdrawn");
                else put(saved, "withdrawn", left);
                save(saved);
            }
        }
        return all;
    }

    private static void remember(JSONObject saved, String key) {
        JSONArray old = saved.optJSONArray("withdrawn");
        JSONArray list = new JSONArray();
        for (int i = old == null ? 0 : Math.max(0, old.length() - WITHDRAWN_KEPT + 1); old != null && i < old.length(); i++) {
            if (!key.equals(old.optString(i))) list.put(old.optString(i));
        }
        list.put(key);
        put(saved, "withdrawn", list);
    }

    private static Map<String, String> bearer(String key) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Authorization", "Bearer " + key);
        return headers;
    }

    private static void put(JSONObject target, String name, Object value) {
        try {
            target.put(name, value);
        } catch (Exception impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
