import {
  User,
  CreatorProfile,
  HostBusiness,
  CreatorProduct,
  RecipeVersion,
  RecipeAccessGrant,
  ProductMatch,
  Challenge,
  TastingSession,
  Collaboration,
  OfferTerms,
  Contract,
  Launch,
  Order,
  Accrual,
  SettlementBatch,
  Review,
  ComplianceRequirement,
  DisputeCase,
  AuditLog,
  LabBatch
} from '../types/majal';
import { tr } from '../i18n';

export const INITIAL_USERS: User[] = [
  {
    id: 'usr_super_admin',
    name: tr('مشرف منصة مجال'),
    email: 'admin@example.test',
    phone: '+965 99999999',
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    avatar: ''
  },
  {
    id: 'usr_consumer_demo',
    name: tr('زائر مجال'),
    email: 'consumer@example.test',
    phone: '+965 50000000',
    role: 'CONSUMER',
    status: 'ACTIVE'
  },
  {
    // The public landing offers an "explore the admin layer" entry, and the demo role
    // switcher lists every role it finds here. Without an ADMIN account both silently
    // fall back to PUBLIC, because canAccessSurface('ADMIN') is evaluated against the
    // user that never changed. ADMIN is deliberately tenant-less: it governs compliance
    // and settlements across the platform and owns no creator or host record.
    id: 'usr_admin_ops',
    name: tr('أدمن التشغيل والامتثال'),
    email: 'admin@example.test',
    phone: '+965 50000001',
    role: 'ADMIN',
    status: 'ACTIVE'
  },
  {
    id: 'usr_creator_main',
    name: tr('أم عبدالله'),
    email: 'creator@example.test',
    phone: '+965 50000003',
    role: 'CREATOR',
    status: 'ACTIVE',
    creatorId: 'cr_main',
    avatar: ''
  },
  {
    id: 'usr_host_owner',
    name: tr('مالك مطابخ الديرة'),
    email: 'host-owner@example.test',
    phone: '+965 50000004',
    role: 'HOST_OWNER',
    status: 'ACTIVE',
    hostBusinessId: 'hb_main',
    avatar: ''
  },
  ...([
    ['usr_host_operations', tr('مسؤول التشغيل'), 'host-operations@example.test', '+965 50000005', 'HOST_OPERATIONS'],
    ['usr_host_chef', tr('شيف المنشأة'), 'host-chef@example.test', '+965 50000006', 'HOST_CHEF'],
    ['usr_host_finance', tr('مسؤول المالية'), 'host-finance@example.test', '+965 50000007', 'HOST_FINANCE'],
    ['usr_host_marketing', tr('مسؤول التسويق'), 'host-marketing@example.test', '+965 50000008', 'HOST_MARKETING'],
    ['usr_host_support', tr('مسؤول الدعم'), 'host-support@example.test', '+965 50000009', 'HOST_SUPPORT']
  ] as const).map(([id, name, email, phone, role]) => ({
    id,
    name,
    email,
    phone,
    role,
    status: 'ACTIVE' as const,
    hostBusinessId: 'hb_main'
  }))
];

export const INITIAL_CREATORS: CreatorProfile[] = [
  {
    id: 'cr_main',
    userId: 'usr_creator_main',
    displayName: tr('أم عبدالله'),
    legalName: tr('صاحبة مشروع منزلي مرخّص'),
    creatorType: 'CREATOR',
    specialty: tr('حلويات كويتية تقليدية بوصفات عائلية'),
    bio: tr('حساب عرض ببيانات مصطنعة لاختبار رحلة المبدع قبل ربط الهوية الخلفية.'),
    region: tr('حولي، الكويت'),
    completionScore: 100,
    badges: ['SIGNATURE_CREATOR'],
    unitsSold: 0,
    repeatPurchaseRate: 0,
    story: tr('وصفات انتقلت في البيت من جيل لجيل، وتستحق تُطبخ بكميات تجارية بدون ما تفقد طعمها.'),
    isAvailableForMatching: true,
    hasSecretRecipe: true,
    avatarUrl: '',
    createdAt: new Date().toISOString()
  }
];

