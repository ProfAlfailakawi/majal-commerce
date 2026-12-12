package kw.edu.livekit;

/** Fixed system notification vocabulary; caller supplied text never reaches the lock screen. */
public final class LivePrivacy {
    private LivePrivacy() {}

    public static String publicTitle(String kind, boolean english) {
        if ("order".equals(kind)) return english ? "Order update" : "تحديث الطلب";
        if ("lesson".equals(kind)) return english ? "Lesson update" : "تحديث الدرس";
        if ("session".equals(kind)) return english ? "Session update" : "تحديث الجلسة";
        if ("approval".equals(kind)) return english ? "Approval update" : "تحديث الاعتماد";
        if ("audio".equals(kind)) return english ? "Audio playing" : "تشغيل الصوت";
        return english ? "App update" : "تحديث التطبيق";
    }
}
