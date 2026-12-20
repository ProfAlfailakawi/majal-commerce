import { PdfModel, renderPdf } from './pdf-export';

/*
 * The two documents the platform exports: a contract and an order receipt. Builders take plain,
 * already-authorised input (the routes decide who may see what) and return a layout model; they never
 * touch the database, which is also why the demo sandbox can feed them its own on-screen data.
 */

export interface ContractPdfInput {
  id: string;
  versionNumber: number | string;
  status: string;
  createdAt: string;
  documentSha256?: string;
  creatorName: string;
  hostName: string;
  terms: {
    sellingPriceFils: number;
    creatorRoyaltyBasisPoints: number;
    platformFeeBasisPoints: number;
    termMonths?: number;
    exclusivityType?: string;
    minimumCommitmentUnits?: number;
    notes?: string;
  };
  signatures: Array<{ side: 'CREATOR' | 'HOST'; signedAt?: string; evidenceSha256?: string }>;
  /** Signature evidence hashes appear only for roles that may see them (SIGN_CONTRACT). */
  showEvidence: boolean;
  demo?: boolean;
}

export interface OrderPdfInput {
  id: string;
  createdAt: string;
  status: string;
  productName: string;
  hostName: string;
  units: number;
  unitPriceFils: number;
  deliveryFeeFils: number;
  totalFils: number;
  fulfillmentType: 'PICKUP' | 'DELIVERY';
  branchName?: string;
  pickupSlot?: string;
  contactPhone?: string;
  demo?: boolean;
}

const CONTRACT_STATUS: Record<string, string> = {
  DRAFT: 'مسودة', PENDING_SIGNATURES: 'بانتظار التوقيعات', PENDING_CREATOR_SIGNATURE: 'بانتظار توقيع المبدع',
  PENDING_HOST_SIGNATURE: 'بانتظار توقيع المنشأة', FULLY_SIGNED: 'موقّع من الطرفين', EXPIRED: 'منتهي', VOID: 'ملغى'
};
const ORDER_STATUS: Record<string, string> = {
  PENDING_PAYMENT: 'بانتظار الدفع', PAID: 'مدفوع', FULFILLED: 'تم التسليم', CANCELLED: 'ملغى', EXPIRED: 'انتهت مهلة الدفع', REFUNDED: 'مسترد', FAILED: 'فشل الدفع'
};

