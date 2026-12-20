import React from 'react';
import { Factory, Lightbulb, MapPin, ShieldCheck, Store, FlaskConical, PenLine, X } from 'lucide-react';
import { store } from '../../lib/store';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { publicProductImage } from '../../lib/productImage';
import { ProductImage } from '../common/ProductImage';
import { MajalMark } from '../brand/MajalMark';
import { tr, LOCALE } from '../../i18n';

/**
 * «جواز المنتج» — the product passport.
 *
 * Every product in MAJAL travels the same road: an idea from a creator, protected and
 * reviewed, taken in by a licensed facility, tested in its kitchen, agreed in a signed
 * contract, then put on the shelf. The passport tells that road for one product, as
 * stamps along the brand's gate arch: who made it, where, and when each border was crossed.
 *
 * Read-only and public-safe: it shows names, areas and dates the market already shows
 * (creator, facility, launch) and never recipe contents, costs or contract terms.
 * Every stamp is derived from the live store, so a stamp only appears once it is earned.
 */
const fmt = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' });
const dateOf = (iso?: string) => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? fmt.format(t) : null;
};

const HOST_TYPE: Record<string, string> = {
  RESTAURANT: tr('مطعم'), BAKERY: tr('مخبز'), CENTRAL_KITCHEN: tr('مطبخ مركزي'), CAFE: tr('مقهى'), FACTORY: tr('مصنع أغذية')
};

interface Stamp {
  key: string;
  title: string;
  where: string;
  date: string | null;
  icon: React.ReactNode;
}