export const INITIAL_HOSTS: HostBusiness[] = [
  {
    id: 'hb_main',
    commercialName: tr('مطابخ الديرة المركزية'), 
    businessType: 'CENTRAL_KITCHEN',
    commercialRegistrationNo: 'DEMO-ONLY-0001',
    verificationStatus: 'VERIFIED',
    branches: [
      { id: 'br_cap', name: tr('فرع الشرق'), area: tr('العاصمة'), isActive: true },
      { id: 'br_haw', name: tr('فرع السالمية'), area: tr('حولي'), isActive: true },
      { id: 'br_frw', name: tr('فرع الفروانية'), area: tr('الفروانية'), isActive: true }
    ],
    capabilities: {
      equipment: [tr('أفران غاز معتمدة'), tr('قدور مجبوس صناعية'), tr('قلايات أوتوماتيكية'), tr('غرفة تبريد وتجميد')],
      cuisines: [tr('حلويات كويتية'), tr('مخبوزات وفطائر'), tr('أكل كويتي بيتي')],
      dietary: [tr('حلال معتمد'), tr('خيارات خالية من الجلوتين')],
      packaging: [tr('تغليف حراري معتمد'), tr('علب كرتون صديقة للبيئة')],
      storage: [tr('مستودع جاف'), tr('غرفة تجميد -18C')],
      batchCapacityMin: 10,
      batchCapacityMax: 500,
      serviceModels: ['DELIVERY', 'PICKUP'],
      priceBand: '2.5 - 8.0 KWD',
      leadTimeDays: 2
    },
    brandPositioning: tr('مطبخ مركزي كويتي مرخّص، يشغّل وصفات المبدعين بمعايير سلامة غذائية عالية'),
    targetAudience: tr('بيوت الكويت، الدواوين والمناسبات، ومنصات التوصيل المحلية'),
    contacts: [
      { name: tr('مدير تشغيل مطابخ الديرة'), role: tr('مدير العمليات'), phone: '+965 50000004', email: 'host@example.test' }
    ],
    logoUrl: '',
    createdAt: new Date().toISOString()
  }
];

