/**
 * The demo universe.
 *
 * The seed data ships one creator, one host, three products and two orders —
 * enough to prove a screen renders, far too little to show anyone what MAJAL
 * is. A marketplace with a single creator has no marketplace in it: no rival
 * offers, no settlement run worth approving, no review feed, no dispute to
 * arbitrate. This module amplifies the seed into a platform that looks like it
 * has been trading for a season.
 *
 * It is only ever read inside an explicitly-entered demo session
 * (see `runtime.ts`). Live accounts never touch it, and the store's live
 * branches still route every mutation through the server exactly as before.
 *
 * Everyone and everything below is invented. The names are Kuwaiti-shaped so
 * the screens read naturally; they correspond to no real person or business.
 */
import type {
  Accrual, AuditLog, Challenge, Collaboration, ComplianceRequirement, Contract, CreatorProduct, CreatorProfile,
  DealDecision, DisputeCase, HostBusiness, LabBatch, Launch, OfferTerms, Order, ProductMatch, RecipeAccessGrant,
  RecipeVersion, Review, SettlementBatch, TastingSession, User,
} from '../types/majal';
import {
  INITIAL_ACCRUALS, INITIAL_AUDIT_LOGS, INITIAL_COLLABORATIONS, INITIAL_CREATORS,
  INITIAL_HOSTS, INITIAL_LAUNCHES, INITIAL_ORDERS, INITIAL_PRODUCTS, INITIAL_REVIEWS,
  INITIAL_USERS, INITIAL_RECIPE_VERSIONS, INITIAL_CHALLENGES, INITIAL_OFFERS, INITIAL_CONTRACTS,
  INITIAL_RECIPE_GRANTS, INITIAL_COMPLIANCE,
} from './seedData';
import { STAGE_ORDER } from '../lib/collaborationPhases';
import { tr } from '../i18n';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * day).toISOString();
const kwd = (value: number) => Number(value.toFixed(3));

/* Seeded, not random: the same board every time, so a screenshot for a deck
 * stays reproducible and two people in a meeting see the same numbers. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state ^= state << 13; state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5; state >>>= 0;
    return state / 0x100000000;
  };
}
const pick = <T>(items: readonly T[], index: number): T => items[index % items.length];

const CREATORS: ReadonlyArray<readonly [string, string, string, string]> = [
  [tr('أم عبدالعزيز'), tr('حلويات كويتية تقليدية'), tr('العاصمة، الكويت'), tr('وصفات بيت انتقلت من الجدة، أول مرة تنزل السوق بكمية تجارية.')],
  [tr('بيت الدرويش'), tr('مخبوزات ومعجنات'), tr('حولي، الكويت'), tr('مخبز بيتي صغير كبر على طلبات الدواوين والمناسبات.')],
  [tr('مطبخ نورة'), tr('أكل كويتي بيتي'), tr('الفروانية، الكويت'), tr('وجبات جاهزة بنفس طعم البيت، بدون نكهات صناعية.')],
  [tr('حلويات الهيل'), tr('حلويات مطوّرة'), tr('الجهراء، الكويت'), tr('خلطة هيل وزعفران ثابتة من 12 سنة، ما تغيرت ولا مرة.')],
  [tr('شيف بدر'), tr('صلصات وتوابل'), tr('مبارك الكبير، الكويت'), tr('دقّوس وصلصات محمّصة بالبيت، وصلت المطاعم قبل ما توصل الرفوف.')],
  [tr('أم جاسم'), tr('مشروبات تقليدية'), tr('الأحمدي، الكويت'), tr('سوبيا ولبن وشراب رمضاني يُعبّأ طازج كل يوم.')],
  [tr('فرن الرملة'), tr('خبز وفطائر'), tr('حولي، الكويت'), tr('خبز تنور يومي على الطريقة القديمة، بفرن حجري.')],
  [tr('حلا الديرة'), tr('كيك وحلا بارد'), tr('العاصمة، الكويت'), tr('حلا بارد كويتي بطبقات، بدأ من طلبات الأهل.')],
  [tr('مطبخ الوالدة'), tr('مقبلات ومخللات'), tr('الفروانية، الكويت'), tr('مخلل ومقبلات بيتية بنِسَب ما تتغير.')],
  [tr('شيف مشاري'), tr('برجر ومشاوي'), tr('الأحمدي، الكويت'), tr('وصفة برجر بتتبيلة بيتية طوّرها على مدى سنتين.')],
  [tr('حلويات أم فهد'), tr('تمر ومعمول'), tr('الجهراء، الكويت'), tr('معمول تمر بحشوة خلاص، بنفس عجينة الجدة.')],
  [tr('بيت القهوة'), tr('قهوة وتحميص'), tr('العاصمة، الكويت'), tr('تحميص قهوة عربية على درجة ثابتة، هيل وزعفران بنسبة مضبوطة.')],
];

const HOSTS: ReadonlyArray<readonly [string, HostBusiness['businessType'], string, string]> = [
  [tr('مطابخ القبلة المركزية'), 'CENTRAL_KITCHEN', tr('مطبخ مركزي كويتي مرخّص'), tr('بيوت الكويت والدواوين')],
  [tr('مخبز السالمية الحديث'), 'BAKERY', tr('مخبز حديث بخط إنتاج يومي'), tr('العائلات وسوق التوصيل')],
  [tr('مطعم الشرق التراثي'), 'RESTAURANT', tr('مطعم كويتي تراثي في قلب العاصمة'), tr('زوار المطاعم والسياحة الداخلية')],
  [tr('كافيه الرملة'), 'CAFE', tr('كافيه محلي بحضور قوي في حولي'), tr('الشباب ورواد المقاهي')],
  [tr('مصنع الخليج للأغذية'), 'FACTORY', tr('مصنع أغذية معتمد بشهادات سلامة'), tr('سلاسل التجزئة والجملة')],
  [tr('مطابخ الفروانية السحابية'), 'CENTRAL_KITCHEN', tr('مطبخ سحابي يشغّل عدة علامات'), tr('تطبيقات التوصيل')],
  [tr('مخبز الجهراء البلدي'), 'BAKERY', tr('مخبز بلدي بخبرة 25 سنة'), tr('أهالي المحافظة والمناسبات')],
  [tr('مطعم الأحمدي البحري'), 'RESTAURANT', tr('مطعم بحري بخط إنتاج منفصل للحلويات'), tr('العائلات ومحبي المأكولات البحرية')],
];

const AREAS = [tr('العاصمة'), tr('حولي'), tr('الفروانية'), tr('الأحمدي'), tr('الجهراء'), tr('مبارك الكبير')];

const PRODUCTS: ReadonlyArray<readonly [string, string, string, number, number]> = [
  [tr('قرص عقيلي بالزعفران'), tr('حلويات'), tr('قرص عقيلي هش بالزعفران والهيل بوجه ذهبي.'), 1.15, 4.5],
  [tr('مجبوس دجاج بيتي'), tr('وجبات'), tr('مجبوس دجاج بأرز بسمتي وبهارات محمّصة في البيت.'), 1.1, 3.25],
  [tr('سوبيا التمر'), tr('مشروبات'), tr('سوبيا كويتية باردة محلّاة بالتمر مع هيل.'), 0.65, 2.25],
  [tr('معمول تمر خلاص'), tr('حلويات'), tr('معمول بعجينة سمن بلدي وحشوة تمر خلاص.'), 0.85, 3.0],
  [tr('دقّوس محمّص'), tr('صلصات'), tr('دقّوس طماطم محمّص بالثوم والكزبرة.'), 0.35, 1.5],
  [tr('خبز تنور حجري'), tr('مخبوزات'), tr('خبز تنور يومي مخبوز على حجر.'), 0.2, 0.75],
  [tr('لقيمات بدبس التمر'), tr('حلويات'), tr('لقيمات مقرمشة بدبس تمر كويتي.'), 0.55, 2.0],
  [tr('برجر التتبيلة البيتية'), tr('وجبات'), tr('برجر لحم طازج بتتبيلة محضّرة بالبيت.'), 1.45, 4.25],
  [tr('حلا الديرة البارد'), tr('حلويات'), tr('حلا بارد بطبقات قشطة وبسكويت.'), 0.95, 3.5],
  [tr('مخلل الوالدة'), tr('مقبلات'), tr('مخلل خضار بيتي بنِسَب ثابتة.'), 0.4, 1.75],
  [tr('قهوة عربية محمّصة'), tr('مشروبات'), tr('قهوة عربية بتحميص فاتح وهيل وزعفران.'), 0.7, 2.75],
  [tr('بلاليط بالبيض'), tr('وجبات'), tr('بلاليط كويتي بالشعيرية الحلوة والبيض.'), 0.6, 2.5],
  [tr('غريبة الهيل'), tr('حلويات'), tr('غريبة سائحة بالهيل والسمن البلدي.'), 0.5, 2.25],
  [tr('رقاق باللحم'), tr('مخبوزات'), tr('رقاق رقيق محشو لحم متبّل.'), 0.75, 2.75],
  [tr('شراب الليمون بالنعناع'), tr('مشروبات'), tr('شراب ليمون طازج بالنعناع بدون مركزات.'), 0.3, 1.5],
  [tr('كبة بالصنوبر'), tr('وجبات'), tr('كبة محشوة لحم وصنوبر مقلية طازجة.'), 1.05, 3.75],
  [tr('عصيدة بالتمر'), tr('حلويات'), tr('عصيدة كويتية بدبس التمر والسمن.'), 0.65, 2.5],
  [tr('صلصة الشطة البيتية'), tr('صلصات'), tr('شطة حارة بخلطة فلفل مجفف.'), 0.3, 1.25],
];

/* Only the dish illustrations that ship in /public are referenced; no new asset is invented. */
const DISH_BY_CATEGORY: Record<string, string> = {
  'حلويات': '/dishes/qurs-ageili.svg', 'مخبوزات': '/dishes/bakery.svg', 'مشروبات': '/dishes/sobia.svg',
  'وجبات': '/dishes/meal.svg', 'صلصات': '/dishes/sauce.svg', 'مقبلات': '/dishes/starter.svg',
};
// Each dish has its own simple line illustration (public/dishes/d-<slug>-<0..3>.svg); the 0..3
// suffix is a palette variant chosen deterministically per product so repeats never look identical.
const DISH_SLUG: Record<string, string> = {
  'قرص عقيلي بالزعفران': 'qurs', 'سوبيا التمر': 'sobia', 'معمول تمر خلاص': 'maamoul', 'دقّوس محمّص': 'dakoos',
  'خبز تنور حجري': 'tannour', 'لقيمات بدبس التمر': 'lugaimat', 'حلا الديرة البارد': 'hala', 'مخلل الوالدة': 'pickles',
  'قهوة عربية محمّصة': 'coffee', 'بلاليط بالبيض': 'balaleet', 'غريبة الهيل': 'ghraiba', 'رقاق باللحم': 'ragag',
  'شراب الليمون بالنعناع': 'lemon', 'كبة بالصنوبر': 'kibba', 'عصيدة بالتمر': 'asida', 'صلصة الشطة البيتية': 'shatta',
  'برجر التتبيلة البيتية': 'burger', 'مجبوس دجاج بيتي': 'rice',
};
const dishFor = (name: string, category: string, variant = 0) => {
  if (name === 'مجبوس دجاج بالبهارات الكويتية') return '/dishes/machboos.svg';
  const slug = DISH_SLUG[name];
  if (slug) return `/dishes/d-${slug}-${((variant % 4) + 4) % 4}.svg`;
  return DISH_BY_CATEGORY[category] || '/dishes/placeholder.svg';
};

