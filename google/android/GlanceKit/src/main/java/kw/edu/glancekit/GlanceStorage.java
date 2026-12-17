package kw.edu.glancekit;

/** One small private document. */
public interface GlanceStorage {
    /** Null when there is none, or it cannot be opened (treated as signed out). */
    String read();

    /** Null erases it. */
    void write(String text);
}