// Clean seeded collections ready for immediate interactive demo and live display
export const INITIAL_PRODUCTS: CreatorProduct[] = [
  {
    id: 'prod_qurs_ageili',
    creatorId: 'cr_main',
    internalName: tr('قرص عقيلي بالزعفران والهيل'),
    publicName: tr('قرص عقيلي — وصفة بيت كويتية'),
    category: tr('حلويات'),
    shortDescription: tr('قرص عقيلي كويتي هش بالزعفران والهيل، بوجه ذهبي وسمسم محمّص.'),
    story: tr('وصفة عائلية تُخبز في البيوت الكويتية من زمان، بنسبة زعفران وهيل ما تتغير.'),
    status: 'AVAILABLE_FOR_MATCHING',
    mediaUrls: ['/dishes/qurs-ageili.svg'],
    generalIngredients: [tr('دقيق فاخر'), tr('زعفران'), tr('هيل ناعم'), tr('زبدة نقية'), tr('سمسم'), tr('ماء ورد')],
    allergens: [tr('سمسم'), tr('حليب'), tr('جلوتين'), tr('بيض')],
    dietaryTags: [tr('حلال'), tr('بدون حافظة')],
    servingSize: tr('قرص (180 جرام)'),
    shelfLife: tr('3 أيام في درجة حرارة الغرفة / 7 أيام تبريد'),
    estimatedPrepTimeMinutes: 25,
    estimatedUnitCostKwd: 1.150,
    targetSellingPriceKwd: 4.500,
    expectedEquipment: [tr('أفران غاز معتمدة'), tr('خلاط عجين صناعي')],
    isSecretRecipe: true,
    acceptsExclusivity: true,
    desiredPartnershipType: 'PERCENTAGE_ROYALTY',
    createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    currentRecipeVersion: 'V1.0'
  },
  {
    id: 'prod_machboos',
    creatorId: 'cr_main',
    internalName: tr('مجبوس دجاج كويتي — وجبة جاهزة'),
    publicName: tr('مجبوس دجاج بالبهارات الكويتية'),
    category: tr('وجبات'),
    shortDescription: tr('مجبوس دجاج كويتي بأرز بسمتي وبهارات محمّصة في البيت، مع دقّوس جانبي.'),
    story: tr('أكل كويتي بيتي يوصل البيوت جاهز، بنفس خلطة البهارات اللي تتحمّص كل أسبوع.'),
    status: 'AVAILABLE_FOR_MATCHING',
    mediaUrls: ['/dishes/machboos.svg'],
    generalIngredients: [tr('دجاج طازج'), tr('أرز بسمتي'), tr('بهارات مجبوس محمّصة'), tr('لومي أسود'), tr('دقّوس طماطم')],
    allergens: [],
    dietaryTags: [tr('حلال')],
    servingSize: tr('وجبة فردية (450 جرام)'),
    shelfLife: tr('يومان تبريد / 30 يومًا تجميد'),
    estimatedPrepTimeMinutes: 45,
    estimatedUnitCostKwd: 1.100,
    targetSellingPriceKwd: 3.250,
    expectedEquipment: [tr('قدور مجبوس صناعية'), tr('غرفة تبريد وتجميد')],
    isSecretRecipe: true,
    acceptsExclusivity: true,
    desiredPartnershipType: 'PERCENTAGE_ROYALTY',
    createdAt: new Date(Date.now() - 20 * 86400000).toISOString(),
    currentRecipeVersion: 'V1.2'
  },
  {
    id: 'prod_sobia',
    creatorId: 'cr_main',
    internalName: tr('سوبيا كويتية بالتمر'),
    publicName: tr('سوبيا الديرة — تمر وهيل'),
    category: tr('مشروبات'),
    shortDescription: tr('سوبيا كويتية باردة محلّاة بالتمر مع هيل، تُعبّأ طازجة يوميًا.'),
    story: tr('مشروب رمضان الكويتي، بنفس الطعم البيتي بدل النكهات الصناعية.'),
    status: 'AVAILABLE_FOR_MATCHING',
    mediaUrls: ['/dishes/sobia.svg'],
    generalIngredients: [tr('خبز أسمر'), tr('تمر خلاص'), tr('هيل'), tr('سكر'), tr('ماء')],
    allergens: [tr('جلوتين')],
    dietaryTags: [tr('حلال'), tr('نباتي'), tr('طازج')],
    servingSize: tr('قارورة 500 مل'),
    shelfLife: tr('3 أيام تبريد'),
    estimatedPrepTimeMinutes: 20,
    estimatedUnitCostKwd: 0.650,
    targetSellingPriceKwd: 2.250,
    expectedEquipment: [tr('خلاط صناعي'), tr('غرفة تبريد وتجميد')],
    isSecretRecipe: false,
    acceptsExclusivity: false,
    desiredPartnershipType: 'PERCENTAGE_ROYALTY',
    createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
    currentRecipeVersion: 'V1.0'
  }
];

export const INITIAL_RECIPE_VERSIONS: RecipeVersion[] = [
  {
    id: 'rv_qurs_ageili_1',
    productId: 'prod_qurs_ageili',
    versionNumber: 'V1.0',
    createdById: 'usr_creator_main',
    createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    yield: 10,
    batchSize: tr('دفعة 10 أقراص'),
    ingredients: [
      { name: tr('دقيق فاخر'), quantity: 1, unit: tr('كجم'), estimatedCostKwd: 0.450 },
      { name: tr('زبدة نقية'), quantity: 300, unit: tr('جم'), estimatedCostKwd: 1.100 },
      { name: tr('خلطة الزعفران والهيل وماء الورد'), quantity: 40, unit: tr('جم'), estimatedCostKwd: 2.400, isSecretPart: true }
    ],
    preparationSteps: [
      tr('نقع الزعفران في ماء الورد الدافئ قبل العجن بساعة.'),
      tr('عجن الدقيق مع الزبدة والبيض حتى تتماسك العجينة.'),
      tr('تشكيل الأقراص ورشّ السمسم على الوجه.'),
      tr('الخبز في فرن معتمد على 180 مئوية لمدة 20 دقيقة حتى يذهب الوجه.')
    ],
    criticalSecrets: tr('نسبة الزعفران للهيل، ومدة نقعه في ماء الورد قبل العجن.'),
    equipmentNeeded: [tr('أفران غاز معتمدة')],
    qualityCheckpoints: [tr('اللون الذهبي متناسق'), tr('درجة الرطوبة الداخلية بين 18-22%')],
    allergenNotes: tr('تحتوي على الحليب والسمسم والجلوتين والبيض'),
    changeLogNote: tr('النسخة المعتمدة الأولى للإنتاج التجاري')
  }
];

