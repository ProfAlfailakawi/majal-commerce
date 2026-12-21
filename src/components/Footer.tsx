import React from 'react';
import { Shield, FileText, Lock, Globe, Scale, Crown, Mail, PlayCircle, ChevronDown } from 'lucide-react';
import { MajalMark } from './brand/MajalMark';
import { SurfaceType } from '../types/majal';
import { store } from '../lib/store';
import { canAccessSurface } from '../lib/permissions';
import type { LegalDocumentId } from './legal/LegalCenter';
import { legalPath } from '../lib/legalRoutes';
import { legalLinkProps } from '../lib/nativeShell';
import { tr } from '../i18n';

interface FooterProps {
  onSurfaceChange: (surface: SurfaceType) => void;
  onOpenLegal: (document: LegalDocumentId) => void;
  /** Re-opens the first-run introduction. */
  onReplayOnboarding: () => void;
}

const SUPPORT_EMAIL = 'info@skygateeducation.com';

const legalLinks: { id: LegalDocumentId; label: string }[] = [
  { id: 'TERMS', label: tr('الشروط والأحكام') },
  { id: 'PRIVACY', label: tr('سياسة الخصوصية') },
  { id: 'REFUND', label: tr('سياسة الاسترجاع') },
  { id: 'COMPLIANCE', label: tr('سجل الامتثال والتتبع') }
];

export const Footer: React.FC<FooterProps> = ({ onSurfaceChange, onOpenLegal, onReplayOnboarding }) => {
  const surfaces: { id: SurfaceType; label: string }[] = [
    { id: 'CONSUMER', label: tr('السوق والإطلاقات') },
    { id: 'CREATOR', label: tr('بوابة المبدعين') },
    { id: 'HOST', label: tr('بوابة المنشآت') },
    { id: 'ADMIN', label: tr('لوحة الأدمن') },
    { id: 'SUPER_ADMIN', label: tr('لوحة السوبر أدمن') }
  ];
  const visibleSurfaces = surfaces.filter(surface => canAccessSurface(store.activeUser, surface.id));

  return (
    <footer className="majal-footer glass-panel text-slate-400 text-xs border-t border-white/10 mt-8 sm:mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <MajalMark size={34} />
              <span className="min-w-0">
                <span className="block text-lg font-black majal-wordmark leading-none">{tr('مجال')}</span>
                <span className="block text-xs font-semibold text-gold-500/70 leading-none mt-1.5">{tr('الابتكار الغذائي')}</span>
              </span>
            </div>
            <p className="text-slate-400 text-xs leading-relaxed">{tr('من الابتكار إلى منتج قابل للإطلاق، عبر رحلة مرئية وصلاحيات واضحة لكل طرف.')}
            </p>
            <div className="flex items-center gap-2 text-xs text-gold-300 font-medium pt-1">
              <Shield className="w-4 h-4" />
              <span>{tr('منصة كويتية — فكرتك وبياناتك محمية')}</span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-1">
              <button
                onClick={onReplayOnboarding}
                className="inline-flex items-center justify-center gap-2 col-span-2 sm:col-auto px-3 py-2 rounded-xl glass-card border border-white/10 text-xs font-bold text-slate-300 hover:text-gold-300 hover:border-gold-300/25 transition-colors"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                <span>{tr('أعد جولة التعريف')}</span>
              </button>
              <a
                href="/presentation/majal-deck.html"
                {...legalLinkProps}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl glass-card border border-gold-400/20 text-xs font-bold text-gold-300 hover:text-gold-200 hover:border-gold-300/40 transition-colors"
              >
                <FileText className="w-3.5 h-3.5 text-gold-400" />
                <span>{tr('شاهد العرض التعريفي')}</span>
              </a>
              <a
                href="/presentation/majal-deck.pdf"
                {...legalLinkProps}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl glass-card border border-white/10 text-xs font-bold text-slate-300 hover:text-gold-300 hover:border-gold-300/25 transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{tr('نسخة للتحميل')}</span>
              </a>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="font-bold text-slate-200 text-sm mb-3 border-b border-slate-800 pb-1">{tr('أقسام المنصة')}</h2>
            <ul className="flex flex-wrap gap-2">
              {visibleSurfaces.map(surface => (
                <li key={surface.id}><button onClick={() => onSurfaceChange(surface.id)} className="inline-flex items-center px-3 py-2 rounded-xl glass-card border border-white/10 text-xs font-bold text-slate-300 hover:text-gold-300 hover:border-gold-300/25 transition-colors">{surface.label}</button></li>
              ))}
            </ul>
          </div>

          <details className="group md:col-span-2 self-start rounded-2xl border border-white/10 glass-card">
            <summary className="flex items-center gap-2 min-h-11 px-4 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-bold text-slate-200 text-sm">
              <Shield className="w-4 h-4 text-gold-400" aria-hidden="true" />
              <span className="flex-1">{tr('الأمان والامتثال')}</span>
              <ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="px-4 pb-4 grid gap-4 sm:grid-cols-2 md:grid-cols-2">
              <ul className="space-y-2 text-slate-400">
                <li className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5 text-slate-400" /><span>{tr('خزنة الوصفات مقفلة حتى المصادقة')}</span></li>
                <li className="flex items-center gap-1.5"><FileText className="w-3.5 h-3.5 text-slate-400" /><span>{tr('التوقيع يُفعّل بعد ربط الهوية')}</span></li>
                <li className="flex items-center gap-1.5"><Scale className="w-3.5 h-3.5 text-slate-400" /><span>{tr('فصل واضح للصلاحيات والتسويات')}</span></li>
                <li className="flex items-center gap-1.5"><Crown className="w-3.5 h-3.5 text-slate-400" /><span>{tr('مراجعة وتوثيق لكل اتفاق')}</span></li>
              </ul>
              <div className="space-y-2 self-start">
                <div className="flex items-center gap-2 text-gold-300 font-bold text-xs">
                  <Globe className="w-4 h-4" />
                  <span>{tr('نطاق العمل — دولة الكويت')}</span>
                </div>
                <p className="text-xs text-slate-400 leading-normal">{tr('البيع التجاري والإنتاج يتمان عبر المنشآت المرخّصة، بينما تدير مجال دورة الاكتشاف، المطابقة، الحوكمة، العقود، والتسويات ضمن تجربة موحدة.')}
                </p>
              </div>
            </div>
          </details>
        </div>

        <div className="pt-6 border-t border-slate-800/80 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="text-center md:text-start">© {new Date().getFullYear()} {tr('منصة مجال — جميع الحقوق محفوظة.')}</div>
          <nav aria-label={tr('روابط قانونية')} className="flex gap-x-5 gap-y-2 flex-wrap justify-center">
            {legalLinks.map(link => (
              <a
                key={link.id}
                href={legalPath(link.id)}
                onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); onOpenLegal(link.id); }}
                className="py-1.5 -my-1.5 inline-flex items-center hover:text-gold-300 transition-colors"
              >
                {link.label}
              </a>
            ))}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="min-h-[44px] inline-flex items-center gap-1.5 hover:text-gold-300 transition-colors">
              <Mail className="w-3.5 h-3.5" />
              <span dir="ltr">{SUPPORT_EMAIL}</span>
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
};
