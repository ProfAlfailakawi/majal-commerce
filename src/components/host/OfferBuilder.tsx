import React, { useState } from 'react';
import { Send, FileText, CheckCircle2, DollarSign, Calculator } from 'lucide-react';
import { store } from '../../lib/store';
import { Collaboration } from '../../types/majal';
import { tr } from '../../i18n';

interface OfferBuilderProps {
  collaboration: Collaboration;
}

export const OfferBuilder: React.FC<OfferBuilderProps> = ({ collaboration }) => {
  const currentOffer = collaboration.currentOffer;

  const [sellingPriceKwd, setSellingPriceKwd] = useState<number>(currentOffer?.sellingPriceKwd || 8.500);
  const [royaltyRatePercent, setRoyaltyRatePercent] = useState<number>(currentOffer?.creatorRoyaltyRatePercent || 13.0);
  const [termMonths, setTermMonths] = useState<number>(currentOffer?.termMonths || 12);
  const [minUnits, setMinUnits] = useState<number>(currentOffer?.minimumCommitmentUnits || 500);
  const [notes, setNotes] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const platformFeePercent = store.policy.platformFeePercent;
  const hostSharePercent = 100 - royaltyRatePercent - platformFeePercent;
  const isValid = sellingPriceKwd > 0 && royaltyRatePercent >= 0 && royaltyRatePercent <= 80 && termMonths >= 1 && termMonths <= 60 && minUnits >= 0 && hostSharePercent > 0;

  const handleSendOffer = async () => {
    const result = await Promise.resolve(store.sendOffer(collaboration.id, 'HOST', {
      sellingPriceKwd,
      creatorRoyaltyModel: 'PERCENTAGE',
      creatorRoyaltyRatePercent: royaltyRatePercent,
      fixedAmountPerUnitKwd: 0,
      platformFeePercent,
      termMonths,
      exclusivityType: 'EXCLUSIVE',
      territory: tr('دولة الكويت'),
      channels: ['DINE_IN', 'PICKUP', 'DELIVERY', 'RETAIL'],
      minimumCommitmentUnits: minUnits,
      notes: notes || tr('عرض شراكة تجارية مسجل داخل مجال مع التزام أدنى بحجم الإنتاج')
    }));
    setNotice(result ? tr('تم إرسال العرض وتسجيل نسخة جديدة في سجل التفاوض.') : tr('تعذر إرسال العرض. راجع القيم والصلاحيات.'));
    if (result) setNotes('');
    setTimeout(() => setNotice(null), 3500);
  };

  return (
    <div className="glass-panel rounded-2xl border border-white/10 p-6 space-y-6 text-slate-100">
      
      <div className="border-b border-white/10 pb-4">
        <h3 className="text-lg font-black text-slate-100 flex items-center gap-2">
          <FileText className="w-5 h-5 text-gold-400" />
          <span>{tr('منشئ ومعد العروض التجارية الهيكلية')}</span>
        </h3>
        <p className="text-xs text-slate-400">{tr('تحديد بنود الشراكة المالية، السعر، النسبة، التزامات الإنتاج، والنطاق الحصري')}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div>
          <label className="block text-slate-300 font-bold mb-1">{tr('سعر البيع الافتراضي للجمهور (د.ك):')}</label>
          <input
            type="number"
            step="0.25"
            min="0.25"
            value={sellingPriceKwd}
            onChange={(e) => setSellingPriceKwd(parseFloat(e.target.value) || 0)}
            className="w-full glass-input rounded-xl p-2.5 text-gold-400 font-bold"
          />
        </div>

        <div>
          <label className="block text-slate-300 font-bold mb-1">{tr('نسبة حقوق المبدع (%):')}</label>
          <input
            type="number"
            step="0.5"
            min="0"
            max="80"
            value={royaltyRatePercent}
            onChange={(e) => setRoyaltyRatePercent(parseFloat(e.target.value) || 0)}
            className="w-full glass-input rounded-xl p-2.5 text-gold-300 font-bold"
          />
        </div>

        <div>
          <label className="block text-slate-300 font-bold mb-1">{tr('مدة العقد الحصري (أشهر):')}</label>
          <input
            type="number"
            min="1"
            max="60"
            value={termMonths}
            onChange={(e) => setTermMonths(parseInt(e.target.value) || 12)}
            className="w-full glass-input rounded-xl p-2.5 text-slate-100 font-bold"
          />
        </div>

        <div>
          <label className="block text-slate-300 font-bold mb-1">{tr('الحد الأدنى الملتزم به (قطعة):')}</label>
          <input
            type="number"
            min="0"
            value={minUnits}
            onChange={(e) => setMinUnits(parseInt(e.target.value) || 500)}
            className="w-full glass-input rounded-xl p-2.5 text-slate-100 font-bold"
          />
        </div>
      </div>

      <div>
        <label className="block text-slate-300 font-bold mb-1 text-xs">{tr('ملاحظات وشروط إضافية للعرض:')}</label>
        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={tr('شروط التسويق المشترك، التغطية الإعلامية، مواعيد التوريد...')} aria-label={tr('ملاحظات وشروط إضافية للعرض')}
          className="w-full glass-input rounded-xl p-2.5 text-slate-100 text-xs resize-none"
        />
      </div>

      {notice && <div className={`rounded-xl px-4 py-3 text-xs font-bold border ${notice.startsWith('تم') ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20' : 'bg-rose-500/10 text-rose-300 border-rose-400/20'}`}>{notice}</div>}

      <div className="grid grid-cols-3 gap-3 text-center text-xs">
        <div className="rounded-xl p-3 bg-white/5 border border-white/10"><span className="block text-slate-400">{tr('المبدع')}</span><strong className="text-gold-300">{royaltyRatePercent.toFixed(1)}%</strong></div>
        <div className="rounded-xl p-3 bg-white/5 border border-white/10"><span className="block text-slate-400">{tr('مجال')}</span><strong className="text-sky-300">{platformFeePercent.toFixed(1)}%</strong></div>
        <div className="rounded-xl p-3 bg-white/5 border border-white/10"><span className="block text-slate-400">{tr('المنشأة قبل تكاليفها')}</span><strong className={hostSharePercent > 0 ? 'text-emerald-300' : 'text-rose-300'}>{hostSharePercent.toFixed(1)}%</strong></div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <div className="text-xs text-slate-400 font-mono">{tr('مستحق المبدع للقطعة:')} <strong className="text-gold-400">{(sellingPriceKwd * (royaltyRatePercent / 100)).toFixed(3)} {tr('د.ك')}</strong>
        </div>

        <button
          onClick={handleSendOffer}
          disabled={!isValid}
          className="px-6 py-2.5 bg-gold-500 hover:bg-gold-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black rounded-xl text-xs transition-colors flex items-center gap-1.5 max-sm:w-full max-sm:justify-center shadow-lg"
        >
          <Send className="w-4 h-4" />
          <span>{tr('إرسال العرض التجاري للمبدع')}</span>
        </button>
      </div>

    </div>
  );
};
