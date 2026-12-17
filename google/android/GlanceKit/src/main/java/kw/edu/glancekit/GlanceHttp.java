package kw.edu.glancekit;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

public interface GlanceHttp {
    final class Response {
        public final int status;
        public final String body;

        public Response(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    /** Blocking. Status 0 when there was no answer. */
    Response post(String url, Map<String, String> headers, String body);

    /** HTTPS only, and a redirect is never followed, so the key cannot travel to another host. */
    GlanceHttp PLATFORM = (url, headers, body) -> {
        HttpURLConnection connection = null;
        try {
            if (!url.startsWith("https://")) return new Response(0, null);
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(12000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            for (Map.Entry<String, String> header : headers.entrySet()) connection.setRequestProperty(header.getKey(), header.getValue());
            connection.setDoOutput(true);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status != 200) return new Response(status, null);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                for (int n; (n = in.read(buffer)) > 0 && bytes.size() < 64 * 1024; ) bytes.write(buffer, 0, n);
            }
            return new Response(status, bytes.toString("UTF-8"));
        } catch (Exception error) {
            return new Response(0, null);
        } finally {
            if (connection != null) connection.disconnect();
        }
    };
}
