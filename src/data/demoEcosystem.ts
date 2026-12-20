/**
 * The demo ecosystem: suppliers, their offerings, Kuwaiti job posts and the
 * applications against them.
 *
 * Everywhere else the demo runs on the local store, but this layer is fetched
 * straight from `/api/v1/ecosystem`, and inside a demo tab there is no session
 * cookie — so the supplier portal opened on "تعذّر فتح ملف المورد", the admin
 * approvals tab on an error, and the jobs board and supplier directory simply
 * vanished. `ecosystemClient` routes to this module only when `IS_DEMO_MODE`
 * is on; live accounts never reach it.
 *
 * Everyone below is invented. Employers are the same hosts the demo universe
 * already seeds (hb_main, hb_demo_*), so a job posted by «مخبز السالمية الحديث»
 * in the jobs board is the same host a creator meets in the marketplace.
 */
import type { KuwaitiJobApplication, KuwaitiJobPost, SupplierOffering, SupplierProfile } from '../types/majal';
import { tr } from '../i18n';

const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day).toISOString();

export const DEMO_SUPPLIER_ID = 'sup_demo_main';
export const DEMO_SUPPLIER_USER_ID = 'usr_supplier_demo';

function seedSuppliers(): SupplierProfile[] {
  return [
    { id: DEMO_SUPPLIER_ID, commercialName: tr('مؤسسة الخليج لمواد التغليف'), category: tr('تغليف غذائي'), verificationStatus: 'VERIFIED', commercialRegistrationNo: 'DEMO-SUP-4471', description: tr('علب كرتون مطبوعة، أكياس ورقية مبطنة، وملصقات مكوّنات ومسببات حساسية مطابقة لاشتراطات الهيئة العامة للغذاء.'), region: tr('الري، العاصمة'), contactPhone: '+965 2245 1180', contactEmail: 'sales@gulfpack.demo.majal.test', reviewedAt: ago(40), createdAt: ago(75), updatedAt: ago(3) },
    { id: 'sup_demo_2', commercialName: tr('مزارع الوفرة للتمور'), category: tr('تمور ومكونات'), verificationStatus: 'VERIFIED', commercialRegistrationNo: 'DEMO-SUP-3120', description: tr('تمر خلاص وسكري ومعجون تمر للمعمول والسوبيا، بشحنات أسبوعية مبرّدة.'), region: tr('الوفرة، الأحمدي'), contactPhone: '+965 2398 7741', contactEmail: 'orders@wafra-dates.demo.majal.test', reviewedAt: ago(52), createdAt: ago(90), updatedAt: ago(6) },
    { id: 'sup_demo_3', commercialName: tr('بهارات السوق المباركية'), category: tr('بهارات وتوابل'), verificationStatus: 'VERIFIED', commercialRegistrationNo: 'DEMO-SUP-2088', description: tr('هيل وزعفران وبهارات مجبوس مطحونة حسب الطلب مع شهادة مصدر لكل دفعة.'), region: tr('المباركية، العاصمة'), contactPhone: '+965 2241 6602', contactEmail: 'hello@mubarakiya-spice.demo.majal.test', reviewedAt: ago(33), createdAt: ago(61), updatedAt: ago(2) },
    { id: 'sup_demo_4', commercialName: tr('الشويخ للتبريد والنقل'), category: tr('لوجستيات مبرّدة'), verificationStatus: 'PENDING', commercialRegistrationNo: 'DEMO-SUP-5530', description: tr('نقل مبرّد من المطابخ المركزية إلى الفروع خلال نافذة 90 دقيقة داخل الكويت.'), region: tr('الشويخ الصناعية'), contactPhone: '+965 2481 3307', contactEmail: 'fleet@shuwaikh-cold.demo.majal.test', reviewedAt: null, createdAt: ago(4), updatedAt: ago(1) },
    { id: 'sup_demo_5', commercialName: tr('ألبان الصبية'), category: tr('ألبان ومنتجات طازجة'), verificationStatus: 'PENDING', commercialRegistrationNo: 'DEMO-SUP-6012', description: tr('لبن وقشطة وزبدة بلدية يومية للمخابز والمطابخ المركزية.'), region: tr('الصبية، الجهراء'), contactPhone: '+965 2455 0194', contactEmail: 'supply@subiya-dairy.demo.majal.test', reviewedAt: null, createdAt: ago(2), updatedAt: ago(2) },
    { id: 'sup_demo_6', commercialName: tr('معدات الفحيحيل للمطابخ'), category: tr('معدات مطابخ'), verificationStatus: 'NEEDS_ACTION', commercialRegistrationNo: 'DEMO-SUP-7408', description: tr('أفران حجرية وخلاطات صناعية وصيانة دورية للمطابخ المركزية.'), region: tr('الفحيحيل، الأحمدي'), contactPhone: '+965 2391 5520', contactEmail: 'service@fahaheel-kitchens.demo.majal.test', adminNote: tr('يرجى رفع صورة سارية من الترخيص التجاري.'), reviewedAt: ago(5), createdAt: ago(12), updatedAt: ago(5) },
  ];
}

