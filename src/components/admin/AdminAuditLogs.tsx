import React, { useEffect, useState } from 'react';
import { ShieldCheck, Search, Filter, Lock, FileText, CheckCircle2, CalendarDays, ChevronDown, MapPin } from 'lucide-react';
import { store } from '../../lib/store';
import { arabicTerms } from '../../lib/arabicTerms';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { tr, LOCALE } from '../../i18n';

const ACTION_LABELS: Record<string, string> = {
  RECIPE_VIEWED: tr('فتح خزنة الوصفة'), ACCESS_REQUESTED: tr('طلب إذن وصفة'), ACCESS_GRANTED: tr('منح إذن وصفة'), ACCESS_REVOKED: tr('سحب إذن وصفة'),
  OFFER_CHANGED: tr('تعديل عرض تجاري'), CONTRACT_SIGNED: tr('توقيع عقد'), LAUNCH_PREPARED: tr('تجهيز إطلاق'), LAUNCH_GATE_UPDATED: tr('تحديث بوابة الإطلاق'),
  LAUNCH_ACTIVATED: tr('تفعيل إطلاق'), REVIEW_SUBMITTED: tr('تقييم عميل'), SETTLEMENT_APPROVED: tr('اعتماد تسوية'), SETTLEMENT_PAID: tr('تأكيد صرف تسوية'),
  COMPLIANCE_STATUS_CHANGED: tr('تغيّر حالة الامتثال'), DISPUTE_UPDATED: tr('تحديث نزاع'), PRODUCT_PAUSED: tr('إيقاف منتج مؤقتاً'), RECIPE_EXPORTED: tr('تصدير نسخة وصفة'),
  PLATFORM_POLICY_CHANGED: tr('تغيير سياسة المنصة'),
  ORDER_PLACED: tr('حجز طلب'),
  ORDER_PAID_SIMULATED: tr('دفع طلب (محاكاة)'),
  ORDER_CANCELLED_SIMULATED: tr('إلغاء طلب (محاكاة)'),
  ORDER_REFUNDED_SIMULATED: tr('استرجاع طلب (محاكاة)'),
  // أحداث يكتبها الخادم في domain_audit_events (server/*.ts)
  ORDER_CREATED: tr('إنشاء طلب'), ORDER_FULFILLED: tr('تسليم طلب'),
  PRODUCT_CREATED: tr('إنشاء منتج'), PRODUCT_RESUBMITTED: tr('إعادة إرسال منتج للمراجعة'), PRODUCT_APPROVED: tr('اعتماد منتج'),
  PRODUCT_REJECTED: tr('رفض منتج'), PRODUCT_RESUMED: tr('استئناف منتج'),
  ROLE_CHANGED: tr('تغيير دور مستخدم'), USER_STATUS_CHANGED: tr('تغيير حالة مستخدم'),
  RECIPE_ACCESS_REQUESTED: tr('طلب إذن وصفة'), RECIPE_ACCESS_APPROVED: tr('منح إذن وصفة'), RECIPE_ACCESS_REVOKED: tr('سحب إذن وصفة'),
  RECIPE_SEALED: tr('ختم وصفة'), TASTE_DNA_CREATED: tr('إنشاء بصمة تذوّق'),
  OFFER_CREATED: tr('تقديم عرض تجاري'), OFFER_ACCEPTED_CONTRACT_CREATED: tr('قبول عرض وإنشاء عقد'),
  SHADOW_LAUNCH_RUN: tr('تشغيل إطلاق تجريبي'), ZERO_FORM_EXTRACTED: tr('استخراج بيانات التسجيل'),
  SUPPLIER_VERIFICATION_SUBMITTED: tr('طلب توثيق مورّد'), SUPPLIER_OFFERING_CREATED: tr('إضافة عرض مورّد'), SUPPLIER_REVIEWED: tr('مراجعة مورّد'),
  SUPPLIER_DIRECTORY_REVIEWED: tr('مراجعة إدراج في دليل الموردين'), BUSINESS_LISTING_REVIEWED: tr('مراجعة إدراج نشاط تجاري'),
  KUWAIT_JOB_SUBMITTED: tr('نشر وظيفة'), KUWAIT_JOB_CLOSED: tr('إغلاق وظيفة'), KUWAIT_JOB_APPLIED: tr('تقديم على وظيفة'), KUWAIT_JOB_REVIEWED: tr('مراجعة وظيفة'),
  AD_CAMPAIGN_CREATED: tr('إنشاء حملة إعلانية'), AD_CAMPAIGN_STATUS: tr('تغيير حالة حملة إعلانية'), AD_CAMPAIGN_BILLING: tr('تعديل فوترة حملة إعلانية'),
  AD_CAMPAIGN_EDITED: tr('تعديل حملة إعلانية'), AD_CAMPAIGN_TARGETING: tr('تعديل استهداف حملة إعلانية'),
  AD_CREATIVE_UPLOADED: tr('رفع تصميم إعلان'), AD_CREATIVE_REMOVED: tr('حذف تصميم إعلان'), AD_REPORT_ROTATED: tr('تجديد رابط تقرير الإعلان'),
  TEAM_INVITED: tr('دعوة عضو فريق'), TEAM_INVITE_REVOKED: tr('إلغاء دعوة فريق'), TEAM_MEMBER_CHANGED: tr('تعديل عضو فريق'), TEAM_MEMBER_REMOVED: tr('إزالة عضو فريق'),
  PARTNER_KIT_ROTATED: tr('تجديد رابط حزمة الشركاء')
};

