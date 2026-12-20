/**
 * Demo showcase: businesses for sale and sponsor campaigns, kept in the tab's
 * sessionStorage like the rest of the demo so an approval made as admin is visible to the
 * public gate straight away. Every company, person and number here is invented.
 */
import type { AdCampaign, AdSlot, AdVariants, BusinessListing, DirectorySupplier, PublicAd } from '../types/majal';
import { abVerdict } from '../lib/abTest';
import { tr } from '../i18n';

export const DEMO_SHOWCASE_STORAGE_KEY = 'majal_demo_showcase_v6';

/** Demo-only bookkeeping for the A/B test of one campaign. */
interface DemoTest { bHeadline: string; bTagline: string; A: { impressions: number; clicks: number }; B: { impressions: number; clicks: number } }
interface DemoShowcaseState { tests?: Record<string, DemoTest>; listings: BusinessListing[]; campaigns: AdCampaign[]; suppliers: DirectorySupplier[] }

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const dayFrom = (offset: number) => new Date(Date.now() + 3 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);

export function buildDemoShowcase(): DemoShowcaseState {
  const l = (id: string, title: string, sector: BusinessListing['sector'], city: string, summary: string, highlights: string[], includes: string[], askingPriceKwd: number | null, revenueBand: string, yearsOperating: number | null, reason: string, status: BusinessListing['status'], age: number, contactPublic = true, adminNote?: string): BusinessListing => ({
    id, title, sector, city, summary, highlights, includes, askingPriceKwd, revenueBand, yearsOperating, reason, contactPublic,
    contactPhone: '+96550001234', sellerName: tr('بائع تجريبي'), status, submittedAt: ago(age), adminNote
  });
  const c = (id: string, company: string, headline: string, tagline: string, slot: AdSlot, accent: PublicAd['accent'], icon: string, status: AdCampaign['status'], impressions: number, clicks: number, startsOn: string | null = null, endsOn: string | null = null, audiences: string[] = [], topics: string[] = []): AdCampaign => ({
    id, company, headline, tagline, slot, accent, icon, linkUrl: 'https://example.com/demo', status, startsOn, endsOn, createdAt: ago(10), impressions, clicks, contactPhone: '+96550002222', audiences, topics,
    hasImage: ['ad_demo_1', 'ad_demo_2', 'ad_demo_3', 'ad_demo_4'].includes(id),
    billing: status === 'APPROVED' ? 'PAID' : 'UNSET', priceKwd: status === 'APPROVED' ? (slot === 'SPONSOR' ? 400 : slot === 'MARKET' ? 250 : 150) : null, paidAt: status === 'APPROVED' ? ago(9) : null
  });
  const d = (id: string, name: string, category: DirectorySupplier['category'], region: string, description: string, products: string[], minOrder: string, delivers: boolean, status: DirectorySupplier['status'], age: number, contactPublic = true): DirectorySupplier => ({
    id, name, category, region, description, products, minOrder, delivers, contactPublic, contactPhone: '+96560001234', contactName: tr('مسؤول تجريبي'), status, submittedAt: ago(age)
  });
  return {
    tests: { ad_demo_2: { bHeadline: tr('ابدأ قبول الدفع الإلكتروني اليوم'), bTagline: tr('تفعيل خلال 24 ساعة'), A: { impressions: 1840, clicks: 61 }, B: { impressions: 1795, clicks: 104 } } },
    suppliers: [
      d('sdir_demo_1', tr('الندى للتغليف الغذائي'), 'PACKAGING', tr('الري'), tr('علب وأكياس وأغطية للأغذية بكميات صغيرة للمشاريع الناشئة وطباعة اسم المشروع.'), [tr('علب كرتون'), tr('أكياس ورقية'), tr('أغطية')], tr('200 قطعة'), true, 'APPROVED', 5),
      d('sdir_demo_2', tr('بهارات الديرة'), 'SPICES', tr('المباركية'), tr('بهارات مطحونة طازجة وخلطات كويتية جاهزة بشهادة مصدر لكل دفعة.'), [tr('هيل'), tr('زعفران'), tr('خلطة مجبوس')], tr('1 كغ'), true, 'APPROVED', 7),
      d('sdir_demo_3', tr('مزرعة الوفرة'), 'PRODUCE', tr('الوفرة'), tr('خضار وأعشاب طازجة تُقطف يوم التوريد وتصل مبرّدة للمطابخ والمخابز.'), [tr('أعشاب'), tr('خضار ورقية'), tr('طماطم')], tr('10 كغ'), true, 'APPROVED', 9),
      d('sdir_demo_4', tr('مطبعة الرقعي للملصقات'), 'PRINTING', tr('حولي'), tr('ملصقات منتجات وبطاقات شكر وقوائم بجودة عالية وتسليم سريع.'), [tr('ملصقات'), tr('بطاقات'), tr('قوائم')], tr('100 قطعة'), false, 'APPROVED', 11),
      d('sdir_demo_5', tr('لحوم الخليج الطازجة'), 'MEAT', tr('الشويخ'), tr('دجاج ولحوم مبرّدة مرخّصة مع سلسلة تبريد موثقة وتقطيع حسب الطلب.'), [tr('دجاج'), tr('لحم غنم'), tr('لحم بقر')], tr('5 كغ'), true, 'APPROVED', 14),
      d('sdir_demo_6', tr('مخزن الطحين الأول'), 'INGREDIENTS', tr('الجهراء'), tr('طحين وسكر وسمن وزيوت بالجملة والتجزئة بأسعار ثابتة للمخابز.'), [tr('طحين'), tr('سكر'), tr('سمن'), tr('زيت')], tr('25 كغ'), true, 'APPROVED', 16),
      d('sdir_demo_7', tr('معدات المطبخ المركزي'), 'EQUIPMENT', tr('الشويخ الصناعية'), tr('أفران وعجانات وأدوات استانلس للمطابخ والمخابز مع صيانة.'), [tr('أفران'), tr('عجانات'), tr('أدوات')], tr('حسب الطلب'), false, 'APPROVED', 20),
      d('sdir_demo_8', tr('توصيلة للمطابخ'), 'DELIVERY', tr('الكويت'), tr('مناديب بسيارات مبرّدة لتوصيل طلبات المشاريع الغذائية في كل المناطق.'), [tr('توصيل مبرّد'), tr('توصيل سريع')], tr('توصيلة واحدة'), true, 'APPROVED', 23),
      d('sdir_demo_9', tr('ورق وعلب الرميثية'), 'PACKAGING', tr('الرميثية'), tr('علب هدايا وتغليف حلويات. بانتظار مراجعة الإدارة.'), [tr('علب هدايا')], tr('50 قطعة'), false, 'PENDING_REVIEW', 1),
    ],
    listings: [
      l('biz_demo_1', tr('مقهى مختص في حولي — جاهز للتشغيل'), 'CAFE', tr('حولي'), tr('مقهى بتصميم عصري وعقد إيجار ساري وقاعدة زبائن ثابتة، يشمل معدات التحميص والتحضير.'), [tr('زبائن ثابتون'), tr('موقع على شارع رئيسي'), tr('فريق مدرّب')], [tr('معدات كاملة'), tr('العلامة التجارية'), tr('حسابات التواصل')], 38000, tr('4–6 آلاف د.ك شهريًا'), 3, tr('انتقال المالك للعمل خارج الكويت'), 'APPROVED', 6),
      l('biz_demo_2', tr('مطبخ سحابي للوجبات البيتية'), 'CLOUD_KITCHEN', tr('الفروانية'), tr('مطبخ توصيل فقط على ثلاث منصات، بوصفات معتمدة وتدفق طلبات يومي.'), [tr('3 منصات توصيل'), tr('وصفات موثقة'), tr('بلا إيجار صالة')], [tr('وصفات'), tr('حسابات المنصات'), tr('معدات المطبخ')], 22000, tr('3–4 آلاف د.ك شهريًا'), 2, tr('التفرغ لمشروع آخر'), 'APPROVED', 9),
      l('biz_demo_3', tr('مخبز حرفي بعلامة معروفة'), 'BAKERY', tr('السالمية'), tr('مخبز صغير بمنتجات صباحية مطلوبة وعقود توريد مع ثلاثة مقاهٍ.'), [tr('عقود توريد'), tr('منتجات موسمية')], [tr('فرن ومعدات'), tr('العلامة التجارية'), tr('عقود التوريد')], 27500, tr('5–7 آلاف د.ك شهريًا'), 5, tr('تقاعد المؤسس'), 'APPROVED', 12),
      l('biz_demo_4', tr('متجر إلكتروني للهدايا والتغليف'), 'ONLINE_STORE', tr('الكويت'), tr('متجر على الإنترنت بمنتجات هدايا مخصصة وقائمة عملاء بريدية نشطة.'), [tr('قائمة عملاء'), tr('مخزون جاهز')], [tr('الدومين والمتجر'), tr('المخزون'), tr('حسابات الإعلانات')], 9500, tr('2 آلاف د.ك شهريًا'), 2, tr('قلة الوقت لإدارته'), 'APPROVED', 15, false),
      l('biz_demo_5', tr('صالون نسائي بعقد ممتد'), 'SALON', tr('الجهراء'), tr('صالون مجهز بالكامل بعقد إيجار حتى 2029 وقاعدة عميلات منتظمة.'), [tr('عقد حتى 2029'), tr('مجهز بالكامل')], [tr('التجهيزات'), tr('قاعدة العميلات')], 18000, tr('3 آلاف د.ك شهريًا'), 4, tr('سفر العائلة'), 'APPROVED', 18),
      l('biz_demo_6', tr('ورشة تصنيع صلصات وتتبيلات'), 'PRODUCTION', tr('الشويخ الصناعية'), tr('خط إنتاج صغير مرخّص لصلصات وتتبيلات يورّد لمطاعم محلية.'), [tr('ترخيص ساري'), tr('عملاء مطاعم')], [tr('خط الإنتاج'), tr('التراخيص'), tr('وصفات')], 45000, tr('7–9 آلاف د.ك شهريًا'), 6, tr('توسّع يحتاج شريكًا'), 'APPROVED', 21),
      l('biz_demo_7', tr('كافيه صغير في السالمية'), 'CAFE', tr('السالمية'), tr('كافيه بمساحة جلوس خارجية وإيجار مناسب. بانتظار مراجعة الإدارة.'), [tr('جلسة خارجية')], [tr('المعدات')], 15000, '', 1, tr('تغيّر الاهتمامات'), 'PENDING_REVIEW', 1),
    ],
    campaigns: [
      c('ad_demo_1', tr('الخليج للتغليف'), tr('علب أنيقة لمنتجك الغذائي'), tr('تغليف مخصص بكميات صغيرة للمشاريع الناشئة'), 'SPONSOR', 'gold', 'package', 'APPROVED', 4210, 188, dayFrom(-20), dayFrom(40)),
      c('ad_demo_2', tr('دفعتي'), tr('اقبل الدفع الإلكتروني في دقائق'), tr('حلول دفع لأصحاب المشاريع الصغيرة'), 'MARKET', 'sky', 'credit-card', 'APPROVED', 3120, 96, dayFrom(-12), dayFrom(30), ['VISITOR', 'HOST', 'CREATOR']),
      c('ad_demo_3', tr('توصيلة'), tr('توصيل سريع لطلبات مشروعك'), tr('مناديب موثوقون في كل مناطق الكويت'), 'MARKET', 'emerald', 'truck', 'APPROVED', 2740, 131, dayFrom(-8), dayFrom(50)),
      c('ad_demo_4', tr('مطبعة الرقعي'), tr('ملصقات ومطبوعات بجودة عالية'), tr('ملصقات منتجات وبطاقات شكر'), 'PORTAL', 'rose', 'printer', 'APPROVED', 1480, 52, dayFrom(-3), dayFrom(60), ['CREATOR', 'HOST']),
      c('ad_demo_5', tr('بهارات المباركية'), tr('بهارات طازجة لمطبخك'), tr('هيل وزعفران بشهادة مصدر'), 'PORTAL', 'violet', 'leaf', 'APPROVED', 1190, 47, dayFrom(-1), dayFrom(25)),
      c('ad_demo_6', tr('ستوديو لقطة'), tr('تصوير منتجات يبيع'), tr('جلسات تصوير للمشاريع الغذائية'), 'MARKET', 'gold', 'sparkles', 'PENDING_REVIEW', 0, 0),
    ],
  };
}