function seedOfferings(): SupplierOffering[] {
  const o = (id: string, supplierId: string, name: string, category: string, description: string, unit: string, minOrderQty: number, leadTimeDays: number, priceFromFils: number | null, age: number, status: SupplierOffering['status'] = 'ACTIVE'): SupplierOffering =>
    ({ id, supplierId, name, category, description, unit, minOrderQty, leadTimeDays, priceFromFils, status, createdAt: ago(age), updatedAt: ago(Math.max(0, age - 3)) });
  return [
    o('off_demo_1', DEMO_SUPPLIER_ID, tr('علبة قرص عقيلي مطبوعة (12 حبة)'), tr('تغليف'), tr('كرتون مقوّى بطباعة ذهبية ونافذة شفافة، مع مساحة لملصق المكوّنات.'), tr('علبة'), 500, 7, 185, 60),
    o('off_demo_2', DEMO_SUPPLIER_ID, tr('كيس ورقي مبطّن للمخبوزات'), tr('تغليف'), tr('كيس ورقي مقاوم للدهون مناسب للمعجنات الحارة.'), tr('كيس'), 1000, 4, 42, 44),
    o('off_demo_3', DEMO_SUPPLIER_ID, tr('ملصقات مكوّنات ومسببات حساسية'), tr('ملصقات'), tr('ملصق عربي/إنجليزي مطابق للاشتراطات، يطبع من بيانات المنتج في مجال.'), tr('ملصق'), 2000, 3, 12, 30),
    o('off_demo_4', DEMO_SUPPLIER_ID, tr('كوب سوبيا مع غطاء محكم'), tr('تغليف'), tr('كوب 400 مل بغطاء مانع للتسرب للمشروبات الباردة.'), tr('كوب'), 800, 6, 95, 21, 'PAUSED'),
    o('off_demo_5', 'sup_demo_2', tr('معجون تمر خلاص'), tr('تمور'), tr('معجون تمر ناعم لحشوة المعمول، بدون سكر مضاف.'), tr('كغ'), 25, 5, 1450, 70),
    o('off_demo_6', 'sup_demo_2', tr('تمر سكري فاخر'), tr('تمور'), tr('سكري منتقى للتقديم والضيافة.'), tr('كغ'), 20, 3, 2250, 48),
    o('off_demo_7', 'sup_demo_3', tr('هيل مطحون طازج'), tr('بهارات'), tr('هيل أخضر يطحن يوم الشحن.'), tr('كغ'), 2, 2, 9800, 55),
    o('off_demo_8', 'sup_demo_3', tr('خلطة بهارات مجبوس'), tr('بهارات'), tr('خلطة ثابتة النسب لخطوط الإنتاج.'), tr('كغ'), 5, 3, 4200, 38),
    o('off_demo_9', 'sup_demo_3', tr('زعفران إيراني درجة أولى'), tr('بهارات'), tr('شعيرات كاملة بشهادة مصدر.'), tr('غرام'), 50, 4, 1150, 26),
  ];
}