const ENTITY_LABELS: Record<string, string> = { RecipeVersion: tr('نسخة وصفة'), Launch: tr('إطلاق'), SettlementBatch: tr('دفعة تسوية'), Collaboration: tr('تعاون'), ORDER: tr('طلب'), PRODUCT: tr('منتج'), CONTRACT: tr('عقد'), LAUNCH: tr('إطلاق'), SETTLEMENT: tr('تسوية'), COLLABORATION: tr('تعاون'), REVIEW: tr('تقييم'), RECIPE_ACCESS_GRANT: tr('إذن وصفة'), RECIPE_ACCESS_REQUEST: tr('طلب إذن وصفة'), SETTLEMENT_BATCH: tr('دفعة تسوية'), CHALLENGE: tr('تحدٍّ'), DEAL_DECISION: tr('قرار صفقة'), LAB_BATCH: tr('دفعة مختبر'), OFFER: tr('عرض تجاري'), PLATFORM_POLICY: tr('سياسة المنصة'), USER: tr('مستخدم'), DATABASE: tr('قاعدة البيانات'),
  RECIPE_SEAL: tr('ختم وصفة'), TASTE_DNA: tr('بصمة تذوّق'), SHADOW_LAUNCH: tr('إطلاق تجريبي'), ONBOARDING_EXTRACTION: tr('بيانات التسجيل'),
  SUPPLIER: tr('مورّد'), SUPPLIER_OFFERING: tr('عرض مورّد'), SUPPLIER_DIRECTORY: tr('دليل الموردين'), BUSINESS_LISTING: tr('إدراج نشاط تجاري'),
  JOB_POST: tr('وظيفة'), JOB_APPLICATION: tr('طلب وظيفة'), AD_CAMPAIGN: tr('حملة إعلانية'), TEAM_MEMBER: tr('عضو فريق'), PARTNER_KIT: tr('حزمة الشركاء') };