const PRODUCT_STATUSES: CreatorProduct['status'][] = [
  'AVAILABLE_FOR_MATCHING', 'IN_DISCUSSION', 'TESTING', 'COMMERCIAL_NEGOTIATION',
  'CONTRACTING', 'LAUNCH_GATE', 'READY_TO_LAUNCH', 'LIVE_DROP', 'LIVE_TRIAL', 'LIVE_PERMANENT',
];

const CUSTOMER_NAMES = [
  tr('عبدالله ا.'), tr('دانة م.'), tr('فهد ع.'), tr('مريم س.'), tr('ناصر خ.'), tr('شهد ف.'), tr('يوسف ب.'), tr('لولوة ر.'),
  tr('طلال ح.'), tr('نورة ج.'), tr('سلمان و.'), tr('هيا ق.'), tr('بدر ن.'), tr('العنود ط.'), tr('مشاري د.'), tr('جنى ص.'),
];

const REVIEW_COMMENTS = [
  tr('طعمه بيتي فعلاً، مو طعم مطاعم. بنعيد الطلب.'),
  tr('الكمية ممتازة والسعر عادل، بس التوصيل تأخر شوي.'),
  tr('أفضل قرص عقيلي جربته برّا البيت.'),
  tr('حلو بس أتمنى الحجم يكون أكبر شوي.'),
  tr('البهارات مضبوطة، واضح إنها محمّصة طازج.'),
  tr('وصل بارد ومغلّف زين. ممتاز.'),
  tr('جربته بالديوانية وكل الربع سألوا عنه.'),
  tr('السعر أعلى من المتوقع، لكن الجودة تستاهل.'),
];

const IPS = ['10.0.0.12', '10.0.0.34', '10.0.0.51', '10.0.0.77', '10.0.0.91'];

function demoUsers(): User[] {
  const base = clone(INITIAL_USERS);
  // The supplier portal is its own surface; without a supplier identity in the
  // switcher it was unreachable in demo. Its profile lives in demoEcosystem.ts.
  const supplierUser: User = {
    id: 'usr_supplier_demo',
    name: tr('مؤسسة الخليج لمواد التغليف'),
    email: 'supplier@demo.majal.test',
    phone: '+965 2245 1180',
    role: 'CONSUMER',
    accountType: 'SUPPLIER',
    supplierId: 'sup_demo_main',
    status: 'ACTIVE',
    lastLoginAt: ago(1),
  };
  // One identity per role in the switcher: the extra creators and facilities stay as marketplace data
  // (cards, products, launches) but are not separate logins, which only crowded the menu.
  return [...base, supplierUser];
}

function demoCreators(): CreatorProfile[] {
  const random = makeRandom(0x4d41);
  const base = clone(INITIAL_CREATORS);
  const template = base[0];
  const extras = CREATORS.map(([displayName, specialty, region, story], index) => {
    const unitsSold = Math.floor(random() * 2400);
    return {
      ...clone(template),
      id: `cr_demo_${index + 1}`,
      userId: `usr_creator_demo_${index + 1}`,
      displayName,
      legalName: tr('{0} — مشروع منزلي مرخّص', displayName),
      creatorType: (['CREATOR', 'MAKER', 'BRAND_CREATOR', 'EXPERT_CREATOR'] as const)[index % 4],
      specialty,
      bio: tr('{0} — {1}. حساب عرض ببيانات مصطنعة.', specialty, region),
      region,
      completionScore: 55 + Math.floor(random() * 45),
      badges: unitsSold > 1500 ? ['SIGNATURE_CREATOR', 'PROVEN', 'LAUNCHED', 'TESTED']
        : unitsSold > 700 ? ['PROVEN', 'LAUNCHED', 'TESTED']
        : unitsSold > 150 ? ['LAUNCHED', 'TESTED'] : ['TESTED'],
      unitsSold,
      repeatPurchaseRate: Number((18 + random() * 52).toFixed(1)),
      story,
      isAvailableForMatching: index % 6 !== 0,
      hasSecretRecipe: index % 3 !== 0,
      createdAt: ago(40 + index * 11),
    } as CreatorProfile;
  });
  return [...base, ...extras];
}