function seedJobs(): KuwaitiJobPost[] {
  const j = (id: string, employerType: KuwaitiJobPost['employerType'], employerId: string, employerName: string, title: string, department: string, employmentType: KuwaitiJobPost['employmentType'], location: string, description: string, requirements: string[], salaryMinKwd: number | null, salaryMaxKwd: number | null, status: KuwaitiJobPost['status'], age: number, adminNote?: string): KuwaitiJobPost => ({
    id, employerType, employerId, employerName, title, department, employmentType, location, description, requirements,
    salaryMinFils: salaryMinKwd === null ? null : salaryMinKwd * 1000,
    salaryMaxFils: salaryMaxKwd === null ? null : salaryMaxKwd * 1000,
    kuwaitiOnly: true, status, adminNote, reviewedAt: status === 'PENDING_REVIEW' ? null : ago(Math.max(0, age - 1)), submittedAt: ago(age), createdAt: ago(age),
  });
  return [
    j('job_demo_1', 'HOST', 'hb_main', tr('مطابخ الديرة المركزية'), tr('مشرف/ة خط إنتاج الحلويات'), tr('الإنتاج'), 'FULL_TIME', tr('الشويخ الصناعية'), tr('الإشراف على دفعات إطلاق الإصدارات المحدودة والتأكد من مطابقة الوصفة المعتمدة في كل وردية.'), [tr('خبرة سنتين في مطبخ مركزي'), tr('شهادة سلامة غذاء سارية'), tr('إجادة العربية')], 650, 850, 'APPROVED', 9),
    j('job_demo_2', 'HOST', 'hb_main', tr('مطابخ الديرة المركزية'), tr('منسق/ة عمليات التوصيل'), tr('العمليات'), 'FULL_TIME', tr('حولي'), tr('تنسيق نوافذ التوصيل مع الفروع ومتابعة غرفة العمليات أثناء الإطلاق.'), [tr('مهارة تواصل عالية'), tr('معرفة بمناطق الكويت')], 550, 700, 'APPROVED', 6),
    j('job_demo_3', 'HOST', 'hb_main', tr('مطابخ الديرة المركزية'), tr('متدرب/ة جودة (برنامج صيفي)'), tr('الجودة'), 'INTERNSHIP', tr('الشويخ الصناعية'), tr('برنامج تدريب 8 أسابيع على فحوص الجودة وتتبع الدفعات.'), [tr('طالب/ة تغذية أو علوم أغذية')], 250, 250, 'PENDING_REVIEW', 1),
    j('job_demo_4', 'HOST', 'hb_demo_2', tr('مخبز السالمية الحديث'), tr('خبّاز/ة معجنات صباحي'), tr('المخبز'), 'PART_TIME', tr('السالمية'), tr('وردية صباحية من 5 إلى 11 لتجهيز المعجنات اليومية.'), [tr('خبرة في العجائن'), tr('التزام بالمواعيد')], 350, 450, 'APPROVED', 12),
    j('job_demo_5', 'HOST', 'hb_demo_4', tr('كافيه الرملة'), tr('باريستا قهوة عربية ومختصة'), tr('الخدمة'), 'FULL_TIME', tr('حولي'), tr('تحضير القهوة العربية والمختصة وتقديم منتجات المبدعين في الكافيه.'), [tr('خبرة سنة على الأقل')], 400, 520, 'APPROVED', 15),
    j('job_demo_6', 'SUPPLIER', DEMO_SUPPLIER_ID, tr('مؤسسة الخليج لمواد التغليف'), tr('مصمم/ة تغليف غذائي'), tr('التصميم'), 'CONTRACT', tr('الري'), tr('تصميم علب ومطبوعات لمنتجات المبدعين وفق هوية كل إصدار محدود.'), [tr('ملف أعمال'), tr('إجادة Illustrator')], 600, 900, 'APPROVED', 18),
    j('job_demo_7', 'SUPPLIER', DEMO_SUPPLIER_ID, tr('مؤسسة الخليج لمواد التغليف'), tr('مندوب/ة مبيعات للمطابخ المركزية'), tr('المبيعات'), 'FULL_TIME', tr('العاصمة'), tr('متابعة طلبات التغليف من المطابخ والمخابز الشريكة في مجال.'), [tr('رخصة قيادة سارية')], 500, 650, 'PENDING_REVIEW', 2),
    j('job_demo_8', 'SUPPLIER', DEMO_SUPPLIER_ID, tr('مؤسسة الخليج لمواد التغليف'), tr('أمين/ة مستودع'), tr('المستودع'), 'FULL_TIME', tr('الري'), tr('إدارة مخزون الكرتون والملصقات.'), [tr('خبرة مخازن')], 420, 500, 'REJECTED', 20, tr('يرجى توضيح ساعات العمل وبدل الورديات قبل إعادة الإرسال.')),
    j('job_demo_9', 'SUPPLIER', 'sup_demo_3', tr('بهارات السوق المباركية'), tr('مسؤول/ة جودة ومصادر البهارات'), tr('الجودة'), 'FULL_TIME', tr('المباركية'), tr('فحص شهادات المصدر لكل دفعة ومطابقتها قبل الشحن.'), [tr('بكالوريوس علوم')], 700, 950, 'PENDING_REVIEW', 1),
    j('job_demo_10', 'SUPPLIER', 'sup_demo_3', tr('بهارات السوق المباركية'), tr('موظف/ة مبيعات ومعارض'), tr('المبيعات'), 'PART_TIME', tr('المباركية'), tr('عرض البهارات ومزيجات المبدعين للزوار وتسجيل الطلبات المسبقة.'), [tr('مهارة تواصل'), tr('معرفة بالبهارات الكويتية')], 300, 400, 'APPROVED', 8),
    j('job_demo_11', 'HOST', 'hb_demo_2', tr('مخبز السالمية الحديث'), tr('مساعد/ة خدمة عملاء وطلبات'), tr('الخدمة'), 'FULL_TIME', tr('السالمية'), tr('استلام الطلبات المسبقة للإصدارات المحدودة ومتابعة التسليم.'), [tr('لباقة في التعامل'), tr('استخدام الحاسب')], 450, 550, 'APPROVED', 10),
  ];
}