export const INITIAL_RECIPE_GRANTS: RecipeAccessGrant[] = [
  {
    id: 'grant_1',
    productId: 'prod_qurs_ageili',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    disclosureLevel: 2,
    status: 'APPROVED',
    requestedByUserId: 'usr_host_owner',
    requestedAt: new Date(Date.now() - 25 * 86400000).toISOString(),
    grantedByUserId: 'usr_creator_main',
    grantedAt: new Date(Date.now() - 24 * 86400000).toISOString(),
    expiresAt: new Date(Date.now() + 60 * 86400000).toISOString(),
    purpose: tr('إعداد وتشغيل المنتج في المطبخ السحابي لفرع السالمية.')
  }
];

export const INITIAL_MATCHES: ProductMatch[] = [];

export const INITIAL_CHALLENGES: Challenge[] = [
  {
    id: 'ch_1',
    hostBusinessId: 'hb_main',
    title: tr('تحدي ابتکار حلى كويتي حصري لموسم 2026'),
    brief: tr('نبحث عن مبدع يقدم حلى شرقي أو غربي مبتكر بنكهة كويتية مميزة قابلة للتوصيل السريع دون أن تتأثر جودتها.'),
    category: tr('حلويات'),
    targetPriceKwd: 4.500,
    costCeilingKwd: 1.300,
    estimatedVolumeUnits: 300,
    deadline: new Date(Date.now() + 15 * 86400000).toISOString(),
    equipmentAvailable: [tr('أفران غاز معتمدة'), tr('خلاط كيك صناعي'), tr('غرفة تبريد وتجميد')],
    dietaryConstraints: [tr('حلال معتمد')],
    exclusivityPreference: true,
    status: 'OPEN',
    createdAt: new Date(Date.now() - 5 * 86400000).toISOString()
  },
  {
    id: 'ch_2',
    hostBusinessId: 'hb_main',
    title: tr('تحدي الأكل الكويتي الجاهز'),
    brief: tr('مطلوب طبق كويتي بيتي يتحمّل التحضير بكميات والتوصيل خلال 30 دقيقة بدون ما يفقد طعمه.'),
    category: tr('وجبات'),
    targetPriceKwd: 3.500,
    costCeilingKwd: 1.100,
    estimatedVolumeUnits: 500,
    deadline: new Date(Date.now() + 20 * 86400000).toISOString(),
    equipmentAvailable: [tr('صاج جريل عالي التحمل'), tr('قلايات أوتوماتيكية')],
    dietaryConstraints: [tr('حلال معتمد')],
    exclusivityPreference: false,
    status: 'OPEN',
    createdAt: new Date(Date.now() - 8 * 86400000).toISOString()
  }
];

export const INITIAL_TASTINGS: TastingSession[] = [];
export const INITIAL_LAB_BATCHES: LabBatch[] = [];