export const ProductPassport: React.FC<{ productId: string; launchId?: string; onClose: () => void }> = ({ productId, launchId, onClose }) => {
  const ref = useDialogBehavior<HTMLDivElement>(true, onClose);
  const product = store.products.find(p => p.id === productId);
  if (!product) return null;
  const creator = store.creators.find(c => c.id === product.creatorId);
  const launch = (launchId && store.launches.find(l => l.id === launchId)) || store.launches.find(l => l.productId === productId);
  const collab = (launch && store.collaborations.find(c => c.id === launch.collaborationId)) || store.collaborations.find(c => c.productId === productId);
  const host = store.hosts.find(h => h.id === (launch?.hostBusinessId ?? collab?.hostBusinessId));
  const batches = collab ? store.labBatches.filter(b => b.collaborationId === collab.id).sort((a, b) => Date.parse(a.batchDate) - Date.parse(b.batchDate)) : [];
  const tasting = collab ? store.tastings.find(t => t.collaborationId === collab.id && t.status === 'COMPLETED') : undefined;
  const contract = collab?.contract ?? (collab ? store.contracts.find(c => c.collaborationId === collab.id) : undefined);
  const signedAt = contract?.status === 'FULLY_SIGNED' ? (contract.hostSignedAt ?? contract.creatorSignedAt ?? contract.createdAt) : undefined;
  const branchAreas = host && launch ? host.branches.filter(b => launch.branches.includes(b.id)).map(b => b.area) : [];
  const launchOpen = launch && Date.parse(launch.startDate) <= Date.now() ? launch.startDate : undefined;

  const stamps: Stamp[] = [
    { key: 'idea', title: tr('الفكرة'), where: creator ? `${creator.displayName} · ${creator.region}` : tr('مبدع من مجال'), date: dateOf(product.createdAt), icon: <Lightbulb className="w-4 h-4" aria-hidden="true" /> },
    { key: 'review', title: tr('الحماية والمراجعة'), where: tr('وصفة محفوظة — الإصدار {0}', product.currentRecipeVersion), date: product.approvalStatus === 'REJECTED' ? null : dateOf(product.createdAt), icon: <ShieldCheck className="w-4 h-4" aria-hidden="true" /> },
    { key: 'maker', title: tr('الصانع'), where: host ? `${host.commercialName} · ${HOST_TYPE[host.businessType] ?? tr('منشأة مرخّصة')}` : tr('بانتظار منشأة مرخّصة'), date: dateOf(collab?.createdAt), icon: <Factory className="w-4 h-4" aria-hidden="true" /> },
    { key: 'lab', title: tr('المختبر والتذوق'), where: tasting ? tr('تذوق {0} · {1} / 10', tasting.isBlindMode ? tr('أعمى') : tr('مفتوح'), tasting.aggregateOverallScore.toFixed(1)) : batches.length ? tr('{0} دفعة تجريبية', batches.length) : tr('لم تبدأ التجارب بعد'), date: dateOf(tasting?.date ?? batches[0]?.batchDate), icon: <FlaskConical className="w-4 h-4" aria-hidden="true" /> },
    { key: 'deal', title: tr('الاتفاق'), where: signedAt ? tr('عقد موقّع من الطرفين') : tr('قيد التفاوض'), date: dateOf(signedAt), icon: <PenLine className="w-4 h-4" aria-hidden="true" /> },
    { key: 'shelf', title: tr('الرف'), where: branchAreas.length ? tr('متاح في {0}', branchAreas.join(tr('، '))) : launch ? tr('إطلاق مجدول') : tr('لم يُطلق بعد'), date: dateOf(launchOpen), icon: <Store className="w-4 h-4" aria-hidden="true" /> }
  ];
  const earned = stamps.filter(s => s.date).length;
  const passportNo = `MJ-${product.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase()}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-md" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="passport-title" className="mj-passport w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[28px] sm:rounded-[28px] relative">
        <button type="button" onClick={onClose} aria-label={tr('إغلاق جواز المنتج')} className="absolute top-3 end-3 z-10 grid place-items-center w-11 h-11 rounded-full mj-passport-close"><X className="w-5 h-5" aria-hidden="true" /></button>

        <header className="mj-passport-cover">
          <div className="mj-passport-arch">
            <ProductImage src={publicProductImage(product)} art={{ name: product.publicName, category: product.category }} alt={product.publicName} className="w-full h-full object-cover" />
          </div>
          <div className="mj-passport-eyebrow"><MajalMark size={18} /> <span>{tr('جواز المنتج')}</span> <bdi dir="ltr" className="mj-passport-no">{passportNo}</bdi></div>
          <h2 id="passport-title" className="mj-passport-title">{product.publicName}</h2>
          <p className="mj-passport-sub">{product.shortDescription}</p>
        </header>

        <section aria-labelledby="passport-maker" className="mj-passport-maker">
          <h3 id="passport-maker" className="sr-only">{tr('من صنعه وأين')}</h3>
          <div><span>{tr('صاحب الفكرة')}</span><b>{creator?.displayName ?? '—'}</b><small>{creator?.specialty}</small></div>
          <div><span>{tr('الصانع المرخّص')}</span><b>{host?.commercialName ?? '—'}</b><small className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" aria-hidden="true" />{host?.branches[0]?.area ?? tr('الكويت')}</small></div>
        </section>

        <section aria-labelledby="passport-journey" className="mj-passport-journey">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="passport-journey" className="mj-passport-h3">{tr('رحلته من الفكرة إلى الرف')}</h3>
            <span className="mj-passport-count"><bdi dir="ltr">{earned}/{stamps.length}</bdi> {tr('أختام')}</span>
          </div>
          <ol className="mj-passport-stamps">
            {stamps.map((s, i) => (
              <li key={s.key} className={s.date ? 'is-earned' : 'is-pending'} style={{ ['--i' as string]: i } as React.CSSProperties}>
                <span className="mj-stamp" aria-hidden="true">{s.icon}</span>
                <div className="min-w-0">
                  <b>{s.title}</b>
                  <span>{s.where}</span>
                </div>
                <em>{s.date ?? tr('في الطريق')}</em>
              </li>
            ))}
          </ol>
          <p className="mj-passport-note">{tr('الأختام تُستخرج من سجل المنصة نفسه: لا يظهر ختم قبل أن تكتمل مرحلته. تفاصيل الوصفة والتكلفة والعقد تبقى سرّية.')}</p>
        </section>
      </div>
    </div>
  );
};