function load(): DemoShowcaseState {
  try {
    const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(DEMO_SHOWCASE_STORAGE_KEY) : null;
    if (raw) return JSON.parse(raw) as DemoShowcaseState;
  } catch { /* fresh seed */ }
  return buildDemoShowcase();
}
let state: DemoShowcaseState | null = null;
const current = () => (state ??= load());
const commit = () => { try { window.sessionStorage.setItem(DEMO_SHOWCASE_STORAGE_KEY, JSON.stringify(current())); } catch { /* demo only */ } };
const delay = <T>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(JSON.parse(JSON.stringify(value)) as T), 100));
const today = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
const live = (ad: AdCampaign) => ad.status === 'APPROVED' && (!ad.startsOn || ad.startsOn <= today()) && (!ad.endsOn || ad.endsOn >= today());
export const SLOT_CAPACITY: Record<AdSlot, number> = { SPONSOR: 1, MARKET: 3, PORTAL: 3 };

/** Same phase rules as the server so the demo admin shows ending-soon and ended campaigns. */
const withPhase = (c: AdCampaign): AdCampaign => {
  const t = today();
  const phase = c.status === 'PENDING_REVIEW' ? 'pending' : c.status !== 'APPROVED' ? 'inactive' : c.endsOn && c.endsOn < t ? 'ended' : c.startsOn && c.startsOn > t ? 'scheduled' : 'live';
  const daysLeft = c.endsOn ? Math.round((Date.parse(`${c.endsOn}T00:00:00Z`) - Date.parse(`${t}T00:00:00Z`)) / 86_400_000) : null;
  return { ...c, phase, daysLeft };
};