// Every LIVE launch in this demo must be able to prove the full chain that the
// platform promises — «لا إطلاق يتجاوز الحماية أو العقد». A launch cannot exist
// without an ACCEPTED offer and a FULLY_SIGNED contract behind it, otherwise the
// Digital Twin, the Deal Room and the Super Admin counters expose a contradiction
// (LIVE launches with zero signed contracts). These records close that gap so the
// seeded story is internally consistent end to end.
const acceptedOffer = (
  id: string,
  collaborationId: string,
  sellingPriceKwd: number,
  royaltyPercent: number,
  exclusive: boolean,
  minimumCommitmentUnits: number,
  createdDaysAgo: number
): OfferTerms => ({
  id,
  version: 1,
  collaborationId,
  senderRole: 'HOST',
  sellingPriceKwd,
  creatorRoyaltyModel: 'PERCENTAGE',
  creatorRoyaltyRatePercent: royaltyPercent,
  fixedAmountPerUnitKwd: 0,
  platformFeePercent: 5,
  termMonths: 12,
  exclusivityType: exclusive ? 'EXCLUSIVE' : 'NON_EXCLUSIVE',
  territory: tr('دولة الكويت'),
  channels: ['DELIVERY', 'PICKUP'],
  minimumCommitmentUnits,
  notes: tr('عرض تجاري معتمد للعرض التجريبي — يعكس الشروط التي بُني عليها الإطلاق.'),
  status: 'ACCEPTED',
  createdAt: new Date(Date.now() - createdDaysAgo * 86400000).toISOString()
});

const signedContract = (
  id: string,
  collaborationId: string,
  terms: OfferTerms,
  signedDaysAgo: number
): Contract => ({
  id,
  collaborationId,
  versionNumber: 'V1.0',
  terms,
  creatorLegalName: tr('مبدع طهي معتمد'),
  hostCommercialName: tr('المطبخ السحابي المرخص — الكويت'),
  contractPdfUrl: '#',
  creatorSignedAt: new Date(Date.now() - signedDaysAgo * 86400000).toISOString(),
  creatorSignerIp: 'local-demo:creator',
  hostSignedAt: new Date(Date.now() - signedDaysAgo * 86400000).toISOString(),
  hostSignerIp: 'local-demo:host',
  status: 'FULLY_SIGNED',
  createdAt: new Date(Date.now() - (signedDaysAgo + 1) * 86400000).toISOString()
});

const offerQursAgeili = acceptedOffer('off_qurs_ageili', 'col_qurs_ageili', 4.5, 13, true, 100, 22);
const offerMachboos = acceptedOffer('off_machboos', 'col_machboos', 3.25, 13, false, 500, 13);
const offerSobia = acceptedOffer('off_sobia', 'col_sobia', 2.25, 13, false, 200, 8);

const contractQursAgeili = signedContract('ctr_qurs_ageili', 'col_qurs_ageili', offerQursAgeili, 21);
const contractMachboos = signedContract('ctr_machboos', 'col_machboos', offerMachboos, 12);
const contractSobia = signedContract('ctr_sobia', 'col_sobia', offerSobia, 7);

export const INITIAL_OFFERS: OfferTerms[] = [offerQursAgeili, offerMachboos, offerSobia];
export const INITIAL_CONTRACTS: Contract[] = [contractQursAgeili, contractMachboos, contractSobia];

export const INITIAL_COLLABORATIONS: Collaboration[] = [
  {
    id: 'col_qurs_ageili',
    productId: 'prod_qurs_ageili',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    stage: 'LIVE',
    currentOffer: offerQursAgeili,
    offerHistory: [offerQursAgeili],
    contract: contractQursAgeili,
    createdAt: new Date(Date.now() - 25 * 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 2 * 86400000).toISOString()
  },
  {
    id: 'col_machboos',
    productId: 'prod_machboos',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    stage: 'LIVE',
    currentOffer: offerMachboos,
    offerHistory: [offerMachboos],
    contract: contractMachboos,
    createdAt: new Date(Date.now() - 15 * 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 1 * 86400000).toISOString()
  },
  {
    id: 'col_sobia',
    productId: 'prod_sobia',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    stage: 'LIVE',
    currentOffer: offerSobia,
    offerHistory: [offerSobia],
    contract: contractSobia,
    createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 1 * 86400000).toISOString()
  }
];