function demoHosts(): HostBusiness[] {
  const base = clone(INITIAL_HOSTS);
  const template = base[0];
  const extras = HOSTS.map(([commercialName, businessType, brandPositioning, targetAudience], index) => ({
    ...clone(template),
    id: `hb_demo_${index + 1}`,
    commercialName,
    businessType,
    commercialRegistrationNo: `DEMO-ONLY-${String(1000 + index)}`,
    // Not every host is spotless. A verification board where every row is green
    // has nothing to demonstrate.
    verificationStatus: (index % 7 === 0 ? 'PENDING' : index % 5 === 0 ? 'NEEDS_ACTION' : 'VERIFIED') as HostBusiness['verificationStatus'],
    branches: Array.from({ length: 2 + (index % 3) }, (_, b) => ({
      id: `br_demo_${index + 1}_${b + 1}`,
      name: tr('فرع {0}', pick(AREAS, index + b)),
      area: pick(AREAS, index + b),
      isActive: !(index === 4 && b === 2),
    })),
    brandPositioning,
    targetAudience,
    contacts: [{ name: tr('مدير {0}', commercialName), role: tr('مدير العمليات'), phone: `+965 6${String(3000000 + index * 5171).slice(0, 7)}`, email: `host${index + 1}@demo.majal.test` }],
    createdAt: ago(60 + index * 9),
  } as HostBusiness));
  return [...base, ...extras];
}

function demoProducts(creators: CreatorProfile[]): CreatorProduct[] {
  const base = clone(INITIAL_PRODUCTS);
  const template = base[0];
  const extras: CreatorProduct[] = [];
  // Every creator carries a small catalogue, so a host browsing the marketplace
  // sees depth per creator rather than one item each.
  creators.slice(1).forEach((creator, creatorIndex) => {
    const count = 2 + (creatorIndex % 4);
    for (let n = 0; n < count; n += 1) {
      const index = creatorIndex * 3 + n;
      const [name, category, shortDescription, cost, price] = pick(PRODUCTS, index);
      extras.push({
        ...clone(template),
        id: `prod_demo_${creatorIndex + 1}_${n + 1}`,
        creatorId: creator.id,
        internalName: `${name} — ${creator.displayName}`,
        publicName: name,
        category,
        shortDescription,
        story: creator.story,
        mediaUrls: [dishFor(name, category, index + creatorIndex)],
        // The last item of every catalogue stays open for matching, so each
        // creator's opportunity radar has hosts to rank.
        status: n === count - 1 ? 'AVAILABLE_FOR_MATCHING' : pick(PRODUCT_STATUSES, index),
        estimatedUnitCostKwd: kwd(cost),
        targetSellingPriceKwd: kwd(price),
        estimatedPrepTimeMinutes: 15 + ((index * 7) % 50),
        isSecretRecipe: index % 3 !== 0,
        acceptsExclusivity: index % 4 !== 0,
        createdAt: ago(35 - (index % 30)),
        currentRecipeVersion: `V1.${index % 4}`,
      } as CreatorProduct);
    }
  });
  // Products waiting on the admin queue (and a couple the admin paused) so the
  // "products for review / paused" counters and approval lists carry real rows.
  const QUEUE: ReadonlyArray<readonly [CreatorProduct['status'], number]> = [
    ['SUBMITTED', 0], ['SUBMITTED', 1], ['SUBMITTED', 2], ['SCREENING', 3], ['SCREENING', 4], ['PAUSED', 5], ['PAUSED', 6],
  ];
  const queued = QUEUE.map(([status, n]) => {
    const creator = creators[2 + n];
    const [name, category, shortDescription, cost, price] = pick(PRODUCTS, 40 + n * 3);
    return {
      ...clone(template),
      id: `prod_rev_${n + 1}`,
      creatorId: creator.id,
      internalName: tr('{0} (دفعة جديدة) — {1}', name, creator.displayName),
      publicName: tr('{0} — إصدار {1}', name, [tr('الربيع'), tr('الصيف'), tr('الخريف'), tr('الشتاء')][n % 4]),
      category,
      shortDescription,
      story: creator.story,
      status,
      estimatedUnitCostKwd: kwd(cost),
      targetSellingPriceKwd: kwd(price),
      createdAt: ago(2 + n * 2),
      currentRecipeVersion: 'V1.0',
    } as CreatorProduct;
  });
  return [...base, ...extras, ...queued];
}

const OPEN_GATE: Launch['gateChecklist'] = {
  hostVerified: true, requiredDocsValid: true, contractSigned: true, productionRecipeApproved: true,
  productNamePriceApproved: true, allergensCompleted: true, packagingDataCompleted: true,
  productionLocationSelected: true, branchAvailabilitySelected: true, settlementConfigApproved: true,
  photosReady: true, allRequirementsPassed: true,
};
/* One launch deliberately sits behind an unmet gate. The gate is the product's
 * whole safety argument; a demo where it never blocks anything fails to make it. */
const BLOCKED_GATE: Launch['gateChecklist'] = {
  ...OPEN_GATE, photosReady: false, settlementConfigApproved: false, allRequirementsPassed: false,
};

interface Trading {
  collaborations: Collaboration[];
  launches: Launch[];
  orders: Order[];
  accruals: Accrual[];
  reviews: Review[];
  settlements: SettlementBatch[];
  auditLogs: AuditLog[];
}