function seedApplications(): KuwaitiJobApplication[] {
  const a = (id: string, jobId: string, fullName: string, email: string, phone: string, summary: string, yearsExperience: number, status: KuwaitiJobApplication['status'], age: number): KuwaitiJobApplication =>
    ({ id, jobId, fullName, email, phone, summary, yearsExperience, kuwaitiDeclaration: true, status, createdAt: ago(age), updatedAt: ago(age) });
  return [
    a('app_demo_1', 'job_demo_1', tr('فاطمة العنزي'), 'fatma@demo.majal.test', '+965 5512 3301', tr('مشرفة وردية في مطبخ فندقي 3 سنوات، أتابع سجلات الحرارة والدفعات يوميًا.'), 3, 'SHORTLISTED', 7),
    a('app_demo_2', 'job_demo_1', tr('عبدالله الرشيدي'), 'a.rashidi@demo.majal.test', '+965 6603 4412', tr('فني إنتاج حلويات، شاركت في تجهيز طلبات رمضان لسلسلة محلية.'), 2, 'SUBMITTED', 4),
    a('app_demo_3', 'job_demo_2', tr('نوف المطيري'), 'nouf@demo.majal.test', '+965 9901 2287', tr('منسقة توصيل في تطبيق محلي، أعرف مناطق حولي والفروانية جيدًا.'), 4, 'SUBMITTED', 3),
    a('app_demo_4', 'job_demo_2', tr('يوسف الكندري'), 'yousef.k@demo.majal.test', '+965 5087 6630', tr('خبرة إدارة مناديب وتوزيع جداول.'), 1, 'SUBMITTED', 1),
    a('app_demo_5', 'job_demo_4', tr('مريم الشمري'), 'mariam@demo.majal.test', '+965 6650 1178', tr('خبّازة منزلية حوّلت هوايتها لمشروع صغير، أبحث عن خبرة في خط إنتاج.'), 2, 'SUBMITTED', 5),
    a('app_demo_6', 'job_demo_6', tr('سارة البلوشي'), 'sara.b@demo.majal.test', '+965 9745 3319', tr('مصممة جرافيك، صممت هويات لخمسة مشاريع أغذية منزلية.'), 5, 'SHORTLISTED', 10),
    a('app_demo_7', 'job_demo_6', tr('خالد العجمي'), 'khaled@demo.majal.test', '+965 5561 0043', tr('مصمم تغليف مستقل، أجيد التجهيز للطباعة.'), 3, 'SUBMITTED', 6),
    a('app_demo_8', 'job_demo_5', tr('حصة الفضلي'), 'hessa@demo.majal.test', '+965 6012 8874', tr('باريستا معتمدة، خبرة سنتين في مقهى مختص.'), 2, 'HIRED', 11),
    a('app_demo_9', 'job_demo_5', tr('بدر العتيبي'), 'bader@demo.majal.test', '+965 5540 7721', tr('باريستا بخبرة سنة في كافيه مختص بالقهوة العربية.'), 1, 'SUBMITTED', 3),
    a('app_demo_10', 'job_demo_11', tr('دانة الحمدان'), 'dana@demo.majal.test', '+965 9988 2210', tr('خدمة عملاء في محل حلويات، أتقن تنسيق الطلبات المسبقة.'), 2, 'SUBMITTED', 2),
  ];
}

