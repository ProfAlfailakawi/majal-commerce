import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  ChevronDown,
  CheckCircle2,
  Flame,
  Heart,
  PackageOpen,
  Infinity as InfinityIcon,
  ShoppingBag,
  Sparkles,
  Stamp,
  Star,
  Store,
  TrendingUp,
  X
} from 'lucide-react';
import { SurfaceType, Launch } from '../../types/majal';
import { arCount, AR } from '../../lib/arPlural';
import { store } from '../../lib/store';
import { useDialogBehavior } from '../../hooks/useDialogBehavior';
import { Avatar } from '../common/Avatar';
import { ProductImage } from '../common/ProductImage';
import { KuwaitiJobs } from '../jobs/KuwaitiJobs';
import { DropCheckout } from './DropCheckout';
import { MarketBook } from './MarketBook';
import { useDuoBook } from '../../hooks/useDuo';
import { LaunchCountdown } from './LaunchCountdown';
import { UpcomingDropStrip } from './UpcomingDropStrip';
import { formatKwd } from '../../lib/money';
import { commerceClient } from '../../lib/commerceClient';
import { domainClient } from '../../lib/domainClient';
import { IS_DEMO_MODE } from '../../lib/runtime';
import { DnaDraw, DnaRing } from '../dna/DnaKit';
import { publicProductImage } from '../../lib/productImage';
import { AdSlot } from '../showcase/AdSlot';
import { PhoneFold, usePhoneWidth } from '../common/PhoneFold';
import { ProductPassport } from './ProductPassport';
import { NATIVE_DROP_EVENT, NATIVE_PASSPORT_EVENT } from '../../native/nativeData';
import { tr } from '../../i18n';

interface ConsumerDashboardProps {
  onSurfaceChange: (surface: SurfaceType) => void;
}

const LAUNCHES_VISIBLE = 6;
/** One column on phones: two launches in view, the rest behind the same «عرض المزيد». */
const LAUNCHES_VISIBLE_PHONE = 2;
/** The launch chosen on the open Duo; kept for the visit so folding, unfolding and tab switches keep the place. */
const BOOK_KEY = 'majal-book-launch';
const readBookChoice = () => { try { return sessionStorage.getItem(BOOK_KEY); } catch { return null; } };

type ReviewSummary = { count: number; taste: number; keepItPercent: number };
/** One public summary request per launch, shared by every mount so leaving and returning
    before it settles still lands the result in the current instance. Real data only: a failed
    request resolves to null and the chips simply do not appear. */
const summaryPromises = new Map<string, Promise<ReviewSummary | null>>();
const loadSummary = (id: string) => {
  let pending = summaryPromises.get(id);
  if (!pending) {
    pending = domainClient.launchReviews(id)
      .then(r => ({ count: r.summary.count, taste: r.summary.taste, keepItPercent: r.summary.keepItPercent }) as ReviewSummary | null)
      .catch(() => { summaryPromises.delete(id); return null; });
    summaryPromises.set(id, pending);
  }
  return pending;
};