function demoTrading(products: CreatorProduct[], hosts: HostBusiness[], creators: CreatorProfile[]): Trading {
  const random = makeRandom(0x6a6d);
  const collaborations = clone(INITIAL_COLLABORATIONS);
  const launches = clone(INITIAL_LAUNCHES);
  const orders = clone(INITIAL_ORDERS);
  const accruals = clone(INITIAL_ACCRUALS);
  const reviews = clone(INITIAL_REVIEWS);
  const settlements: SettlementBatch[] = [];
  const auditLogs = clone(INITIAL_AUDIT_LOGS);

  const launchTemplate = launches[0];
  const orderTemplate = orders[0];
  const accrualTemplate = accruals[0];
  const reviewTemplate = reviews[0];
  const collabTemplate = collaborations[0];

  const tradable = products.filter(product => product.id.startsWith('prod_demo_'));
  const royaltyByCreator = new Map<string, number>();

  // Every creator trades at least one product: a creator whose products all sit in
  // the pipeline would open an earnings, sales and reviews screen full of dashes.
  const regularLaunch = (index: number) => index % 3 === 0;
  const extraLaunch = new Set<number>();
  creators.forEach(creator => {
    const own = tradable.map((p, i) => [p, i] as const).filter(([p]) => p.creatorId === creator.id);
    if (own.length && !own.some(([, i]) => regularLaunch(i))) extraLaunch.add(own[0][1]);
  });
  const trades = (index: number) => regularLaunch(index) || extraLaunch.has(index);

  tradable.forEach((product, index) => {
    // Launched products (every third) rotate through the verified hosts on their
    // own counter; otherwise index % 3 === 0 only ever lands on two hosts and the
    // rest open an empty war room.
    const host = pick(hosts.filter(h => h.verificationStatus === 'VERIFIED'), regularLaunch(index) ? index / 3 : index);
    const collaborationId = `col_demo_${index + 1}`;
    // Every deal in the pipeline has at least reached tasting, so every deal room has an offer to show.
    const pipeline = (['TASTING_COMPLETED', 'OFFER_SENT', 'COMMERCIAL_AGREED', 'SIGNED', 'PRE_LAUNCH', 'OFFER_SENT', 'SIGNED'] as const)[index % 7];
    // A product that trades is past the pipeline: its deal is live (except the one
    // launch parked behind the gate, which sits at pre-launch).
    const launched = trades(index);
    const stage: Collaboration['stage'] = launched ? (regularLaunch(index) && index / 3 === 7 ? 'PRE_LAUNCH' : 'LIVE') : pipeline;
    if (product.status !== 'AVAILABLE_FOR_MATCHING') {
      const launchType = (['LIMITED_DROP', 'TRIAL_PERIOD', 'PERMANENT_MENU', 'SEASONAL'] as const)[index % 4];
      const byStage: Partial<Record<Collaboration['stage'], CreatorProduct['status']>> = {
        INTEREST: 'IN_DISCUSSION', ACCESS_GRANTED: 'IN_DISCUSSION', TASTING_COMPLETED: 'TESTING', OFFER_SENT: 'COMMERCIAL_NEGOTIATION',
        COMMERCIAL_AGREED: 'COMMERCIAL_NEGOTIATION', SIGNED: 'CONTRACTING', PRE_LAUNCH: launched ? 'LAUNCH_GATE' : 'READY_TO_LAUNCH',
        LIVE: launchType === 'PERMANENT_MENU' ? 'LIVE_PERMANENT' : launchType === 'TRIAL_PERIOD' ? 'LIVE_TRIAL' : 'LIVE_DROP',
      };
      product.status = byStage[stage] || product.status;
    }
    collaborations.push({
      ...clone(collabTemplate),
      id: collaborationId,
      productId: product.id,
      creatorId: product.creatorId,
      hostBusinessId: host.id,
      stage,
      offerHistory: [],
      createdAt: ago(30 - (index % 28)),
      updatedAt: ago(Math.max(0, 14 - (index % 14))),
    } as Collaboration);

    // Only products that actually reached the market carry a launch, orders and
    // royalties. The rest sit at earlier stages, which is what a real pipeline
    // looks like.
    if (!trades(index)) return;

    const launchId = `launch_demo_${index + 1}`;
    // One launch per verified host opens first and live (the war room needs it);
    // the one blocked by the gate comes later in the rotation.
    const round = regularLaunch(index) ? index / 3 : 99;
    const blocked = round === 7;
    const unitsSold = 20 + Math.floor(random() * 480);
    const royaltyPercent = 8 + Math.floor(random() * 8);
    launches.push({
      ...clone(launchTemplate),
      id: launchId,
      collaborationId,
      productId: product.id,
      creatorId: product.creatorId,
      hostBusinessId: host.id,
      launchType: (['LIMITED_DROP', 'TRIAL_PERIOD', 'PERMANENT_MENU', 'SEASONAL'] as const)[index % 4],
      title: tr('إطلاق {0} مع {1}', product.publicName, host.commercialName),
      sellingPriceKwd: product.targetSellingPriceKwd,
      quantityCapUnits: 100 + (index % 5) * 150,
      unitsSold,
      branches: host.branches.filter(b => b.isActive).slice(0, 2).map(b => b.id),
      startDate: ago(25 - (index % 24)),
      endDate: index % 4 === 0 ? ahead(5 + (index % 20)) : undefined,
      status: blocked ? 'SCHEDULED' : round < 6 ? (round % 2 ? 'PERMANENT' : 'LIVE') : (['LIVE', 'PERMANENT', 'LIVE', 'COMPLETED', 'PAUSED'] as const)[index % 5],
      gateChecklist: blocked ? { ...BLOCKED_GATE } : { ...OPEN_GATE },
      createdAt: ago(26 - (index % 24)),
    } as Launch);

    const orderCount = 6 + Math.floor(random() * 10);
    for (let n = 0; n < orderCount; n += 1) {
      const units = 1 + Math.floor(random() * 4);
      const gross = kwd(product.targetSellingPriceKwd * units);
      const royalty = kwd(gross * (royaltyPercent / 100));
      const platformFee = kwd(gross * 0.05);
      const orderId = `ord_demo_${index + 1}_${n + 1}`;
      const refunded = (index + n) % 17 === 0;
      orders.push({
        ...clone(orderTemplate),
        id: orderId,
        launchId,
        productId: product.id,
        creatorId: product.creatorId,
        hostBusinessId: host.id,
        branchId: (host.branches.filter(b => b.isActive).slice(0, 2)[n % 2] || host.branches[0])?.id,
        acquisitionSource: (['CREATOR', 'HOST', 'MAJAL', 'UNKNOWN'] as const)[(index + n) % 4],
        customerName: pick(CUSTOMER_NAMES, index * 5 + n),
        customerPhone: undefined,
        grossAmountKwd: gross,
        unitsCount: units,
        creatorRoyaltyKwd: royalty,
        platformFeeKwd: platformFee,
        hostNetKwd: kwd(gross - royalty - platformFee),
        status: refunded ? 'REFUNDED' : (index + n) % 11 === 0 ? 'PENDING_PAYMENT' : 'COMPLETED',
        createdAt: ago(Math.max(0, 22 - (index % 20) - Math.floor(n / 2))),
      } as Order);

      if (!refunded) {
        royaltyByCreator.set(product.creatorId, kwd((royaltyByCreator.get(product.creatorId) || 0) + royalty));
        accruals.push({
          ...clone(accrualTemplate),
          id: `acc_demo_${index + 1}_${n + 1}`,
          creatorId: product.creatorId,
          collaborationId,
          orderId,
          grossSaleKwd: gross,
          royaltyRatePercent: royaltyPercent,
          accruedAmountKwd: royalty,
          settlementStatus: n < 3 ? 'PAID' : n < 6 ? 'SETTLEMENT_ELIGIBLE' : 'ACCRUED',
          settlementBatchId: n < 3 ? `set_demo_${product.creatorId}` : undefined,
          createdAt: ago(Math.max(0, 22 - (index % 20) - Math.floor(n / 2))),
        } as Accrual);
      }

      // Not every buyer reviews. Roughly one in three does, which keeps the
      // review count believable against the order count.
      if (n % 3 === 0) {
        const taste = 3 + Math.floor(random() * 3);
        reviews.push({
          ...clone(reviewTemplate),
          id: `rev_demo_${index + 1}_${n + 1}`,
          launchId,
          productId: product.id,
          creatorId: product.creatorId,
          customerName: pick(CUSTOMER_NAMES, index * 7 + n),
          tasteRating: taste,
          valueRating: Math.max(1, Math.min(5, taste - ((index + n) % 2))),
          portionRating: Math.max(1, Math.min(5, taste + ((n % 2) ? 0 : -1))),
          wouldBuyAgain: taste >= 4,
          comment: pick(REVIEW_COMMENTS, index * 3 + n),
          keepItVote: taste >= 4,
          isVerifiedPurchase: true,
          createdAt: ago(Math.max(0, 20 - (index % 18) - Math.floor(n / 2))),
        } as Review);
      }
    }
  });

  // Hosts still in verification cannot launch, but they can already be talking
  // to creators. Without this their lab & deal tab rendered a blank panel.
  hosts.filter(h => h.verificationStatus !== 'VERIFIED').forEach((host, hi) => {
    const open = products.filter(p => p.status === 'AVAILABLE_FOR_MATCHING' && p.id.startsWith('prod_demo_'));
    (['INTEREST', 'ACCESS_REQUESTED'] as const).forEach((stage, n) => {
      const product = pick(open, hi * 2 + n);
      if (!product) return;
      collaborations.push({
        ...clone(collabTemplate),
        id: `col_demo_${host.id}_${n + 1}`,
        productId: product.id,
        creatorId: product.creatorId,
        hostBusinessId: host.id,
        stage,
        offerHistory: [],
        currentOffer: undefined,
        contract: undefined,
        activeLaunch: undefined,
        createdAt: ago(6 - n),
        updatedAt: ago(2 - n),
      } as Collaboration);
    });
  });

  // The war room splits live sales by branch. Any live branch with no tracked
  // order read «لا يوجد Branch Attribution»; give each one a few real orders.
  launches.filter(l => l.status === 'LIVE' || l.status === 'PERMANENT').forEach((launch, li) => {
    (launch.branches || []).forEach((branchId, bi) => {
      if (orders.some(o => o.launchId === launch.id && o.branchId === branchId && o.status === 'COMPLETED')) return;
      for (let n = 0; n < 3; n += 1) {
        const units = 1 + ((li + bi + n) % 3);
        const gross = kwd(launch.sellingPriceKwd * units);
        const royalty = kwd(gross * 0.12);
        const platformFee = kwd(gross * 0.05);
        orders.push({
          ...clone(orderTemplate),
          id: `ord_demo_${launch.id}_${branchId}_${n + 1}`,
          launchId: launch.id,
          productId: launch.productId,
          creatorId: launch.creatorId,
          hostBusinessId: launch.hostBusinessId,
          branchId,
          acquisitionSource: (['CREATOR', 'HOST', 'MAJAL'] as const)[n % 3],
          customerName: pick(CUSTOMER_NAMES, li * 3 + bi + n),
          customerPhone: undefined,
          grossAmountKwd: gross,
          unitsCount: units,
          creatorRoyaltyKwd: royalty,
          platformFeeKwd: platformFee,
          hostNetKwd: kwd(gross - royalty - platformFee),
          status: 'COMPLETED',
          createdAt: ago(1 + n + bi),
        } as Order);
        accruals.push({
          ...clone(accrualTemplate),
          id: `acc_demo_${launch.id}_${branchId}_${n + 1}`,
          creatorId: launch.creatorId,
          collaborationId: launch.collaborationId,
          orderId: `ord_demo_${launch.id}_${branchId}_${n + 1}`,
          grossSaleKwd: gross,
          royaltyRatePercent: 12,
          accruedAmountKwd: royalty,
          settlementStatus: 'ACCRUED',
          settlementBatchId: undefined,
          createdAt: ago(1 + n + bi),
        } as Accrual);
      }
    });
  });

  // A settlement run per earning creator, mostly closed with a couple still
  // awaiting approval — the super-admin screen needs something to approve.
  let batchIndex = 0;
  royaltyByCreator.forEach((_total, creatorId) => {
    const creator = creators.find(c => c.id === creatorId);
    const batchId = `set_demo_${creatorId}`;
    const inBatch = accruals.filter(a => a.settlementBatchId === batchId);
    // Every fourth earner has no run yet: their first accruals stay eligible so
    // the settlements board has a real batch waiting for approval.
    if (batchIndex % 4 === 0) {
      inBatch.forEach(a => { a.settlementStatus = 'SETTLEMENT_ELIGIBLE'; a.settlementBatchId = undefined; });
      batchIndex += 1;
      return;
    }
    const status: SettlementBatch['status'] = batchIndex % 4 === 1 ? 'APPROVED' : 'PAID';
    // Keep each accrual's state in step with the batch that carries it, so the
    // creator's statement and the admin's settlement board tell the same story.
    inBatch.forEach(a => { a.settlementStatus = status === 'PAID' ? 'PAID' : 'SETTLEMENT_LOCKED'; });
    settlements.push({
      id: batchId,
      creatorId,
      creatorName: creator?.displayName || creatorId,
      totalAmountKwd: kwd(inBatch.reduce((sum, a) => sum + a.accruedAmountKwd, 0)),
      periodStart: ago(30),
      periodEnd: ago(1),
      status,
      approvedAt: ago(2),
      approvedByAdmin: 'usr_super_admin',
      paidAt: status === 'PAID' ? ago(1) : undefined,
      createdAt: ago(3),
    });
    batchIndex += 1;
  });

  // The flagship creator is the one most demos open on; give her a closed, paid run so
  // the earnings screen shows the whole cycle (paid, awaiting approval, still accruing).
  if (!settlements.some(b => b.creatorId === 'cr_main')) {
    const older = accruals.filter(a => a.creatorId === 'cr_main' && a.settlementStatus === 'ACCRUED').slice(-3);
    if (older.length) {
      const batchId = 'set_demo_cr_main_paid';
      older.forEach(a => { a.settlementStatus = 'PAID'; a.settlementBatchId = batchId; });
      settlements.push({
        id: batchId,
        creatorId: 'cr_main',
        creatorName: creators.find(c => c.id === 'cr_main')?.displayName || 'cr_main',
        totalAmountKwd: kwd(older.reduce((sum, a) => sum + a.accruedAmountKwd, 0)),
        periodStart: ago(30),
        periodEnd: ago(4),
        status: 'PAID',
        approvedAt: ago(3),
        approvedByAdmin: 'usr_super_admin',
        paidAt: ago(2),
        createdAt: ago(4),
      } as SettlementBatch);
    }
  }

  const AUDIT_DETAILS: Partial<Record<AuditLog['action'], string>> = {
    RECIPE_VIEWED: tr('فتح خزنة الوصفة بمستوى إفصاح 2'), ACCESS_REQUESTED: tr('طلب إذن الاطلاع على وصفة منتج'), ACCESS_GRANTED: tr('الموافقة على إذن إفصاح محدد المدة'),
    ACCESS_REVOKED: tr('سحب إذن الإفصاح بعد انتهاء الغرض'), OFFER_CHANGED: tr('تعديل نسبة المبدع في العرض التجاري'), CONTRACT_SIGNED: tr('توقيع العقد التجاري إلكترونياً'),
    LAUNCH_PREPARED: tr('تجهيز إطلاق جديد للمراجعة'), LAUNCH_GATE_UPDATED: tr('تحديث بند في بوابة الامتثال قبل الإطلاق'), LAUNCH_ACTIVATED: tr('تفعيل الإطلاق للبيع'),
    ORDER_PLACED: tr('حجز طلب جديد بانتظار الدفع'), REVIEW_SUBMITTED: tr('تقييم جديد من عميل'), SETTLEMENT_APPROVED: tr('اعتماد دفعة تسوية للمبدع'),
    SETTLEMENT_PAID: tr('تأكيد صرف دفعة التسوية'), COMPLIANCE_STATUS_CHANGED: tr('تغيّر حالة وثيقة امتثال'), DISPUTE_UPDATED: tr('تحديث حالة نزاع مفتوح'),
    PRODUCT_PAUSED: tr('إيقاف منتج مؤقتاً للمراجعة'), RECIPE_EXPORTED: tr('تصدير نسخة مراقبة بعلامة مائية'),
  };
  const ACTIONS: AuditLog['action'][] = [
    'RECIPE_VIEWED', 'ACCESS_REQUESTED', 'ACCESS_GRANTED', 'ACCESS_REVOKED', 'OFFER_CHANGED',
    'CONTRACT_SIGNED', 'LAUNCH_PREPARED', 'LAUNCH_GATE_UPDATED', 'LAUNCH_ACTIVATED',
    'ORDER_PLACED', 'REVIEW_SUBMITTED', 'SETTLEMENT_APPROVED', 'SETTLEMENT_PAID',
    'COMPLIANCE_STATUS_CHANGED', 'DISPUTE_UPDATED', 'PRODUCT_PAUSED', 'RECIPE_EXPORTED',
  ];
  for (let index = 0; index < 180; index += 1) {
    const action = pick(ACTIONS, index);
    const creator = pick(creators, index);
    auditLogs.push({
      id: `aud_demo_${index + 1}`,
      timestamp: ago(Math.floor(index / 8)),
      actorUserId: index % 5 === 0 ? 'usr_super_admin' : creator.userId,
      actorName: index % 5 === 0 ? tr('مشرف المنصة') : creator.displayName,
      actorRole: index % 5 === 0 ? 'SUPER_ADMIN' : 'CREATOR',
      action,
      entityType: action.startsWith('RECIPE') ? 'RecipeVersion' : action.startsWith('LAUNCH') ? 'Launch' : action.startsWith('SETTLEMENT') ? 'SettlementBatch' : 'Collaboration',
      entityId: `ent_demo_${index + 1}`,
      details: AUDIT_DETAILS[action] ? `${AUDIT_DETAILS[action]} — ${creator.displayName}` : `${action} — ${creator.displayName}`,
      ipAddress: pick(IPS, index),
    } as AuditLog);
  }

  // One limited drop opens tomorrow, so the countdown and "remind me" states can be seen. It
  // has not sold anything yet, so its demo orders, accruals and reviews are removed.
  const upcoming = launches.filter(l => l.id.startsWith('launch_demo_') && l.status === 'LIVE' && l.launchType === 'LIMITED_DROP' && l.quantityCapUnits)[1];
  if (upcoming) {
    upcoming.startDate = new Date(Date.now() + 26 * 3_600_000).toISOString();
    upcoming.unitsSold = 0;
    const goneOrders = new Set(orders.filter(o => o.launchId === upcoming.id).map(o => o.id));
    for (let i = orders.length - 1; i >= 0; i -= 1) if (goneOrders.has(orders[i].id)) orders.splice(i, 1);
    for (let i = accruals.length - 1; i >= 0; i -= 1) if (goneOrders.has(accruals[i].orderId)) accruals.splice(i, 1);
    for (let i = reviews.length - 1; i >= 0; i -= 1) if (reviews[i].launchId === upcoming.id) reviews.splice(i, 1);
  }

  return { collaborations, launches, orders, accruals, reviews, settlements, auditLogs };
}