export const AdminAuditLogs: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');

  // في الإنتاج يُقرأ السجل من الخادم؛ في الوضع التجريبي يبقى السجل المحلي كما هو.
  useEffect(() => { if (!IS_DEMO_MODE) void store.loadServerAuditLogs(); }, []);

  const logs = store.auditLogs;

  const filteredLogs = logs.filter(l => {
    if (actionFilter !== 'ALL' && l.action !== actionFilter) return false;
    if (searchTerm && !l.details.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  const groups = Array.from(
    filteredLogs.reduce((map, l) => {
      const day = new Date(l.timestamp).toLocaleDateString(LOCALE);
      (map.get(day) ?? map.set(day, []).get(day)!).push(l);
      return map;
    }, new Map<string, typeof filteredLogs>())
  );
  const actionCounts = (rows: typeof filteredLogs) =>
    Array.from(rows.reduce((m, l) => m.set(l.action, (m.get(l.action) || 0) + 1), new Map<string, number>())).sort((a, b) => b[1] - a[1]);

  return (
    <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-6 space-y-4 text-slate-100 text-xs">
      
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-3">
        <div>
          <h3 className="font-bold text-base text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-gold-400" />
            <span>{tr('سجل التدقيق والأمان الرقمي')}</span>
          </h3>
          <p className="text-slate-400 text-xs">{tr('سجل حركة غير قابل للتعديل يوثق أحداث التوقيع، معاينة خزنة الوصفات، وتوليد التسويات المالية')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={tr('بحث بالوصف أو المعرف...')} aria-label={tr('بحث في سجل التدقيق')}
            className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-gold-500 focus-visible:ring-2 focus-visible:ring-gold-300"
          />
        </div>
      </div>

      <div className="space-y-3">
        {groups.map(([day, rows], index) => (
          <details key={day} open={index < 2} className="group rounded-2xl border border-slate-800 bg-slate-950/40">
            <summary className="cursor-pointer list-none flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <CalendarDays className="w-4 h-4 text-gold-300 shrink-0" aria-hidden="true" />
              <span className="font-black text-slate-100 text-sm">{day}</span>
              <span className="px-2 py-0.5 rounded-full text-xs font-black bg-gold-500/15 text-gold-300 border border-gold-500/30 tabular-nums">{rows.length}</span>
              <span className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0 max-sm:order-last max-sm:basis-full">
                {actionCounts(rows).slice(0, 4).map(([action, n]) => (
                  <span key={action} className="px-2 py-0.5 rounded-full text-xs text-slate-300 bg-white/5 border border-white/10 whitespace-nowrap">{ACTION_LABELS[action] || action} <b className="tabular-nums text-slate-100">{n}</b></span>
                ))}
              </span>
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 max-sm:ms-auto transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="overflow-x-auto px-2 pb-2">
              <table className="mobile-cards mc-audit w-full text-start">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2.5 px-3 font-semibold">{tr('التاريخ والوقت')}</th>
                    <th className="py-2.5 px-3 font-semibold">{tr('نوع الحدث')}</th>
                    <th className="py-2.5 px-3 font-semibold">{tr('نوع الكيان')}</th>
                    <th className="py-2.5 px-3 font-semibold">{tr('التفاصيل والوصف')}</th>
                    <th className="py-2.5 px-3 font-semibold">{tr('عنوان IP والمدينة')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {rows.map(log => (
                      <tr key={log.id} className="hover:bg-slate-800/40 transition-colors">
                        <td data-label={tr('التاريخ والوقت')} className="py-2.5 px-3 text-slate-400">{new Date(log.timestamp).toLocaleString(LOCALE)}</td>
                        <td data-label={tr('نوع الحدث')} className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded text-xs font-bold bg-gold-500/20 text-gold-300 border border-gold-500/30">
                            <span title={log.action}>{ACTION_LABELS[log.action] || log.action}</span>
                          </span>
                        </td>
                        <td data-label={tr('نوع الكيان')} className="py-2.5 px-3 text-slate-300 font-bold">{ENTITY_LABELS[log.entityType] || log.entityType}</td>
                        <td data-label={tr('التفاصيل والوصف')} className="py-2.5 px-3 text-slate-200">{arabicTerms(log.details)}</td>
                        <td data-label={tr('عنوان IP والمدينة')} className="py-2.5 px-3 text-slate-400 text-xs"><details className="group"><summary className="cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden inline-flex items-center gap-1 max-sm:min-h-11 max-sm:min-w-11 text-slate-400 hover:text-slate-200" title={tr('عنوان IP والمدينة')}><MapPin className="w-3.5 h-3.5" aria-hidden="true" /><ChevronDown className="w-3 h-3 group-open:rotate-180 transition-transform" aria-hidden="true" /></summary><span className="block mt-1">{log.ipAddress}</span></details></td>
                      </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </div>

    </div>
  );
};