interface DemoEcosystemState {
  suppliers: SupplierProfile[];
  offerings: SupplierOffering[];
  jobs: KuwaitiJobPost[];
  applications: KuwaitiJobApplication[];
}

export function buildDemoEcosystem(): DemoEcosystemState {
  return { suppliers: seedSuppliers(), offerings: seedOfferings(), jobs: seedJobs(), applications: seedApplications() };
}

export const DEMO_ECOSYSTEM_STORAGE_KEY = 'majal_demo_ecosystem_v2';
const STORAGE_KEY = DEMO_ECOSYSTEM_STORAGE_KEY;

/* Kept in the same tab-scoped sessionStorage as the rest of the demo, so an
 * approval made as admin is still there when you switch to the supplier. */
function load(): DemoEcosystemState {
  try {
    const raw = typeof window !== 'undefined' ? window.sessionStorage.getItem(STORAGE_KEY) : null;
    if (raw) return JSON.parse(raw) as DemoEcosystemState;
  } catch { /* fall through to a fresh seed */ }
  return buildDemoEcosystem();
}
function save(state: DemoEcosystemState) {
  try { if (typeof window !== 'undefined') window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* demo only */ }
}

let state: DemoEcosystemState | null = null;
const current = () => (state ??= load());
const commit = () => save(current());
const delay = <T>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(JSON.parse(JSON.stringify(value)) as T), 120));

export interface DemoIdentity { id: string; accountType?: string; supplierId?: string; hostBusinessId?: string; name?: string; email?: string; phone?: string }

const employerOf = (who: DemoIdentity): { type: 'HOST' | 'SUPPLIER'; id: string } | null =>
  who.accountType === 'SUPPLIER' && who.supplierId ? { type: 'SUPPLIER', id: who.supplierId }
    : who.hostBusinessId ? { type: 'HOST', id: who.hostBusinessId } : null;

