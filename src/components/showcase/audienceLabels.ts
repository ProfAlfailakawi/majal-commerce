import { AD_AUDIENCE_LABEL, type AdAudience } from '../../lib/adAudience';
import { tr, LOCALE } from '../../i18n';

export const SURFACE_LABEL: Record<string, string> = {
  PUBLIC: tr('عن مجال'), SHOWCASE: tr('مشاريع للبيع'), DIRECTORY: tr('دليل الموردين'), CONSUMER: tr('السوق'), CREATOR: tr('المبدعون'), HOST: tr('المنشآت'), SUPPLIER: tr('الموردون'),
};
export const AUDIENCE_TONE: Record<string, string> = {
  VISITOR: 'bg-slate-400', CONSUMER: 'bg-gold-400', CREATOR: 'bg-fuchsia-400', HOST: 'bg-sky-400', SUPPLIER: 'bg-emerald-400',
};
export const audienceLabel = (key: string) => AD_AUDIENCE_LABEL[key as AdAudience] ?? key;
export const SLOT_LABEL: Record<string, string> = { SPONSOR: tr('شريط الراعي (حصري)'), MARKET: tr('السوق'), PORTAL: tr('بوابات الشركاء') };
export const num = (n: number) => n.toLocaleString(LOCALE);