export const INITIAL_LAUNCHES: Launch[] = [
  {
    id: 'launch_date_cake',
    collaborationId: 'col_qurs_ageili',
    productId: 'prod_qurs_ageili',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    launchType: 'LIMITED_DROP',
    title: tr('إطلاق قرص عقيلي — وصفة بيت كويتية'),
    sellingPriceKwd: 4.500,
    quantityCapUnits: 100,
    unitsSold: 82,
    branches: ['br_cap', 'br_haw'],
    startDate: new Date(Date.now() - 5 * 86400000).toISOString(),
    endDate: new Date(Date.now() + 10 * 86400000).toISOString(),
    status: 'LIVE',
    gateChecklist: {
      hostVerified: true,
      requiredDocsValid: true,
      contractSigned: true,
      productionRecipeApproved: true,
      productNamePriceApproved: true,
      allergensCompleted: true,
      packagingDataCompleted: true,
      productionLocationSelected: true,
      branchAvailabilitySelected: true,
      settlementConfigApproved: true,
      photosReady: true,
      allRequirementsPassed: true
    },
    createdAt: new Date(Date.now() - 5 * 86400000).toISOString()
  },
  {
    id: 'launch_wagyu_burger',
    collaborationId: 'col_machboos',
    productId: 'prod_machboos',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    launchType: 'PERMANENT_MENU',
    title: tr('إطلاق مجبوس دجاج بالبهارات الكويتية'),
    sellingPriceKwd: 3.250,
    quantityCapUnits: 500,
    unitsSold: 240,
    branches: ['br_cap'],
    startDate: new Date(Date.now() - 12 * 86400000).toISOString(),
    status: 'PERMANENT',
    gateChecklist: {
      hostVerified: true,
      requiredDocsValid: true,
      contractSigned: true,
      productionRecipeApproved: true,
      productNamePriceApproved: true,
      allergensCompleted: true,
      packagingDataCompleted: true,
      productionLocationSelected: true,
      branchAvailabilitySelected: true,
      settlementConfigApproved: true,
      photosReady: true,
      allRequirementsPassed: true
    },
    createdAt: new Date(Date.now() - 12 * 86400000).toISOString()
  },
  {
    id: 'launch_mango_pistachio',
    collaborationId: 'col_sobia',
    productId: 'prod_sobia',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    launchType: 'LIMITED_DROP',
    title: tr('إطلاق سوبيا الديرة — تمر وهيل'),
    sellingPriceKwd: 2.250,
    quantityCapUnits: 200,
    unitsSold: 115,
    branches: ['br_haw'],
    startDate: new Date(Date.now() - 3 * 86400000).toISOString(),
    endDate: new Date(Date.now() + 7 * 86400000).toISOString(),
    status: 'LIVE',
    gateChecklist: {
      hostVerified: true,
      requiredDocsValid: true,
      contractSigned: true,
      productionRecipeApproved: true,
      productNamePriceApproved: true,
      allergensCompleted: true,
      packagingDataCompleted: true,
      productionLocationSelected: true,
      branchAvailabilitySelected: true,
      settlementConfigApproved: true,
      photosReady: true,
      allRequirementsPassed: true
    },
    createdAt: new Date(Date.now() - 3 * 86400000).toISOString()
  }
];

export const INITIAL_ORDERS: Order[] = [
  {
    id: 'ord_101',
    launchId: 'launch_date_cake',
    productId: 'prod_qurs_ageili',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    branchId: 'br_cap',
    acquisitionSource: 'CREATOR',
    customerName: tr('محمد الكندري'),
    customerPhone: '+965 90001122',
    grossAmountKwd: 4.500,
    unitsCount: 1,
    creatorRoyaltyKwd: 0.585,
    platformFeeKwd: 0.225,
    hostNetKwd: 3.690,
    status: 'COMPLETED',
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString()
  },
  {
    id: 'ord_102',
    launchId: 'launch_wagyu_burger',
    productId: 'prod_machboos',
    creatorId: 'cr_main',
    hostBusinessId: 'hb_main',
    branchId: 'br_cap',
    acquisitionSource: 'MAJAL',
    customerName: tr('سارة العتيبي'),
    customerPhone: '+965 90003344',
    grossAmountKwd: 6.500,
    unitsCount: 2,
    creatorRoyaltyKwd: 0.845,
    platformFeeKwd: 0.325,
    hostNetKwd: 5.330,
    status: 'COMPLETED',
    createdAt: new Date(Date.now() - 1 * 86400000).toISOString()
  }
];