export const demoEcosystem = {
  publicView() {
    const s = current();
    const verified = s.suppliers.filter(x => x.verificationStatus === 'VERIFIED');
    const ids = new Set(verified.map(x => x.id));
    return delay({ suppliers: verified, offerings: s.offerings.filter(o => ids.has(o.supplierId) && o.status === 'ACTIVE'), jobs: s.jobs.filter(j => j.status === 'APPROVED') });
  },
  myView(who: DemoIdentity) {
    const s = current();
    const employer = employerOf(who);
    const supplier = employer?.type === 'SUPPLIER' ? s.suppliers.find(x => x.id === employer.id) ?? null : null;
    return delay({
      supplier,
      offerings: supplier ? s.offerings.filter(o => o.supplierId === supplier.id) : [],
      jobs: employer ? s.jobs.filter(j => j.employerType === employer.type && j.employerId === employer.id) : [],
    });
  },
  submitVerification(who: DemoIdentity, commercialRegistrationNo: string) {
    const supplier = current().suppliers.find(x => x.id === who.supplierId);
    if (!supplier) return Promise.reject(new Error(tr('حساب المورد غير مربوط بملف مملوك له.')));
    Object.assign(supplier, { commercialRegistrationNo, verificationStatus: 'PENDING', adminNote: undefined, updatedAt: new Date().toISOString() });
    commit();
    return delay({ supplier });
  },
  createOffering(who: DemoIdentity, input: { name: string; category: string; description?: string; unit?: string; minOrderQty?: number; leadTimeDays?: number; priceFromFils?: number | null }) {
    if (!who.supplierId) return Promise.reject(new Error(tr('حساب المورد غير مربوط بملف مملوك له.')));
    if (!input.name.trim() || !input.category.trim()) return Promise.reject(new Error(tr('اسم المادة وفئتها مطلوبان.')));
    const now = new Date().toISOString();
    const offering: SupplierOffering = { id: `off_demo_${Date.now()}`, supplierId: who.supplierId, name: input.name.trim(), category: input.category.trim(), description: input.description?.trim() || '', unit: input.unit?.trim() || tr('وحدة'), minOrderQty: input.minOrderQty || 1, leadTimeDays: input.leadTimeDays || 0, priceFromFils: input.priceFromFils ?? null, status: 'ACTIVE', createdAt: now, updatedAt: now };
    current().offerings.unshift(offering); commit();
    return delay({ offering });
  },
  createJob(who: DemoIdentity, employerName: string, input: { title: string; department?: string; employmentType: string; location: string; description: string; requirements?: string[]; salaryMinFils?: number | null; salaryMaxFils?: number | null }) {
    const employer = employerOf(who);
    if (!employer) return Promise.reject(new Error(tr('نشر الوظائف متاح للمنشآت والموردين فقط.')));
    const now = new Date().toISOString();
    const job: KuwaitiJobPost = { id: `job_demo_${Date.now()}`, employerType: employer.type, employerId: employer.id, employerName, title: input.title, department: input.department || '', employmentType: input.employmentType as KuwaitiJobPost['employmentType'], location: input.location, description: input.description, requirements: input.requirements || [], salaryMinFils: input.salaryMinFils ?? null, salaryMaxFils: input.salaryMaxFils ?? null, kuwaitiOnly: true, status: 'PENDING_REVIEW', reviewedAt: null, submittedAt: now, createdAt: now };
    current().jobs.unshift(job); commit();
    return delay({ job, message: tr('أُرسل الإعلان للإدارة للمراجعة قبل النشر.') });
  },
  closeJob(id: string) {
    const job = current().jobs.find(j => j.id === id);
    if (job) { job.status = 'CLOSED'; commit(); }
    return delay({ id, status: 'CLOSED' as const });
  },
  applications(id: string) {
    const s = current();
    const job = s.jobs.find(j => j.id === id);
    if (!job) return Promise.reject(new Error(tr('الإعلان غير موجود.')));
    return delay({ job, applications: s.applications.filter(a => a.jobId === id) });
  },
  apply(who: DemoIdentity, id: string, input: { summary?: string; yearsExperience?: number }) {
    const s = current();
    if (!s.jobs.some(j => j.id === id && j.status === 'APPROVED')) return Promise.reject(new Error(tr('الإعلان لم يعد متاحًا.')));
    const email = who.email || 'visitor@demo.majal.test';
    // Mirror the live unique (job, applicant) constraint → ALREADY_APPLIED.
    if (s.applications.some(a => a.jobId === id && a.email === email)) return Promise.reject(new Error(tr('سبق أن قدمت على هذه الوظيفة.')));
    const now = new Date().toISOString();
    const application: KuwaitiJobApplication = { id: `app_demo_${Date.now()}`, jobId: id, fullName: who.name || tr('متقدم تجريبي'), email, phone: who.phone || '+965 5000 0000', summary: input.summary || '', yearsExperience: input.yearsExperience ?? 0, kuwaitiDeclaration: true, status: 'SUBMITTED', createdAt: now, updatedAt: now };
    s.applications.unshift(application); commit();
    return delay({ id: application.id, status: 'SUBMITTED', note: tr('وصل طلبك إلى جهة التوظيف (بيئة العرض).') });
  },
  reviewQueue() {
    const s = current();
    return delay({ suppliers: s.suppliers.filter(x => x.verificationStatus === 'PENDING' || x.verificationStatus === 'NEEDS_ACTION'), jobs: s.jobs.filter(j => j.status === 'PENDING_REVIEW') });
  },
  reviewSupplier(id: string, decision: 'VERIFIED' | 'NEEDS_ACTION' | 'SUSPENDED', adminNote = '') {
    const supplier = current().suppliers.find(x => x.id === id);
    if (!supplier) return Promise.reject(new Error(tr('المورد غير موجود.')));
    Object.assign(supplier, { verificationStatus: decision, adminNote: adminNote || undefined, reviewedAt: new Date().toISOString() });
    commit();
    return delay({ supplier });
  },
  reviewJob(id: string, decision: 'APPROVED' | 'REJECTED', adminNote = '') {
    const job = current().jobs.find(j => j.id === id);
    if (!job) return Promise.reject(new Error(tr('الإعلان غير موجود.')));
    Object.assign(job, { status: decision, adminNote: adminNote || undefined, reviewedAt: new Date().toISOString() });
    commit();
    return delay({ job });
  },
};
