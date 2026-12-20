import { tr } from '../i18n';
/**
 * Arabic number agreement: 0 → plural, 1 → singular, 2 → dual, 3–10 → plural, 11+ → singular (tamyiz).
 * Returns the counted phrase, e.g. arCount(5, {one:'فرصة', two:'فرصتان', few:'فرص', many:'فرصة'}) → «5 فرص».
 */
export interface ArForms { one: string; two: string; few: string; many: string }
export function arCount(n: number, f: ArForms): string {
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  // 0 takes the plural («0 إطلاقات»), not the accusative tamyiz of 11+ («0 إطلاقًا»).
  return `${n} ${n === 0 || (n >= 3 && n <= 10) ? f.few : f.many}`;
}
export const AR = {
  opportunity: { one: tr('فرصة واحدة'), two: tr('فرصتان'), few: tr('فرص'), many: tr('فرصة') },
  review: { one: tr('تقييم واحد'), two: tr('تقييمان'), few: tr('تقييمات'), many: tr('تقييمًا') },
  launch: { one: tr('إطلاق واحد'), two: tr('إطلاقان'), few: tr('إطلاقات'), many: tr('إطلاقًا') },
  minute: { one: tr('دقيقة'), two: tr('دقيقتين'), few: tr('دقائق'), many: tr('دقيقة') },
  year: { one: tr('سنة واحدة'), two: tr('سنتان'), few: tr('سنوات'), many: tr('سنة') }
} satisfies Record<string, ArForms>;
