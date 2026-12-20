import React from 'react';
import { ArrowLeft, Store } from 'lucide-react';
import { MajalMark } from '../brand/MajalMark';
import { tr } from '../../i18n';

/**
 * Branded 404. The SPA shell answers every path, so an unknown address used to render the
 * home page as if it were valid. It now says plainly that the page does not exist, under the
 * gate arch, and offers the two places people usually meant.
 */
export const NotFoundPage: React.FC<{ onHome: () => void; onMarket: () => void }> = ({ onHome, onMarket }) => (
  <div className="max-w-xl mx-auto px-4 py-12 sm:py-20">
    <section className="mj-404 rounded-[28px] text-center px-6 py-10 sm:px-10 sm:py-14" aria-labelledby="nf-title">
      <div className="mj-404-arch" aria-hidden="true">
        <span className="mj-404-num"><bdi dir="ltr">404</bdi></span>
        <MajalMark size={56} />
      </div>
      <h1 id="nf-title" className="text-2xl sm:text-3xl font-black mt-8">{tr('هذا الطريق ما يوصل لمكان')}</h1>
      <p className="text-[15px] leading-8 mt-3 text-slate-300">{tr('الصفحة التي طلبتها غير موجودة أو تغيّر عنوانها. ارجع إلى البوابة، أو ادخل السوق مباشرة.')}</p>
      <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
        <button type="button" onClick={onHome} className="mj2-btn-primary">{tr('العودة إلى مجال')} <ArrowLeft className="w-4 h-4" aria-hidden="true" /></button>
        <button type="button" onClick={onMarket} className="mj2-btn-ghost mj-404-ghost"><Store className="w-4 h-4" aria-hidden="true" /> {tr('استكشف السوق')}</button>
      </div>
    </section>
  </div>
);
