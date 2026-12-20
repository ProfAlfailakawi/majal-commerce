import React from 'react';
import { Heart, ShoppingBag, Stamp, Star } from 'lucide-react';
import type { Launch } from '../../types/majal';
import { store } from '../../lib/store';
import { arCount, AR } from '../../lib/arPlural';
import { formatKwd } from '../../lib/money';
import { publicProductImage } from '../../lib/productImage';
import { ProductImage } from '../common/ProductImage';
import { LaunchCountdown } from './LaunchCountdown';
import { tr } from '../../i18n';

interface Props {
  launches: Launch[];
  selected: Launch;
  onSelect: (launchId: string) => void;
  summary: { count: number; taste: number; keepItPercent: number } | null;
  followed: string[];
  onFollow: (creatorId: string) => void;
  onOrder: (launch: Launch) => void;
  onPassport: (productId: string, launchId: string) => void;
  /** «خلّوه» is offered for the featured launch only, as on the page. */
  onKeepVote?: () => void;
  messages: React.ReactNode;
  onOpened: () => void;
}

const isUpcoming = (l: Launch) => Date.parse(l.startDate) > Date.now();

/**
 * «كتاب مفتوح»: the market on the open iPhone Duo. The right leaf is the list, the left leaf is the chosen
 * launch, and the fold is the spine between them. Presentation only: every action is the page's own.
 */
export const MarketBook: React.FC<Props> = ({ launches, selected, onSelect, summary, followed, onFollow, onOrder, onPassport, onKeepVote, messages, onOpened }) => {
  const of = (launch: Launch) => ({
    product: store.products.find(p => p.id === launch.productId),
    creator: store.creators.find(c => c.id === launch.creatorId),
    host: store.hosts.find(h => h.id === launch.hostBusinessId),
  });
  const { product, creator, host } = of(selected);
  const name = product?.publicName || selected.title;
  const capped = !!selected.quantityCapUnits;
  const progress = capped ? Math.min(100, Math.round(selected.unitsSold / selected.quantityCapUnits! * 100)) : 0;
  const following = !!creator && followed.includes(creator.id);

  return (
    <div className="majal-book">
      <section className="majal-book-list" aria-labelledby="majal-book-title">
        <div className="flex items-baseline justify-between gap-3">
          <h1 id="majal-book-title" className="text-2xl font-black">{tr('الإطلاقات الحالية')}</h1>
          <span className="text-xs text-slate-400 whitespace-nowrap">{arCount(launches.length, AR.launch)}</span>
        </div>
        <ul>
          {launches.map(launch => {
            const row = of(launch);
            return (
              <li key={launch.id}>
                <button type="button" data-book-row={launch.id} aria-current={launch.id === selected.id ? 'true' : undefined} aria-controls="majal-book-detail" onClick={() => onSelect(launch.id)} className="majal-book-row glass-card">
                  <span className="majal-book-thumb"><ProductImage src={publicProductImage(row.product)} art={{ name: row.product?.publicName || launch.title, category: row.product?.category }} alt="" loading="lazy" className="w-full h-full object-cover" /></span>
                  <span className="min-w-0 flex-1 text-start">
                    <span className="block text-sm font-black text-slate-100 leading-snug line-clamp-2">{row.product?.publicName || launch.title}</span>
                    <span className="block text-xs text-slate-400 line-clamp-1">{row.creator?.displayName} × {row.host?.commercialName}</span>
                  </span>
                  <span className="shrink-0 text-xs font-black text-gold-300">{isUpcoming(launch) ? tr('ينفتح قريبًا') : formatKwd(launch.sellingPriceKwd)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <article id="majal-book-detail" key={selected.id} className="majal-book-detail glass-panel" aria-label={tr('تفاصيل: {0}', name)}>
        <div className="majal-book-art"><ProductImage src={publicProductImage(product)} art={{ name, category: product?.category }} alt={name} markSize={72} className="w-full h-full object-cover" /></div>
        <div className="p-4 space-y-3">
          <div>
            <div className="text-xs text-emerald-300 font-black">{creator?.displayName} × {host?.commercialName}</div>
            <h2 className="text-xl font-black leading-snug">{name}</h2>
          </div>
          {product?.shortDescription && <p className="text-sm text-slate-400 leading-7">{product.shortDescription}</p>}
          {summary && summary.count > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-black">
              <span className="inline-flex items-center gap-1 text-gold-300"><Star className="w-3.5 h-3.5" aria-hidden="true" />{summary.taste.toFixed(1)} <span className="font-medium text-slate-400">({arCount(summary.count, AR.review)})</span></span>
              {summary.keepItPercent > 0 && <span className="inline-flex items-center gap-1 text-emerald-300"><Heart className="w-3.5 h-3.5" aria-hidden="true" /><bdi dir="ltr">{summary.keepItPercent}%</bdi> {tr('يريدون إبقاءه')}</span>}
            </div>
          )}
          <div className="flex items-end justify-between gap-3">
            <div><div className="text-xs text-slate-400">{isUpcoming(selected) ? tr('يفتح بعد') : tr('السعر')}</div><div className="text-lg font-black text-gold-300">{isUpcoming(selected) ? <LaunchCountdown opensAt={selected.startDate} compact onOpen={onOpened} /> : formatKwd(selected.sellingPriceKwd)}</div></div>
            <div className="text-xs text-slate-400 text-end">{capped ? tr('تم بيع {0} من {1}', selected.unitsSold, selected.quantityCapUnits) : tr('{0} مبيعة', selected.unitsSold)}</div>
          </div>
          {capped && <div className="h-2 rounded-full bg-white/5 overflow-hidden"><div className="h-full rounded-full bg-gradient-to-l from-gold-500 to-emerald-400" style={{ width: `${progress}%` }} /></div>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onOrder(selected)} className="flex-1 min-w-36 min-h-12 rounded-xl bg-gold-500 hover:bg-gold-400 text-slate-950 text-sm font-black flex items-center justify-center gap-2"><ShoppingBag className="w-4 h-4" aria-hidden="true" />{isUpcoming(selected) ? tr('ذكّرني') : tr('اطلب التجربة')}</button>
            {product && <button type="button" onClick={() => onPassport(product.id, selected.id)} className="mj-passport-btn min-h-12" aria-label={tr('جواز المنتج: {0}', product.publicName)}><Stamp className="w-4 h-4" aria-hidden="true" /><span>{tr('الجواز')}</span></button>}
            {onKeepVote && <button type="button" onClick={onKeepVote} className="min-h-12 px-4 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-emerald-300 flex items-center gap-2"><Heart className="w-4 h-4" aria-hidden="true" />{tr('خلوه')}</button>}
          </div>
          {creator && (
            <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-3">
              <div className="min-w-0"><div className="text-xs font-black text-slate-100">{creator.displayName}</div><div className="text-xs text-slate-400">{creator.specialty}</div></div>
              <button type="button" aria-pressed={following} onClick={() => onFollow(creator.id)} className={`shrink-0 min-h-11 px-3 rounded-xl text-xs font-black flex items-center gap-1.5 ${following ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/20' : 'bg-white/5 border border-white/10 text-slate-100'}`}><Heart className="w-3.5 h-3.5" aria-hidden="true" />{following ? tr('تتابعه') : tr('تابع المبدع')}</button>
            </div>
          )}
          {messages}
        </div>
      </article>
    </div>
  );
};