function demoDisputes(orders: Order[]): DisputeCase[] {
  const disputed = orders.filter(order => order.status === 'REFUNDED').slice(0, 6);
  const TYPES: DisputeCase['type'][] = ['QUALITY_COMPLAINT', 'PAYMENT_DISPUTE', 'SAFETY_ALLERGEN', 'QUALITY_COMPLAINT', 'IP_RECIPE_LEAK', 'PAYMENT_DISPUTE'];
  const TEXT: Record<DisputeCase['type'], [string, string]> = {
    QUALITY_COMPLAINT: [tr('شكوى جودة على دفعة إطلاق'), tr('الطلب وصل بجودة أقل من العينة المعتمدة في المختبر.')],
    PAYMENT_DISPUTE: [tr('اعتراض على مبلغ الطلب'), tr('السعر المحصّل يختلف عن السعر المتفق عليه في العقد.')],
    SAFETY_ALLERGEN: [tr('بلاغ مسببات حساسية'), tr('العميل أفاد بعدم ذكر السمسم على الملصق.')],
    IP_RECIPE_LEAK: [tr('اشتباه تسريب وصفة'), tr('منتج مشابه ظهر في فرع غير مرخّص له بالوصفة.')],
  };
  return disputed.map((order, index): DisputeCase => {
    const type = TYPES[index % TYPES.length];
    const status: DisputeCase['status'] = index % 4 === 0 ? 'OPEN' : index % 4 === 1 ? 'UNDER_INVESTIGATION' : index % 4 === 2 ? 'RESOLVED' : 'CLOSED';
    return {
      id: `dis_demo_${index + 1}`,
      type,
      title: `${TEXT[type][0]} — ${order.id}`,
      productId: order.productId,
      creatorId: order.creatorId,
      hostBusinessId: order.hostBusinessId,
      priority: type === 'SAFETY_ALLERGEN' ? 'CRITICAL' : type === 'IP_RECIPE_LEAK' ? 'HIGH' : 'MEDIUM',
      status,
      description: TEXT[type][1],
      evidence: [tr('طلب {0}', order.id), tr('صورة من العميل'), tr('سجل الدفعة من المختبر')],
      resolutionNotes: status === 'RESOLVED' || status === 'CLOSED' ? tr('تم استرجاع المبلغ وإعادة فحص الدفعة.') : undefined,
      createdAt: order.createdAt,
    };
  });
}