export const kwd = (fils: number) => `${(Math.round(fils) / 1000).toFixed(3)} د.ك`;
const percent = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.?0+$/, '')}%`;
/** Kuwait wall-clock time, Latin digits (the app's own display rule). */
export function kuwaitTime(iso: string | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}
/** Free text from the demo client must stay short, printable and single-purpose. */
export const clean = (value: unknown, max = 200) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function contractPdfModel(input: ContractPdfInput, generatedAt = new Date().toISOString()): PdfModel {
  const t = input.terms;
  const exclusivity = t.exclusivityType === 'EXCLUSIVE' ? 'حصري لدولة الكويت' : t.exclusivityType ? 'غير حصري' : undefined;
  const terms: Array<[string, string]> = [
    ['سعر البيع المعتمد', kwd(t.sellingPriceFils)],
    ['نسبة حقوق المبدع', `${percent(t.creatorRoyaltyBasisPoints)} من المبيعات`],
    ['عمولة تشغيل المنصة', percent(t.platformFeeBasisPoints)]
  ];
  if (t.termMonths) terms.push(['مدة العقد', `${t.termMonths} شهرًا`]);
  if (exclusivity) terms.push(['نطاق الحصرية', exclusivity]);
  if (t.minimumCommitmentUnits !== undefined) terms.push(['الحد الأدنى للإنتاج', `${t.minimumCommitmentUnits} قطعة`]);
  const side = (name: string, label: string) => {
    const signature = input.signatures.find(s => s.side === (name === 'creator' ? 'CREATOR' : 'HOST'));
    return [label, signature?.signedAt ? `وقّع في ${kuwaitTime(signature.signedAt)}` : 'في انتظار التوقيع'] as [string, string];
  };
  const blocks: PdfModel['blocks'] = [
    { type: 'note', text: 'هذا المستند نسخة للعرض من العقد المسجّل في مجال. لا تصبح التواقيع ملزمة إلا بعد التحقق من الهوية الرقمية واعتماد المسار القانوني.' },
    { type: 'heading', text: 'أطراف الاتفاقية' },
    { type: 'kv', rows: [['الطرف الأول (المبدع وصاحب الحق)', input.creatorName], ['الطرف الثاني (المنشأة الحاضنة المرخّصة)', input.hostName]] },
    { type: 'heading', text: 'شروط الشراكة التجارية والمالية' },
    { type: 'kv', rows: terms }
  ];
  if (t.notes) blocks.push({ type: 'para', text: `ملاحظات العرض: ${t.notes}` });
  blocks.push(
    { type: 'heading', text: 'البنود' },
    { type: 'para', text: 'بند السرية والملكية الفكرية: تظل جميع الحقوق السرية الخاصة بالوصفة والخلطة مملوكة حصريًا للطرف الأول، ويلتزم الطرف الثاني بعدم إفشائها أو استعمالها خارج نطاق هذا التعاون.' },
    { type: 'para', text: 'بند الجودة والرقابة: يلتزم الطرف الثاني بالنسخة التشغيلية المتفق عليها وبالمتطلبات النظامية التي تنطبق على نشاطه.' },
    { type: 'para', text: 'بند المستحقات: تحتسب مجال الاستحقاقات وفق شروط العرض المسجلة، بينما يظل تنفيذ الدفع وتأكيده خطوة منفصلة عبر قناة الدفع المعتمدة.' },
    { type: 'heading', text: 'التوقيعات' },
    { type: 'kv', rows: [side('creator', `الطرف الأول: ${input.creatorName}`), side('host', `الطرف الثاني: ${input.hostName}`)] }
  );
  if (input.showEvidence) {
    const evidence = input.signatures.filter(s => s.evidenceSha256).map(s => [`مرجع التدقيق (${s.side === 'CREATOR' ? 'المبدع' : 'المنشأة'})`, s.evidenceSha256!] as [string, string]);
    if (evidence.length) blocks.push({ type: 'kv', rows: evidence });
  }
  return {
    title: input.demo ? 'مسودة عقد شراكة — نسخة تجريبية' : 'عقد شراكة تجارية',
    subtitle: `الإصدار ${input.versionNumber} · ${CONTRACT_STATUS[input.status] ?? input.status}`,
    meta: [['رقم العقد', input.id], ['تاريخ الإنشاء', kuwaitTime(input.createdAt)], ...(input.documentSha256 ? [['بصمة المستند (SHA-256)', input.documentSha256] as [string, string]] : [])],
    blocks,
    footer: `${input.id} · ${kuwaitTime(generatedAt)}${input.demo ? ' · تجريبي' : ''}`
  };
}

export function orderPdfModel(input: OrderPdfInput, generatedAt = new Date().toISOString()): PdfModel {
  const delivery = input.fulfillmentType === 'DELIVERY';
  const lines: string[][] = [[input.productName, String(input.units), kwd(input.unitPriceFils), kwd(input.unitPriceFils * input.units)]];
  if (input.deliveryFeeFils > 0) lines.push(['رسوم التوصيل', '1', kwd(input.deliveryFeeFils), kwd(input.deliveryFeeFils)]);
  const details: Array<[string, string]> = [
    ['رقم الطلب', input.id], ['تاريخ الطلب', kuwaitTime(input.createdAt)], ['الحالة', ORDER_STATUS[input.status] ?? input.status],
    ['المنشأة', input.hostName], ['طريقة الاستلام', delivery ? 'توصيل' : 'استلام من الفرع']
  ];
  if (input.branchName) details.push(['الفرع', input.branchName]);
  if (input.pickupSlot) details.push(['موعد الاستلام', input.pickupSlot]);
  if (input.contactPhone) details.push(['هاتف التواصل', input.contactPhone]);
  return {
    title: input.demo ? 'إيصال طلب — نسخة تجريبية' : 'إيصال طلب',
    subtitle: input.demo ? 'طلب من البيئة التجريبية، لا يمثل عملية شراء حقيقية.' : undefined,
    meta: details,
    blocks: [
      { type: 'heading', text: 'تفاصيل الطلب' },
      { type: 'table', columns: ['الصنف', 'الكمية', 'سعر الوحدة', 'الإجمالي'], widths: [4, 1.4, 2.2, 2.2], rows: lines },
      { type: 'kv', rows: [['المجموع الكلي', kwd(input.totalFils)]] },
      { type: 'note', text: input.status === 'PAID' || input.status === 'FULFILLED' ? 'هذا الإيصال إثبات للطلب المسجّل في مجال. تأكيد الدفع يصدر من قناة الدفع المعتمدة.' : 'هذا الطلب لم يُدفع بعد؛ الإيصال للمرجع فقط وليس إثبات دفع.' }
    ],
    footer: `${input.id} · ${kuwaitTime(generatedAt)}${input.demo ? ' · تجريبي' : ''}`
  };
}

export const renderContractPdf = (input: ContractPdfInput) => renderPdf(contractPdfModel(input));
export const renderOrderPdf = (input: OrderPdfInput) => renderPdf(orderPdfModel(input));
