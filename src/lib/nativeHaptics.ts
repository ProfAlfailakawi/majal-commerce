/**
 * اهتزازٌ خفيف عند نجاح الحفظ أو الإرسال أو الاعتماد، واهتزازٌ للخطأ عند الفشل.
 *
 * يعمل داخل تطبيق iPhone وAndroid فقط، عبر إضافة Haptics في قشرة Capacitor
 * (window.Capacitor.Plugins.Haptics)، وهي الطريقة نفسها في الإدارة ونهج ود. أحمد.
 * في المتصفح العادي لا يفعل شيئاً إطلاقاً: لا vibrate ولا صوت ولا كلام.
 * لا يرمي ولا ينتظر، فلا يؤخّر الفعل ولا يعطّله أبداً.
 */
type HapticsPlugin = {
  impact?: (options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => unknown;
  notification?: (options: { type: "SUCCESS" | "WARNING" | "ERROR" }) => unknown;
};

function nativeHaptics(): HapticsPlugin | null {
  try {
    if (typeof window === "undefined") return null;
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { Haptics?: HapticsPlugin } } }).Capacitor;
    if (!cap || typeof cap.isNativePlatform !== "function" || !cap.isNativePlatform()) return null;
    return cap.Plugins?.Haptics ?? null;
  } catch {
    return null;
  }
}

function fire(call: () => unknown): void {
  try {
    const result = call() as { catch?: (fn: () => void) => unknown } | undefined;
    if (result && typeof result.catch === "function") result.catch(() => {});
  } catch {
    /* الاهتزاز زينة: لا يُفشل شيئاً */
  }
}

/** نجح الحفظ أو الإرسال أو الاعتماد: نقرةٌ خفيفة. */
export function hapticSuccess(): void {
  const h = nativeHaptics();
  if (h?.impact) fire(() => h.impact!({ style: "LIGHT" }));
}

/** فشل الفعل: اهتزازُ الخطأ في النظام. */
export function hapticError(): void {
  const h = nativeHaptics();
  if (!h) return;
  if (h.notification) fire(() => h.notification!({ type: "ERROR" }));
  else if (h.impact) fire(() => h.impact!({ style: "MEDIUM" }));
}

/** يشغّل الفعل كما هو، ثم يهتز للنجاح أو للخطأ. النتيجة والخطأ يمرّان دون تغيير. */
export async function withHaptics<T>(action: () => Promise<T>): Promise<T> {
  try {
    const result = await action();
    hapticSuccess();
    return result;
  } catch (error) {
    hapticError();
    throw error;
  }
}