/* The workbench: recipe versions, lab batches, deal-room decisions and host
 * challenges. Without them every deal room read «لا توجد نسخة», every lab
 * showed «ما فيه دفعات محفوظة» and only one host had a challenge board. */
const reached = (stage: Collaboration['stage'], target: Collaboration['stage']) =>
  STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(target);

function demoWorkbench(products: CreatorProduct[], collaborations: Collaboration[], hosts: HostBusiness[], creators: CreatorProfile[]) {
  const recipeVersions: RecipeVersion[] = clone(INITIAL_RECIPE_VERSIONS);
  const template = recipeVersions[0];
  products.forEach((product, index) => {
    if (recipeVersions.some(v => v.productId === product.id && v.versionNumber === product.currentRecipeVersion)) return;
    const creator = creators.find(c => c.id === product.creatorId);
    const cost = product.estimatedUnitCostKwd || 0.8;
    recipeVersions.push({
      ...clone(template),
      id: `rv_demo_${product.id}`,
      productId: product.id,
      versionNumber: product.currentRecipeVersion || 'V1.0',
      createdById: creator?.userId || template.createdById,
      createdAt: ago(20 + (index % 15)),
      yield: 12,
      batchSize: tr('دفعة 12 وحدة — {0}', product.publicName),
      ingredients: [
        { name: tr('المكوّن الأساسي'), quantity: 1, unit: tr('كجم'), estimatedCostKwd: kwd(cost * 5) },
        { name: tr('سمن بلدي / زيت'), quantity: 250, unit: tr('جم'), estimatedCostKwd: kwd(cost * 2) },
        { name: tr('خلطة {0} الخاصة', creator?.displayName || tr('المبدع')), quantity: 40, unit: tr('جم'), estimatedCostKwd: kwd(cost * 3), isSecretPart: true },
      ],
      preparationSteps: [tr('تجهيز المكوّنات بالأوزان المعتمدة.'), tr('التحضير حسب خطوات المبدع الموثقة.'), tr('فحص الجودة قبل التغليف.')],
      criticalSecrets: tr('نِسب خلطة {0} وتوقيت إضافتها.', product.publicName),
      equipmentNeeded: [tr('أفران غاز معتمدة')],
      qualityCheckpoints: [tr('اللون والقوام مطابقان للعينة المعتمدة'), tr('الوزن ضمن ±3%')],
      allergenNotes: product.category === 'مشروبات' ? tr('قد يحتوي على الحليب') : tr('يحتوي على الجلوتين وقد يحتوي على المكسرات'),
      changeLogNote: index % 2 ? tr('تعديل نسبة الملح بعد تجربة المختبر') : tr('النسخة المعتمدة للإنتاج التجاري'),
    });
  });

  const labBatches: LabBatch[] = [];
  const dealDecisions: DealDecision[] = [];
  const RESULTS = [tr('القوام ممتاز والطعم مطابق للعينة المنزلية.'), tr('يحتاج تقليل السكر 10% ليتماشى مع ذوق الفرع.'), tr('اللون أغمق من المطلوب — خفض حرارة الفرن 10 درجات.')];
  collaborations.forEach((col, index) => {
    const product = products.find(p => p.id === col.productId);
    const creator = creators.find(c => c.id === col.creatorId);
    const host = hosts.find(h => h.id === col.hostBusinessId);
    const version = product?.currentRecipeVersion || 'V1.0';
    if (reached(col.stage, 'TASTING_COMPLETED') || col.stage === 'ACCESS_GRANTED') {
      const count = col.stage === 'ACCESS_GRANTED' ? 1 : 2;
      for (let n = 0; n < count; n += 1) {
        const cost = kwd((product?.estimatedUnitCostKwd || 0.9) * (1.08 - n * 0.06));
        labBatches.push({
          id: `lab_demo_${col.id}_${n + 1}`,
          collaborationId: col.id,
          recipeVersion: version,
          batchDate: ago(14 - n * 5 - (index % 4)),
          yieldQuantity: 20 + n * 20,
          measuredCostKwd: cost,
          prepTimeMinutes: (product?.estimatedPrepTimeMinutes || 30) + (n ? 0 : 8),
          wastePercentage: n ? 4 : 9,
          tastingResult: RESULTS[(index + n) % RESULTS.length],
          photos: [],
          proposedChanges: n ? tr('لا تغييرات — جاهزة للإنتاج.') : tr('تثبيت درجة الحرارة وتقليل زمن الراحة.'),
          decision: n === count - 1 && count > 1 ? 'PRODUCTION_CANDIDATE' : 'APPROVE_NEXT',
          createdAt: ago(14 - n * 5 - (index % 4)),
        });
      }
    }
    const hostName = host ? tr('مدير {0}', host.commercialName) : tr('مدير المنشأة');
    const entries: Array<[DealDecision['category'], string, boolean]> = [
      ['MILESTONE', tr('بدء التعاون على {0} مع {1}.', product?.publicName || tr('المنتج'), creator?.displayName || tr('المبدع')), true],
      ['NOTE', tr('تم الاتفاق على تجربة أولى بكمية 20 وحدة في المطبخ المركزي.'), false],
    ];
    if (reached(col.stage, 'TASTING_COMPLETED')) entries.push(['DECISION', tr('نتيجة التذوق مقبولة — ننتقل لصياغة العرض التجاري.'), false]);
    if (reached(col.stage, 'OFFER_SENT')) entries.push(['RISK', tr('هامش المنشأة حساس لسعر الزعفران؛ نثبت السعر لـ3 أشهر.'), true]);
    entries.forEach(([category, text, byHost], n) => dealDecisions.push({
      id: `dd_demo_${col.id}_${n + 1}`,
      collaborationId: col.id,
      authorUserId: byHost ? (col.hostBusinessId === 'hb_main' ? 'usr_host_owner' : `usr_host_${hosts.findIndex(h => h.id === col.hostBusinessId) + 1}`) : (creator?.userId || 'usr_creator_main'),
      authorName: byHost ? hostName : (creator?.displayName || tr('المبدع')),
      authorRole: byHost ? 'HOST_OWNER' : 'CREATOR',
      text,
      category,
      createdAt: ago(18 - n * 3 - (index % 3)),
    }));
  });

  const challenges: Challenge[] = clone(INITIAL_CHALLENGES);
  const IDEAS: Array<[string, string, string, number, number]> = [
    [tr('تحدي حلى رمضان 2027'), tr('حلى كويتي يتحمّل التوصيل ويقدَّم في الغبقات.'), tr('حلويات'), 3.75, 1.1],
    [tr('تحدي فطور الدوام'), tr('فطيرة أو معجنات صباحية بسعر مناسب للموظفين.'), tr('مخبوزات'), 1.25, 0.35],
    [tr('تحدي مشروب الصيف'), tr('مشروب بارد تقليدي بلمسة جديدة بدون سكر مضاف.'), tr('مشروبات'), 1.9, 0.5],
    [tr('تحدي طبق الديوانية'), tr('طبق مشاركة للدواوين يُحضَّر بكميات.'), tr('وجبات'), 6.5, 2.0],
  ];
  hosts.filter(h => h.id !== 'hb_main').forEach((host, index) => {
    const [title, brief, category, price, ceiling] = pick(IDEAS, index);
    challenges.push({
      id: `ch_demo_${host.id}`,
      hostBusinessId: host.id,
      title: `${title} — ${host.commercialName}`,
      brief,
      category,
      targetPriceKwd: price,
      costCeilingKwd: ceiling,
      estimatedVolumeUnits: 150 + index * 50,
      deadline: ahead(10 + index * 3),
      equipmentAvailable: [tr('أفران غاز معتمدة'), tr('غرفة تبريد وتجميد')],
      dietaryConstraints: [tr('حلال معتمد')],
      exclusivityPreference: index % 2 === 0,
      status: index % 3 === 2 ? 'IN_REVIEW' : 'OPEN',
      createdAt: ago(3 + index),
    });
  });
  return { recipeVersions, labBatches, dealDecisions, challenges };
}


