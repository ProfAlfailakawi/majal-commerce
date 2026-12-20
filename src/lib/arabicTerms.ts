import { tr } from '../i18n';
/**
 * Display-only Arabic wording for English technical terms that appear inside stored or
 * generated free text (for example the audit-log detail written by the state layer).
 * The stored value is never changed: callers pass the raw text through `arabicTerms()`
 * at render time, and anything not listed here is returned untouched.
 */
const TERMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/العودة LIVE/g, tr('العودة إلى الإطلاق الحي')],
  [/Launch Gate/g, tr('بوابة الإطلاق')],
  [/\bLIVE\b/g, tr('الإطلاق الحي')],
  [/\broyalties\b/g, tr('حقوق المبدع')],
  [/\bTracking\b/g, tr('تتبع')],
  [/\bAudit\b/g, tr('سجل التدقيق')],
  [/\bPAID\b/g, tr('مدفوع')],
  [/\bKWD\b/g, tr('د.ك')]
];

export const arabicTerms = (text: string): string => TERMS.reduce((out, [pattern, label]) => out.replace(pattern, label), text);