export const ConsumerDashboard: React.FC<ConsumerDashboardProps> = () => {
  const [, setTick] = useState(0);
  useEffect(() => store.subscribe(() => setTick(t => t + 1)), []);

  // Scheduled launches are visible before they open. Open ones lead; the soonest upcoming one
  // gets its own countdown strip, and the rest follow in the grid with a compact timer.
  const live = store.launches.filter(l => l.status === 'LIVE' || l.status === 'PERMANENT');
  const isUpcoming = (l: Launch) => Date.parse(l.startDate) > Date.now();
  const openLaunches = live.filter(l => !isUpcoming(l));
  const upcomingLaunches = live.filter(isUpcoming).sort((a, b) => Date.parse(a.startDate) - Date.parse(b.startDate));
  const launches = [...openLaunches, ...upcomingLaunches];
  const [selectedLaunch, setSelectedLaunch] = useState<Launch | null>(null);
  const [passport, setPassport] = useState<{ productId: string; launchId?: string } | null>(null);
  const [followedCreators, setFollowedCreators] = useState<string[]>([]);
  const [followMessage, setFollowMessage] = useState('');
  const [voteMessage, setVoteMessage] = useState('');
  // A refused vote (outside demo the vote needs a paid order) must not look like a success.
  const [voteOk, setVoteOk] = useState(true);
  const closeOrderModal = () => setSelectedLaunch(null);
  // تطبيق Apple: الشاشة الأصلية للسوق تطلب فتح نافذة الطلب أو جواز المنتج هنا (الدفع يبقى في الصفحة).
  // لا أثر لها في المتصفح: لا أحد يرسل هذين الحدثين.
  const launchesRef = React.useRef(launches); launchesRef.current = launches;
  useEffect(() => {
    const onDrop = (event: Event) => {
      const match = launchesRef.current.find(l => l.id === (event as CustomEvent<string>).detail);
      if (match) setSelectedLaunch(match);
    };
    const onPassport = (event: Event) => {
      const detail = (event as CustomEvent<{ productId: string; launchId?: string }>).detail;
      if (detail?.productId) setPassport({ productId: detail.productId, launchId: detail.launchId });
    };
    window.addEventListener(NATIVE_DROP_EVENT, onDrop);
    window.addEventListener(NATIVE_PASSPORT_EVENT, onPassport);
    return () => { window.removeEventListener(NATIVE_DROP_EVENT, onDrop); window.removeEventListener(NATIVE_PASSPORT_EVENT, onPassport); };
  }, []);
  // Opens the order dialog for a shared launch link once the launch is known to the store.
  const sharedLaunchId = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('drop');
  const [sharedHandled, setSharedHandled] = useState(false);
  useEffect(() => {
    if (!sharedLaunchId || sharedHandled) return;
    const match = launches.find(l => l.id === sharedLaunchId && !isUpcoming(l));
    if (!match) return;
    setSelectedLaunch(match); setSharedHandled(true);
    // Consume the link: otherwise every return to the market remounts this view, re-reads
    // `?drop=` and pops the dialog open again. `src` stays, it attributes the order.
    const url = new URL(window.location.href);
    url.searchParams.delete('drop');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  });

  // Follows are stored server-side so launch alerts reach the follower's inbox.
  useEffect(() => {
    // A visitor with no session has no follows; asking only logged a 401 on every market visit.
    if (IS_DEMO_MODE || store.activeUser.id === 'anonymous') return;
    commerceClient.follows().then(r => setFollowedCreators(r.follows.map(f => f.creatorId))).catch(() => undefined);
  }, []);
  const toggleFollow = async (creatorId: string) => {
    const following = followedCreators.includes(creatorId);
    if (IS_DEMO_MODE) {
      setFollowedCreators(prev => following ? prev.filter(id => id !== creatorId) : [...prev, creatorId]);
      return;
    }
    try {
      if (following) await commerceClient.unfollow(creatorId); else await commerceClient.follow(creatorId);
      setFollowedCreators(prev => following ? prev.filter(id => id !== creatorId) : [...prev, creatorId]);
      setFollowMessage(following ? tr('ألغيت متابعة المبدع.') : tr('تابعت المبدع — بنبلغك أول ما ينزل إطلاق جديد.'));
    } catch {
      setFollowMessage(tr('سجّل دخولك لمتابعة المبدع واستلام تنبيهات الإطلاقات.'));
    }
    window.setTimeout(() => setFollowMessage(''), 3200);
  };
  const orderDialogRef = useDialogBehavior<HTMLDivElement>(Boolean(selectedLaunch), closeOrderModal);
  const acquisitionSource = (() => {
    if (typeof window === 'undefined') return 'MAJAL' as const;
    const src = new URLSearchParams(window.location.search).get('src')?.toUpperCase();
    return src === 'CREATOR' || src === 'HOST' ? src : 'MAJAL';
  })();

  const duoBook = useDuoBook();
  const [chosenId, setChosenId] = useState<string | null>(readBookChoice);
  const chooseLaunch = (id: string) => { setChosenId(id); try { sessionStorage.setItem(BOOK_KEY, id); } catch { /* private mode */ } };
  const chosen = launches.find(l => l.id === chosenId) ?? launches[0];
  const book = duoBook && !!chosen;
  // Folding or unfolding keeps the place: the chosen launch is brought into view in whichever layout appears.
  const wasBook = React.useRef(book);
  useEffect(() => {
    if (wasBook.current === book) return;
    wasBook.current = book;
    if (!chosenId) return;
    window.requestAnimationFrame(() => {
      const kept = document.querySelector(`[${book ? 'data-book-row' : 'data-launch'}="${CSS.escape(chosenId)}"]`);
      // The kept launch may be behind «عرض المزيد» on the closed screen: open it so the place is not lost.
      kept?.closest('details')?.setAttribute('open', '');
      kept?.scrollIntoView({ block: 'nearest' });
    });
  }, [book, chosenId]);

  const launchesInView = usePhoneWidth() ? LAUNCHES_VISIBLE_PHONE : LAUNCHES_VISIBLE;

  // Server sessions do not hold reviews in the store; the public summary endpoint is the
  // real source there (the same one DropCheckout reads). Demo reads the local store instead.
  const [serverSummaries, setServerSummaries] = useState<Record<string, ReviewSummary | null>>({});
  const summaryIds = [...new Set([...launches.slice(0, LAUNCHES_VISIBLE), ...(book && chosen ? [chosen] : [])].map(l => l.id))].join(',');
  useEffect(() => {
    if (IS_DEMO_MODE || !summaryIds) return;
    let live = true;
    summaryIds.split(',').forEach(id => {
      void loadSummary(id).then(v => { if (live && v) setServerSummaries(prev => ({ ...prev, [id]: v })); });
    });
    return () => { live = false; };
  }, [summaryIds]);
  const summaryFor = (launchId: string): (ReviewSummary & { repeat: number | null }) | null => {
    if (IS_DEMO_MODE) {
      const rs = store.reviews.filter(r => r.launchId === launchId);
      if (!rs.length) return null;
      return { count: rs.length, taste: rs.reduce((sum, r) => sum + r.tasteRating, 0) / rs.length, keepItPercent: Math.round(rs.filter(r => r.keepItVote).length / rs.length * 100), repeat: Math.round(rs.filter(r => r.wouldBuyAgain).length / rs.length * 100) };
    }
    const v = serverSummaries[launchId];
    return v && v.count > 0 ? { ...v, repeat: null } : null;
  };

  const featured = launches[0];
  const featuredProduct = featured ? store.products.find(p => p.id === featured.productId) : undefined;
  const featuredCreator = featured ? store.creators.find(c => c.id === featured.creatorId) : undefined;
  const featuredHost = featured ? store.hosts.find(h => h.id === featured.hostBusinessId) : undefined;

  const featuredSummary = featured ? summaryFor(featured.id) : null;
  const metrics = {
    keep: featuredSummary ? featuredSummary.keepItPercent : null,
    repeat: featuredSummary ? featuredSummary.repeat : null,
    rating: featuredSummary ? featuredSummary.taste : null,
    // Uncapped (permanent/ongoing) launches have no "remaining" — don't paint them as sold out.
    remaining: featured && featured.quantityCapUnits ? Math.max(0, featured.quantityCapUnits - featured.unitsSold) : null as number | null
  };

  const handleKeepVote = () => {
    if (!featured) return;
    const review = store.submitReview(featured.id, 5, 4, 5, tr('أبي هذا المنتج يستمر في المنيو.'), true, tr('عميل مجال'));
    setVoteOk(Boolean(review));
    setVoteMessage(review ? tr('وصل صوتك. صار لك أثر مباشر في قرار استمرار المنتج.') : (store.lastGuardMessage || tr('تم تسجيل صوت بهذا الاسم لهذا الإطلاق مسبقًا.')));
    setTimeout(() => setVoteMessage(''), 3200);
  };

  const renderLaunchCard = (launch: (typeof launches)[number]) => {
    const product = store.products.find(p => p.id === launch.productId);
    const creator = store.creators.find(c => c.id === launch.creatorId);
    const host = store.hosts.find(h => h.id === launch.hostBusinessId);
    const capped = !!launch.quantityCapUnits;
    const progress = capped ? Math.min(100, Math.round(launch.unitsSold / launch.quantityCapUnits! * 100)) : 0;
    // Public-safe trust chips: real aggregates only, and only once at least one review exists.
    const launchSummary = summaryFor(launch.id);
    return (
      <article key={launch.id} data-launch={launch.id} className="glass-card rounded-3xl border border-white/10 overflow-hidden flex flex-col hover:-translate-y-1 transition-transform">
        <div className="relative h-40 sm:h-52">
          <ProductImage src={publicProductImage(product)} art={{ name: product?.publicName || launch.title, category: product?.category }} alt={launch.title} loading="lazy" className="w-full h-full object-cover" />
          <div className="majal-art-scrim absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-transparent" />
          <div className="absolute top-3 start-3 px-2.5 py-1 rounded-full bg-slate-950/90 border border-white/10 text-xs text-gold-300 font-black">{isUpcoming(launch) ? tr('ينفتح قريبًا') : ({ LIMITED_DROP: tr('إطلاق محدود'), TRIAL_PERIOD: tr('فترة تجريبية'), PERMANENT_MENU: tr('قائمة دائمة'), SEASONAL: tr('موسمي') } as Record<string, string>)[launch.launchType] ?? launch.launchType}</div>
          <div className="majal-art-title absolute bottom-4 start-4 end-4"><div className="text-xs text-emerald-300 font-black line-clamp-1">{creator?.displayName} × {host?.commercialName}</div><h3 className="font-black text-white mt-1 leading-snug line-clamp-2">{product?.publicName || launch.title}</h3></div>
        </div>
        <div className="p-5 flex flex-col gap-4 flex-1">
          <p className="text-xs text-slate-400 leading-6 line-clamp-2">{product?.shortDescription}</p>
          {launchSummary && launchSummary.count > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold-500/10 border border-gold-300/25 text-xs font-black text-gold-300"><Star className="w-3 h-3" aria-hidden="true" />{launchSummary.taste.toFixed(1)} <span className="font-medium text-slate-400">({arCount(launchSummary.count, AR.review)})</span></span>
              {launchSummary.keepItPercent > 0 ? <span title={tr('نسبة المقيّمين الذين يريدون إبقاء الطبق في القائمة')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/25 text-xs font-black text-emerald-300"><Heart className="w-3 h-3" aria-hidden="true" /><bdi dir="ltr">{launchSummary.keepItPercent}%</bdi> {tr('يريدون إبقاءه')}</span> : <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-bold text-slate-400">{tr('لا أصوات لإبقائه بعد')}</span>}
            </div>
          )}
          <div className="mt-auto"><div className="flex justify-between text-xs text-slate-400 mb-1"><span>{capped ? tr('تم بيع {0} من {1}', launch.unitsSold, launch.quantityCapUnits) : tr('{0} مبيعة', launch.unitsSold)}</span><span>{capped ? tr('{0}% من الكمية', progress) : tr('متاح باستمرار')}</span></div><DnaDraw draw={`consumer-sold:${launch.id}`} className="h-2 bg-white/5 rounded-full overflow-hidden" style={{ ['--draw-dur' as string]: '400ms' } as React.CSSProperties}>{capped ? <div className="h-full bg-gradient-to-l from-gold-500 to-emerald-400 rounded-full dna-draw-bar" style={{ width: `${progress}%` }} /> : <div className="h-full w-full bg-gradient-to-l from-emerald-500/30 to-emerald-400/30 rounded-full" />}</DnaDraw></div>
          <div className="flex items-center justify-between"><div><div className="text-xs text-slate-400">{isUpcoming(launch) ? tr('يفتح بعد') : tr('السعر')}</div><div className="font-black text-gold-300">{isUpcoming(launch) ? <LaunchCountdown opensAt={launch.startDate} compact onOpen={() => setTick(t => t + 1)} /> : formatKwd(launch.sellingPriceKwd)}</div></div><div className="flex items-center gap-2">{product && <button type="button" onClick={() => setPassport({ productId: product.id, launchId: launch.id })} className="mj-passport-btn" aria-label={tr('جواز المنتج: {0}', product.publicName)}><Stamp className="w-4 h-4" aria-hidden="true" /><span>{tr('الجواز')}</span></button>}<button type="button" onClick={() => setSelectedLaunch(launch)} className="px-4 py-2.5 rounded-xl bg-gold-500 hover:bg-gold-400 text-slate-950 text-sm font-black transition-colors">{isUpcoming(launch) ? tr('ذكّرني') : tr('شاهد واطلب')}</button></div></div>
        </div>
      </article>
    );
  };

  return (
    <div className={`majal-spread max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10 ${book ? 'majal-book-page' : ''}`}>
      {book ? (
        <MarketBook
          launches={launches}
          selected={chosen}
          onSelect={chooseLaunch}
          summary={summaryFor(chosen.id)}
          followed={followedCreators}
          onFollow={id => void toggleFollow(id)}
          onOrder={setSelectedLaunch}
          onPassport={(productId, launchId) => setPassport({ productId, launchId })}
          onKeepVote={chosen.id === featured?.id ? handleKeepVote : undefined}
          onOpened={() => setTick(t => t + 1)}
          messages={<>
            {followMessage && <div role="status" className="text-xs text-emerald-300 font-bold">{followMessage}</div>}
            {voteMessage && <div role="status" className={`rounded-xl p-3 text-xs font-bold border ${voteOk ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-300' : 'bg-rose-500/10 border-rose-400/20 text-rose-200'}`}>{voteMessage}</div>}
          </>}
        />
      ) : <section className="majal-leaf-opener majal-hero glass-panel rounded-[28px] p-6 md:p-10 border border-white/10 relative overflow-hidden">
        <div className="majal-glow -top-80 -end-48 w-[48rem] h-[48rem]" style={{ '--glow': 'rgba(199,165,91,0.10)' } as React.CSSProperties} />
        <div className="majal-split relative z-10 grid lg:grid-cols-[1.05fr_.95fr] gap-8 items-center">
          <div className="space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-rose-500/10 border border-rose-400/20 text-rose-300 text-xs font-black"><Flame className="w-4 h-4" /> {tr('إطلاقات مجال — منتجات تستحق التجربة')}</div>
            <h1 className="text-3xl md:text-5xl font-black leading-tight">{tr('مو مجرد طلب أكل.')}<br /><span className="text-gold-300">{tr('أنت تشارك في اكتشاف الاسم القادم.')}</span></h1>
            <p className="text-sm text-slate-400 max-w-2xl leading-7">{tr('كل منتج هنا مرّ بمبدع، منشأة مرخّصة، اختبار، اتفاق، وإطلاق. جرّبه، قيّمه، وقرر مع الجمهور هل يستحق البقاء.')}</p>

            {featuredCreator && (
              <div className="flex flex-wrap items-center gap-3 rounded-2xl p-3 bg-white/5 border border-white/10 w-full sm:w-fit">
                <Avatar name={featuredCreator.displayName} src={featuredCreator.avatarUrl} size={44} shape="squircle" />
                <div className="min-w-0 flex-1 basis-24"><div className="text-xs font-black text-slate-100">{featuredCreator.displayName}</div><div className="text-xs text-slate-400 mt-1">{featuredCreator.specialty}</div></div>
                <button
                  type="button"
                  aria-pressed={followedCreators.includes(featuredCreator.id)}
                  onClick={() => void toggleFollow(featuredCreator.id)}
                  className={`ms-auto sm:ms-3 shrink-0 whitespace-nowrap px-3 py-2 max-sm:min-h-11 rounded-xl text-xs font-black flex items-center gap-1.5 ${followedCreators.includes(featuredCreator.id) ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-400/20' : 'bg-gold-500 text-slate-950'}`}
                >
                  <Heart className="w-3.5 h-3.5" /> {followedCreators.includes(featuredCreator.id) ? tr('تتابعه') : tr('تابع المبدع')}
                </button>
              </div>
            )}
            {followMessage && <div role="status" className="text-xs text-emerald-300 font-bold">{followMessage}</div>}
          </div>

          {featured && featuredProduct && (
            <div className="rounded-[28px] overflow-hidden bg-slate-950/50 border border-white/10 shadow-2xl">
              <div className="relative h-72">
                <ProductImage src={publicProductImage(featuredProduct)} art={{ name: featuredProduct.publicName, category: featuredProduct.category }} alt={featuredProduct.publicName} fetchPriority="high" markSize={96} className="w-full h-full object-cover" />
                <div className="majal-art-scrim absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent" />
                <div className="absolute top-4 start-4 px-3 py-1.5 rounded-full bg-slate-950/90 backdrop-blur text-gold-300 border border-gold-300/20 text-xs font-black">{formatKwd(featured.sellingPriceKwd)}</div>
                <div className="majal-art-title absolute bottom-5 start-5 end-5">
                  <div className="text-xs text-emerald-300 font-black mb-1 line-clamp-1">{featuredHost?.commercialName}</div>
                  <h2 className="text-xl md:text-2xl font-black text-white leading-snug line-clamp-2">{featuredProduct.publicName}</h2>
                </div>
              </div>
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl p-3 bg-white/5"><Star className="w-4 h-4 text-gold-300 mx-auto" /><div className="text-xs font-black mt-1">{metrics.rating === null ? '—' : metrics.rating.toFixed(1)}</div><div className="text-xs text-slate-400">{tr('الطعم')}</div></div>
                  {!(featuredSummary && featuredSummary.repeat === null) && <div className="rounded-xl p-3 bg-white/5"><DnaRing className="mx-auto" value={metrics.repeat} size={44} stroke={4} tone="accent" draw={`consumer-ring-repeat:${featured.id}`} label={metrics.repeat === null ? '—' : `${metrics.repeat}%`} ariaLabel={metrics.repeat === null ? tr('يكرر: لا بيانات بعد') : tr('يكرر {0}%', metrics.repeat)} /><div className="text-xs text-slate-400">{tr('يكرر')}</div></div>}
                  <div className="rounded-xl p-3 bg-white/5"><DnaRing className="mx-auto" value={metrics.keep} size={44} stroke={4} tone="info" draw={`consumer-ring-keep:${featured.id}`} label={metrics.keep === null ? '—' : `${metrics.keep}%`} ariaLabel={metrics.keep === null ? tr('خلّوه: لا أصوات بعد') : tr('خلّوه {0}%', metrics.keep)} /><div className="text-xs text-slate-400">{tr('خلّوه')}</div></div>
                  <div className="rounded-xl p-3 bg-white/5"><PackageOpen className="w-4 h-4 text-gold-300 mx-auto" /><div className="text-xs font-black mt-1">{metrics.remaining ?? <InfinityIcon className="w-4 h-4 mx-auto" aria-hidden="true" />}</div><div className="text-xs text-slate-400">{metrics.remaining === null ? tr('بلا سقف') : tr('متبقي')}</div></div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setSelectedLaunch(featured)} className="flex-1 py-3 rounded-xl bg-gold-500 text-slate-950 text-xs font-black flex items-center justify-center gap-2"><ShoppingBag className="w-4 h-4" /> {tr('اطلب التجربة')}</button>
                  <button type="button" onClick={() => setPassport({ productId: featuredProduct.id, launchId: featured.id })} className="mj-passport-btn" aria-label={tr('جواز المنتج: {0}', featuredProduct.publicName)}><Stamp className="w-4 h-4" aria-hidden="true" /><span>{tr('الجواز')}</span></button>
                  <button type="button" onClick={handleKeepVote} className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-emerald-300 flex items-center gap-2"><Heart className="w-4 h-4" /> {tr('خلوه')}</button>
                </div>
                {voteMessage && <div role="status" className={`rounded-xl p-3 text-xs font-bold border ${voteOk ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-300' : 'bg-rose-500/10 border-rose-400/20 text-rose-200'}`}>{voteMessage}</div>}
              </div>
            </div>
          )}
          {!featured && (
            <div className="rounded-[28px] min-h-72 bg-slate-950/45 border border-dashed border-white/15 grid place-items-center p-8 text-center">
              <div className="space-y-4 max-w-sm"><div className="w-16 h-16 mx-auto rounded-3xl bg-gold-500/10 border border-gold-300/20 grid place-items-center"><PackageOpen className="w-8 h-8 text-gold-300" /></div><h2 className="text-xl font-black">{tr('الإطلاق القادم يُجهّز الآن')}</h2><p className="text-xs text-slate-400 leading-6">{tr('لا نعرض منتجات غير مكتملة. يظهر أول إطلاق هنا بعد اجتياز الاختبار والامتثال وبوابة الإطلاق.')}</p></div>
            </div>
          )}
        </div>
      </section>}

      {!book && upcomingLaunches[0] && <UpcomingDropStrip launch={upcomingLaunches[0]} onOpenLaunch={setSelectedLaunch} onOpened={() => setTick(t => t + 1)} />}

      {!book && <section className="space-y-5">
        <div className="flex items-center justify-between gap-4"><div><h2 className="text-2xl font-black">{tr('الإطلاقات الحالية')}</h2><p className="text-xs text-slate-400 mt-1">{tr('منتجات محدودة، تجريبية، موسمية أو مرشحة للدخول الدائم.')}</p></div><div className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-400 whitespace-nowrap shrink-0">{arCount(launches.length, AR.launch)}</div></div>
        <div className="grid sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {launches.slice(0, launchesInView).map(renderLaunchCard)}
          {!launches.length && <div className="md:col-span-2 lg:col-span-3 rounded-3xl p-8 border border-dashed border-white/15 bg-white/[0.02] text-center"><Sparkles className="w-7 h-7 text-gold-300 mx-auto" /><div className="font-black mt-3">{tr('لا توجد إطلاقات متاحة حاليًا')}</div><div className="text-xs text-slate-400 mt-2">{tr('لن يظهر زر الطلب قبل اكتمال الجاهزية وربط الدفع.')}</div></div>}
        </div>
        {launches.length > launchesInView && (
          <details className="group rounded-2xl border border-white/10 glass-card">
            <summary className="flex items-center gap-2 min-h-11 px-4 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-bold text-slate-200 text-sm">
              <Store className="w-4 h-4 text-gold-400" aria-hidden="true" />
              <span className="flex-1">{tr('عرض المزيد (')}{launches.length - launchesInView})</span>
              <ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="grid sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-5 p-4 pt-2">
              {launches.slice(launchesInView).map(renderLaunchCard)}
            </div>
          </details>
        )}
      </section>}

      <PhoneFold title={tr('لماذا تطلب من مجال؟')} icon={<BadgeCheck className="w-4 h-4 text-gold-400" />}><section className="majal-leaf-aside grid md:grid-cols-3 gap-4">
        {[
          { icon: <BadgeCheck className="w-5 h-5 text-emerald-300" />, title: tr('هوية المبدع ظاهرة'), text: tr('تتعرف على صاحب المنتج وقصته بدل منتج مجهول المصدر داخل المنصة.') },
          { icon: <Store className="w-5 h-5 text-sky-300" />, title: tr('منشأة مرخّصة'), text: tr('الإنتاج والبيع التجاري يتمان من خلال الشريك المرخّص.') },
          { icon: <TrendingUp className="w-5 h-5 text-gold-300" />, title: tr('صوتك له قيمة'), text: tr('التقييم وتصويت «خلوه» يساعدان في قرار استمرار المنتج فعليًا.') }
        ].map((item, idx) => <div key={idx} className="glass-card rounded-2xl p-4 sm:p-5 border border-white/10"><div className="flex items-center gap-3 sm:block"><span className="shrink-0">{item.icon}</span><h3 className="font-black sm:mt-4">{item.title}</h3></div><p className="text-xs text-slate-400 leading-6 mt-2">{item.text}</p></div>)}
      </section></PhoneFold>

      <AdSlot slot="MARKET" topic={featuredProduct?.category} className="majal-leaf-aside" />

      <KuwaitiJobs />

      {passport && <ProductPassport productId={passport.productId} launchId={passport.launchId} onClose={() => setPassport(null)} />}

      {selectedLaunch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div ref={orderDialogRef} role="dialog" aria-modal="true" aria-labelledby="consumer-order-title" className="glass-panel w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[28px] p-6 border border-white/15 shadow-2xl space-y-5 relative">
            <button type="button" aria-label={tr('إغلاق نافذة الطلب')} onClick={closeOrderModal} className="absolute top-4 end-4 p-2 rounded-full bg-white/5 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
            <div><span className="text-xs text-gold-300 font-black">{tr('إطلاق من مجال')}</span><h3 id="consumer-order-title" className="text-xl font-black mt-1">{selectedLaunch.title}</h3></div>

            <DropCheckout launch={selectedLaunch} acquisitionSource={acquisitionSource} />
          </div>
        </div>
      )}
    </div>
  );
};