/* The commercial paper trail: offers, contracts, recipe-access grants, matches,
 * tasting sessions and compliance documents. The seed carried these for the
 * three founding deals only, so every other deal room read «لا يوجد عرض», the
 * admin access tab listed a single grant and the match engine showed 0%. Each
 * record below follows from the stage the collaboration already sits at. */
interface Deals {
  offers: OfferTerms[];
  contracts: Contract[];
  recipeGrants: RecipeAccessGrant[];
  matches: ProductMatch[];
  tastings: TastingSession[];
  compliance: ComplianceRequirement[];
}

const SCORERS: ReadonlyArray<readonly [string, string, string]> = [
  [tr('مطبخك يغطي معدات الوصفة'), tr('هامش الربح يتجاوز الحد الأدنى'), tr('الوصفة تنسجم مع هوية العلامة')],
  [tr('السعة اليومية تكفي الطلب المتوقع'), tr('السعر المستهدف قريب من سلة المنشأة'), tr('جمهور المنشأة يطابق جمهور المنتج')],
  [tr('ينقص معدة واحدة يمكن استئجارها'), tr('الهامش مقبول بعد التفاوض'), tr('قرب جغرافي من فروع المنشأة')],
];

function demoDeals(
  products: CreatorProduct[], collaborations: Collaboration[], hosts: HostBusiness[], creators: CreatorProfile[], accruals: Accrual[],
): Deals {
  const random = makeRandom(0x7d31);
  const offers: OfferTerms[] = clone(INITIAL_OFFERS);
  const contracts: Contract[] = clone(INITIAL_CONTRACTS);
  const recipeGrants: RecipeAccessGrant[] = clone(INITIAL_RECIPE_GRANTS);
  const tastings: TastingSession[] = [];
  const hostUserId = (hostId: string) => hostId === 'hb_main' ? 'usr_host_owner' : `usr_host_${hosts.findIndex(h => h.id === hostId) + 1}`;

  collaborations.forEach((col, index) => {
    const product = products.find(p => p.id === col.productId);
    const creator = creators.find(c => c.id === col.creatorId);
    const host = hosts.find(h => h.id === col.hostBusinessId);
    if (!product || !creator || !host) return;
    const seeded = offers.some(o => o.collaborationId === col.id);

    if (!seeded) {
      col.currentOffer = undefined;
      col.contract = undefined;
      col.offerHistory = [];
      const rank = STAGE_ORDER.indexOf(col.stage);
      if (rank >= STAGE_ORDER.indexOf('TASTING_COMPLETED')) {
        const accrual = accruals.find(a => a.collaborationId === col.id);
        const royalty = accrual?.royaltyRatePercent ?? 9 + Math.floor(random() * 6);
        const base = (status: OfferTerms['status'], version: number, senderRole: 'HOST' | 'CREATOR', days: number, price: number, rate: number): OfferTerms => ({
          id: `off_demo_${col.id}_v${version}`,
          version,
          collaborationId: col.id,
          senderRole,
          sellingPriceKwd: kwd(price),
          creatorRoyaltyModel: 'PERCENTAGE',
          creatorRoyaltyRatePercent: rate,
          fixedAmountPerUnitKwd: 0,
          platformFeePercent: 5,
          termMonths: [6, 12, 12, 18][index % 4],
          exclusivityType: product.acceptsExclusivity && index % 2 === 0 ? 'EXCLUSIVE' : 'NON_EXCLUSIVE',
          territory: tr('دولة الكويت'),
          channels: index % 3 === 0 ? ['DELIVERY', 'PICKUP', 'DINE_IN'] : ['DELIVERY', 'PICKUP'],
          minimumCommitmentUnits: 100 + (index % 5) * 100,
          notes: version === 1 ? tr('العرض الأول من المنشأة بعد نتيجة التذوق.') : tr('تعديل على نسبة العائد مقابل التزام أعلى بالكمية.'),
          status,
          createdAt: ago(days),
        });
        const history: OfferTerms[] = [];
        const price = product.targetSellingPriceKwd;
        if (col.stage === 'TASTING_COMPLETED') {
          history.push(base('PENDING', 1, 'HOST', 3, price, royalty));
        } else if (col.stage === 'OFFER_SENT') {
          history.push(base('COUNTERED', 1, 'HOST', 9, price, Math.max(5, royalty - 3)));
          history.push(base('PENDING', 2, 'CREATOR', 4, price, royalty));
        } else {
          history.push(base('COUNTERED', 1, 'HOST', 14, price, Math.max(5, royalty - 3)));
          history.push(base('ACCEPTED', 2, 'CREATOR', 8, price, royalty));
        }
        offers.push(...history);
        col.offerHistory = history;
        col.currentOffer = history[history.length - 1];
        if (rank >= STAGE_ORDER.indexOf('COMMERCIAL_AGREED')) {
          const signed = rank >= STAGE_ORDER.indexOf('SIGNED');
          const contract: Contract = {
            id: `ctr_demo_${col.id}`,
            collaborationId: col.id,
            versionNumber: 'V1.0',
            terms: col.currentOffer,
            creatorLegalName: creator.legalName,
            hostCommercialName: host.commercialName,
            contractPdfUrl: '#',
            creatorSignedAt: ago(6),
            creatorSignerIp: 'local-demo:creator',
            hostSignedAt: signed ? ago(5) : undefined,
            hostSignerIp: signed ? 'local-demo:host' : undefined,
            status: signed ? 'FULLY_SIGNED' : 'PENDING_HOST_SIGNATURE',
            createdAt: ago(7),
          };
          contracts.push(contract);
          col.contract = contract;
        }
      }
    }

    // Recipe access follows the pipeline: asked for at interest, granted from then on.
    if (!recipeGrants.some(g => g.productId === col.productId && g.hostBusinessId === col.hostBusinessId)) {
      const granted = STAGE_ORDER.indexOf(col.stage) >= STAGE_ORDER.indexOf('ACCESS_GRANTED');
      const lapsed = index % 11 === 4;
      recipeGrants.push({
        id: `grant_demo_${col.id}`,
        productId: col.productId,
        creatorId: col.creatorId,
        hostBusinessId: col.hostBusinessId,
        disclosureLevel: ([1, 2, 2, 3] as const)[index % 4],
        status: !granted ? 'REQUESTED' : lapsed ? 'REVOKED' : 'APPROVED',
        requestedByUserId: hostUserId(col.hostBusinessId),
        requestedAt: ago(24 - (index % 12)),
        grantedByUserId: granted ? creator.userId : undefined,
        grantedAt: granted ? ago(22 - (index % 12)) : undefined,
        expiresAt: granted && !lapsed ? ahead(40 + (index % 50)) : undefined,
        revokedAt: granted && lapsed ? ago(3) : undefined,
        purpose: tr('تجربة وإعداد {0} في مطبخ {1}.', product.publicName, host.commercialName),
      });
    }

    // Tasting sessions: planned while access is fresh, scored once tasting is done.
    if (!tastings.some(t => t.collaborationId === col.id) && (col.stage === 'ACCESS_GRANTED' || STAGE_ORDER.indexOf(col.stage) >= STAGE_ORDER.indexOf('TASTING_COMPLETED'))) {
      const done = col.stage !== 'ACCESS_GRANTED';
      const names: ReadonlyArray<readonly [string, string]> = [[tr('مدير المطبخ'), 'HOST_OPERATIONS'], [tr('رئيس الطهاة'), 'HOST_OPERATIONS'], [tr('مسؤول العلامة'), 'HOST_OWNER']];
      const scorecards = done ? names.map(([evaluatorName, evaluatorRole], n) => {
        const score = (offset: number) => Math.max(6, Math.min(10, 7 + Math.floor(random() * 3) + offset));
        const taste = score(n === 0 ? 1 : 0);
        const parts = [taste, score(0), score(-1), score(0), score(-1), score(0), score(0)];
        return {
          evaluatorName, evaluatorRole,
          tasteScore: parts[0], appearanceScore: parts[1], differentiationScore: parts[2], productionFeasibilityScore: parts[3],
          deliveryResilienceScore: parts[4], costPotentialScore: parts[5], brandFitScore: parts[6],
          overallScore: Number((parts.reduce((a, b) => a + b, 0) / parts.length).toFixed(1)),
          notes: [tr('الطعم مطابق للعينة والقوام ثابت.'), tr('قابل للتوسع بدون تغيير الخلطة.'), tr('يحتاج تغليفًا يحافظ على الحرارة أثناء التوصيل.')][n],
        };
      }) : [];
      tastings.push({
        id: `tast_demo_${col.id}`,
        collaborationId: col.id,
        hostBusinessId: col.hostBusinessId,
        location: tr('مطبخ {0} — {1}', host.commercialName, host.branches[0]?.area || tr('العاصمة')),
        date: done ? ago(16 - (index % 6)) : ahead(2 + (index % 5)),
        isBlindMode: index % 2 === 0,
        scorecards,
        aggregateOverallScore: done ? Number((scorecards.reduce((a, c) => a + c.overallScore, 0) / scorecards.length).toFixed(1)) : 0,
        status: done ? 'COMPLETED' : 'PLANNED',
      });
    }
  });

  // Match engine output: every open product against two verified hosts.
  const verified = hosts.filter(h => h.verificationStatus === 'VERIFIED');
  const matches: ProductMatch[] = [];
  products.filter(p => p.status === 'AVAILABLE_FOR_MATCHING').forEach((product, pi) => {
    [0, 1].forEach(offset => {
      const host = pick(verified, pi + offset * 3 + 1);
      const fit = () => 55 + Math.floor(random() * 43);
      const parts = { equipmentFit: fit(), marginFit: fit(), brandFit: fit(), capacityFit: fit(), priceFit: fit() };
      const overall = Math.round((parts.equipmentFit + parts.marginFit + parts.brandFit + parts.capacityFit + parts.priceFit) / 5);
      const [e, m, b] = pick(SCORERS, pi + offset);
      const col = collaborations.find(c => c.productId === product.id && c.hostBusinessId === host.id);
      matches.push({
        id: `match_demo_${pi + 1}_${offset + 1}`,
        productId: product.id,
        hostBusinessId: host.id,
        matchScore: {
          overallScore: overall, ...parts,
          tastingScore: col ? 78 + Math.floor(random() * 20) : undefined,
          demandSignalScore: 50 + Math.floor(random() * 45),
          explanationAr: tr('{0}؛ {1}؛ {2}.', e, m, b),
          explanationEn: 'Equipment, margin and brand fit were scored against the host profile.',
        },
        status: col ? (col.stage === 'INTEREST' ? 'INTEREST_EXPRESSED' : 'ACCESS_GRANTED') : (['DISCOVERED', 'DISCOVERED', 'INTEREST_EXPRESSED', 'DECLINED'] as const)[(pi + offset) % 4],
        createdAt: ago(1 + ((pi * 2 + offset) % 25)),
      });
    });
  });

  // Compliance documents for every host. The verified ones are in date (one is
  // Hosts that are still in verification carry the problem papers (one inside the
  // warning window, one rejected, one expired); a verified host with a lapsed paper
  // would contradict its own live launches.
  const DOCS: ReadonlyArray<readonly [ComplianceRequirement['documentType'], string, string]> = [
    ['COMMERCIAL_LICENSE', 'DEMO-LIC', tr('وزارة التجارة والصناعة — الكويت')],
    ['HEALTH_PERMIT', 'DEMO-HLT', tr('الهيئة العامة للغذاء والتغذية')],
    ['HYGIENE_CERT', 'DEMO-HYG', tr('بلدية الكويت — إدارة الرقابة الغذائية')],
    ['FIRE_SAFETY', 'DEMO-FIR', tr('الإدارة العامة للإطفاء')],
  ];
  const compliance: ComplianceRequirement[] = clone(INITIAL_COMPLIANCE);
  hosts.forEach((host, hi) => {
    DOCS.forEach(([documentType, prefix, issuingAuthority], di) => {
      if (compliance.some(c => c.hostBusinessId === host.id && c.documentType === documentType)) return;
      let expiresIn = 120 + ((hi * 37 + di * 53) % 260);
      let status: ComplianceRequirement['status'] = 'VALID';
      if (host.id === 'hb_demo_8' && di === 1) { expiresIn = 18; status = 'EXPIRING_SOON'; }
      if (host.id === 'hb_demo_6' && di === 3) status = 'REJECTED';
      if (host.id === 'hb_demo_6' && di === 2) { expiresIn = -12; status = 'EXPIRED'; }
      compliance.push({
        id: `comp_demo_${hi}_${di}`,
        hostBusinessId: host.id,
        documentType,
        documentNumber: `${prefix}-${String(40000 + hi * 311 + di * 97)}`,
        issuingAuthority,
        issueDate: ago(365 - expiresIn),
        expiryDate: expiresIn >= 0 ? ahead(expiresIn) : ago(-expiresIn),
        status,
        fileUrl: '#',
      });
    });
  });

  return { offers, contracts, recipeGrants, matches, tastings, compliance };
}