const withVariants = (c: AdCampaign): AdCampaign => {
  const t = current().tests?.[c.id];
  if (!t) return c;
  const variants: AdVariants = { headlineA: c.headline, taglineA: c.tagline, headlineB: t.bHeadline, taglineB: t.bTagline, A: t.A, B: t.B, verdict: abVerdict(t.A, t.B) };
  return { ...c, variants };
};

export const demoShowcase = {
  businesses() {
    return delay({ listings: current().listings.filter(x => x.status === 'APPROVED').map(x => ({ ...x, sellerName: undefined, adminNote: undefined, contactPhone: x.contactPublic ? x.contactPhone : undefined })) });
  },
  submitBusiness(input: Partial<BusinessListing> & { sellerName: string; contactPhone: string }) {
    const at = new Date().toISOString();
    current().listings.unshift({
      id: `biz_demo_${Date.now()}`, title: input.title || '', sector: input.sector || 'OTHER', city: input.city || '', summary: input.summary || '',
      highlights: input.highlights || [], includes: input.includes || [], askingPriceKwd: input.askingPriceKwd ?? null, revenueBand: input.revenueBand || '',
      yearsOperating: input.yearsOperating ?? null, reason: input.reason || '', contactPublic: !!input.contactPublic, contactPhone: input.contactPhone,
      sellerName: input.sellerName, status: 'PENDING_REVIEW', submittedAt: at,
    });
    commit();
    return delay({ id: 'demo', reportToken: 'demo-report-token-not-real', message: tr('وصل طلبك. لن يظهر للجمهور قبل مراجعة الإدارة، وهي خدمة مجانية.') });
  },
  serve(slot: AdSlot, audience = 'VISITOR', topic?: string) {
    const tier = (a: AdCampaign) => (!topic || !a.topics?.length ? 1 : a.topics.includes(topic) ? 0 : 2);
    const fit = current().campaigns.filter(a => a.slot === slot && live(a) && (!a.audiences?.length || a.audiences.includes(audience))).sort((a, b) => tier(a) - tier(b) || a.impressions - b.impressions);
    const tests = current().tests ?? {};
    return delay({ ads: fit.slice(0, SLOT_CAPACITY[slot]).map(({ id, company, headline, tagline, slot: s, accent, icon, hasImage }) => {
      const t = tests[id];
      const variant = t ? (Math.random() < 0.5 ? 'A' as const : 'B' as const) : undefined;
      return { id, company, headline: variant === 'B' ? t.bHeadline : headline, tagline: variant === 'B' ? t.bTagline : tagline, slot: s, accent, icon, hasImage, ...(variant ? { variant } : {}) };
    }) });
  },
  event(id: string, type: 'impression' | 'click', variant?: 'A' | 'B') {
    const ad = current().campaigns.find(a => a.id === id);
    if (ad && live(ad)) {
      if (type === 'click') ad.clicks += 1; else ad.impressions += 1;
      const t = current().tests?.[id];
      if (t && variant) t[variant][type === 'click' ? 'clicks' : 'impressions'] += 1;
      commit();
    }
  },
  requestAd(input: { company: string; headline: string; tagline?: string; linkUrl: string; contactPhone: string; slot?: AdSlot; accent?: string; icon?: string; audiences?: string[]; topics?: string[] }) {
    current().campaigns.unshift({ id: `ad_demo_${Date.now()}`, company: input.company, headline: input.headline, tagline: input.tagline || '', slot: input.slot || 'MARKET', accent: (input.accent as PublicAd['accent']) || 'gold', icon: input.icon || 'megaphone', linkUrl: input.linkUrl, status: 'PENDING_REVIEW', startsOn: null, endsOn: null, createdAt: new Date().toISOString(), impressions: 0, clicks: 0, contactPhone: input.contactPhone, audiences: input.audiences || [], topics: input.topics || [] });
    commit();
    return delay({ id: 'demo', reportToken: 'demo-report-token-not-real', message: tr('وصل طلب الإعلان. لا يظهر قبل اعتماد الإدارة وتحديد المدة.') });
  },
  suppliers() {
    return delay({ suppliers: current().suppliers.filter(x => x.status === 'APPROVED').map(x => ({ ...x, contactName: undefined, adminNote: undefined, contactPhone: x.contactPublic ? x.contactPhone : undefined })) });
  },
  submitSupplier(input: Partial<DirectorySupplier> & { contactName: string; contactPhone: string }) {
    current().suppliers.unshift({
      id: `sdir_demo_${Date.now()}`, name: input.name || '', category: input.category || 'OTHER', region: input.region || '', description: input.description || '',
      products: input.products || [], minOrder: input.minOrder || '', delivers: !!input.delivers, contactPublic: !!input.contactPublic,
      contactPhone: input.contactPhone, contactName: input.contactName, status: 'PENDING_REVIEW', submittedAt: new Date().toISOString(),
    });
    commit();
    return delay({ id: 'demo', reportToken: 'demo-report-token-not-real', message: tr('وصل طلبك. لن يظهر قبل مراجعة الإدارة، والتسجيل مجاني.') });
  },
  reviewSupplier(id: string, decision: 'APPROVED' | 'REJECTED', adminNote = '') {
    const row = current().suppliers.find(x => x.id === id);
    if (!row) return Promise.reject(new Error(tr('المورد غير موجود.')));
    Object.assign(row, { status: decision, adminNote: adminNote || undefined }); commit();
    return delay({ supplier: row });
  },
  overview() {
    const s = current();
    const rank = (x: string) => (x === 'PENDING_REVIEW' ? 0 : x === 'APPROVED' ? 1 : 2);
    return delay({ suppliers: [...s.suppliers].sort((a, b) => rank(a.status) - rank(b.status)), listings: [...s.listings].sort((a, b) => rank(a.status) - rank(b.status)), campaigns: [...s.campaigns].sort((a, b) => rank(a.status) - rank(b.status)).map(c => withVariants(withPhase(c))) });
  },
  reviewBusiness(id: string, decision: 'APPROVED' | 'REJECTED' | 'SOLD', adminNote = '') {
    const row = current().listings.find(x => x.id === id);
    if (!row) return Promise.reject(new Error(tr('الإعلان غير موجود.')));
    Object.assign(row, { status: decision, adminNote: adminNote || undefined }); commit();
    return delay({ listing: row });
  },
  editCampaign(id: string, input: { company: string; headline: string; tagline?: string; linkUrl: string; slot: AdSlot; accent?: string; icon?: string; bHeadline?: string; bTagline?: string }) {
    const ad = current().campaigns.find(x => x.id === id);
    if (!ad) return Promise.reject(new Error(tr('الحملة غير موجودة.')));
    const retarget = ad.status === 'APPROVED' && (input.linkUrl !== ad.linkUrl || input.slot !== ad.slot);
    const tests = (current().tests ??= {});
    const reworded = input.headline !== ad.headline || (input.tagline || '') !== ad.tagline || (input.bHeadline || '') !== (tests[id]?.bHeadline || '') || (input.bTagline || '') !== (tests[id]?.bTagline || '');
    if (input.bHeadline && input.bHeadline.length >= 4) { if (reworded || !tests[id]) tests[id] = { bHeadline: input.bHeadline, bTagline: input.bTagline || ad.tagline, A: { impressions: 0, clicks: 0 }, B: { impressions: 0, clicks: 0 } }; } else delete tests[id];
    Object.assign(ad, { company: input.company, headline: input.headline, tagline: input.tagline || '', linkUrl: input.linkUrl, slot: input.slot, accent: (input.accent as PublicAd['accent']) || ad.accent, icon: input.icon || ad.icon, status: retarget ? 'PAUSED' : ad.status });
    commit();
    return delay({ campaign: ad, pausedForReview: retarget });
  },
  setBilling(id: string, billing: 'UNSET' | 'PAID' | 'COMPLIMENTARY', priceKwd: number | null, note = '') {
    const ad = current().campaigns.find(x => x.id === id);
    if (!ad) return Promise.reject(new Error(tr('الحملة غير موجودة.')));
    if (billing === 'PAID' && !(priceKwd && priceKwd > 0)) return Promise.reject(new Error(tr('سجّل المبلغ المدفوع.')));
    const pause = ad.status === 'APPROVED' && billing === 'UNSET';
    Object.assign(ad, { billing, priceKwd: billing === 'COMPLIMENTARY' ? 0 : priceKwd, paidAt: billing === 'PAID' ? (ad.paidAt ?? new Date().toISOString()) : null, billingNote: note || undefined, status: pause ? 'PAUSED' : ad.status });
    commit();
    return delay({ campaign: ad, pausedForReview: pause });
  },
  setTargeting(id: string, audiences: string[], topics: string[]) {
    const ad = current().campaigns.find(x => x.id === id);
    if (!ad) return Promise.reject(new Error(tr('الحملة غير موجودة.')));
    const old = ad.audiences ?? [];
    const widened = ad.status === 'APPROVED' && (!audiences.length ? old.length > 0 : audiences.some(a => old.length > 0 && !old.includes(a)));
    Object.assign(ad, { audiences, topics, status: widened ? 'PAUSED' : ad.status }); commit();
    return delay({ campaign: ad, pausedForReview: widened });
  },
  setCampaignStatus(id: string, status: 'APPROVED' | 'PAUSED' | 'REJECTED', dates: { startsOn?: string | null; endsOn?: string | null } = {}) {
    const s = current(); const ad = s.campaigns.find(x => x.id === id);
    if (!ad) return Promise.reject(new Error(tr('الحملة غير موجودة.')));
    const startsOn = dates.startsOn === undefined ? ad.startsOn : dates.startsOn, endsOn = dates.endsOn === undefined ? ad.endsOn : dates.endsOn;
    if (status === 'APPROVED') {
      if ((ad.billing ?? 'UNSET') === 'UNSET') return Promise.reject(new Error(tr('سجّل السعر المتفق عليه وحالة الدفع قبل الاعتماد.')));
      const clashes = s.campaigns.filter(o => o.id !== id && o.slot === ad.slot && o.status === 'APPROVED' && (!o.endsOn || !startsOn || o.endsOn >= startsOn) && (!endsOn || !o.startsOn || endsOn >= o.startsOn) && (!o.audiences?.length || !ad.audiences?.length || o.audiences.some(a => ad.audiences!.includes(a)))).length;
      if (clashes >= SLOT_CAPACITY[ad.slot]) return Promise.reject(new Error(ad.slot === 'SPONSOR' ? tr('موقع الراعي حصري وفيه حملة معتمدة في هذه الفترة.') : tr('امتلأ هذا الموقع في الفترة المحددة.')));
    }
    Object.assign(ad, { status, startsOn, endsOn }); commit();
    return delay({ campaign: ad });
  },
};