export const INITIAL_ACCRUALS: Accrual[] = [
  {
    id: 'acc_1',
    creatorId: 'cr_main',
    collaborationId: 'col_qurs_ageili',
    orderId: 'ord_101',
    grossSaleKwd: 4.500,
    royaltyRatePercent: 13,
    accruedAmountKwd: 0.585,
    settlementStatus: 'SETTLEMENT_ELIGIBLE',
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString()
  },
  {
    id: 'acc_2',
    creatorId: 'cr_main',
    collaborationId: 'col_machboos',
    orderId: 'ord_102',
    grossSaleKwd: 6.500,
    royaltyRatePercent: 13,
    accruedAmountKwd: 0.845,
    settlementStatus: 'SETTLEMENT_ELIGIBLE',
    createdAt: new Date(Date.now() - 1 * 86400000).toISOString()
  }
];

export const INITIAL_SETTLEMENTS: SettlementBatch[] = [];

export const INITIAL_REVIEWS: Review[] = [
  {
    id: 'rev_1',
    launchId: 'launch_date_cake',
    productId: 'prod_qurs_ageili',
    creatorId: 'cr_main',
    customerName: tr('عبدالله المطيري'),
    tasteRating: 5,
    valueRating: 5,
    portionRating: 5,
    wouldBuyAgain: true,
    comment: tr('قرص عقيلي خيالي وطازج! الزعفران مع الهيل خلطة كويتية جبارة، ووجهه ذهبي ومقرمش.'),
    keepItVote: true,
    isVerifiedPurchase: true,
    createdAt: new Date(Date.now() - 1 * 86400000).toISOString()
  },
  {
    id: 'rev_2',
    launchId: 'launch_wagyu_burger',
    productId: 'prod_machboos',
    creatorId: 'cr_main',
    customerName: tr('فاطمة العلي'),
    tasteRating: 5,
    valueRating: 4,
    portionRating: 5,
    wouldBuyAgain: true,
    comment: tr('المجبوس طلع مثل البيت، والتغليف وصل حار ومرتّب.'),
    keepItVote: true,
    isVerifiedPurchase: true,
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString()
  }
];

export const INITIAL_COMPLIANCE: ComplianceRequirement[] = [
  {
    id: 'comp_1',
    hostBusinessId: 'hb_main',
    documentType: 'COMMERCIAL_LICENSE',
    documentNumber: 'KWT-BUS-88392',
    issuingAuthority: tr('وزارة التجارة والصناعة — الكويت'),
    issueDate: new Date(Date.now() - 180 * 86400000).toISOString(),
    expiryDate: new Date(Date.now() + 185 * 86400000).toISOString(),
    status: 'VALID',
    fileUrl: '#'
  },
  {
    id: 'comp_2',
    hostBusinessId: 'hb_main',
    documentType: 'HEALTH_PERMIT',
    documentNumber: 'KWT-HLT-49201',
    issuingAuthority: tr('الهيئة العامة للغذاء والتغذية'),
    issueDate: new Date(Date.now() - 120 * 86400000).toISOString(),
    expiryDate: new Date(Date.now() + 245 * 86400000).toISOString(),
    status: 'VALID',
    fileUrl: '#'
  }
];

export const INITIAL_DISPUTES: DisputeCase[] = [];

export const INITIAL_AUDIT_LOGS: AuditLog[] = [
  {
    id: `log_init_${Date.now()}`,
    timestamp: new Date().toISOString(),
    actorUserId: 'system-demo',
    actorName: tr('نظام العرض المحلي'),
    actorRole: 'ADMIN',
    action: 'PLATFORM_POLICY_CHANGED',
    entityType: 'DATABASE',
    entityId: 'local-demo',
    details: tr('تمت تهيئة جلسة عرض محلية ببيانات مصطنعة. لا تمثل هذه السجلات حالة إنتاجية.'),
    ipAddress: '127.0.0.1'
  }
];