export interface DemoUniverse {
  users: User[];
  creators: CreatorProfile[];
  hosts: HostBusiness[];
  products: CreatorProduct[];
  collaborations: Collaboration[];
  launches: Launch[];
  orders: Order[];
  accruals: Accrual[];
  reviews: Review[];
  settlements: SettlementBatch[];
  disputes: DisputeCase[];
  auditLogs: AuditLog[];
  recipeVersions: RecipeVersion[];
  labBatches: LabBatch[];
  dealDecisions: DealDecision[];
  challenges: Challenge[];
  offers: OfferTerms[];
  contracts: Contract[];
  recipeGrants: RecipeAccessGrant[];
  matches: ProductMatch[];
  tastings: TastingSession[];
  compliance: ComplianceRequirement[];
}

let cached: DemoUniverse | null = null;

/** Built once per page load and shared by reference-free clones at each read site. */
export function buildDemoUniverse(): DemoUniverse {
  if (cached) return cached;
  const creators = demoCreators();
  const hosts = demoHosts();
  const products = demoProducts(creators);
  const trading = demoTrading(products, hosts, creators);
  const deals = demoDeals(products, trading.collaborations, hosts, creators, trading.accruals);
  const workbench = demoWorkbench(products, trading.collaborations, hosts, creators);
  cached = {
    ...workbench,
    ...deals,
    users: demoUsers(),
    creators,
    hosts,
    products,
    collaborations: trading.collaborations,
    launches: trading.launches,
    orders: trading.orders,
    accruals: trading.accruals,
    reviews: trading.reviews,
    settlements: trading.settlements,
    disputes: demoDisputes(trading.orders),
    auditLogs: trading.auditLogs,
  };
  return cached;
}
