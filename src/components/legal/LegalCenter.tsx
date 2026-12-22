import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock3, FileText, Scale, ShieldCheck, RotateCcw, Mail, ChevronRight, ChevronDown,
  Building2, KeyRound, Lightbulb, Wallet, ShieldAlert, Gavel, Database, Target, Share2, Trash2, Lock,
  Undo2, Utensils, Send, Hourglass, LockKeyhole, ScrollText, Rocket, Banknote, type LucideIcon
} from 'lucide-react';
import { arCount, AR } from '../../lib/arPlural';
import type { LegalDocumentId } from '../../lib/legalRoutes';
import { tr } from '../../i18n';

export type { LegalDocumentId } from '../../lib/legalRoutes';

interface LegalSection {
  heading: string;
  body: string[];
}

interface LegalDocument {
  id: LegalDocumentId;
  label: string;
  title: string;
  summary: string;
  icon: React.ReactNode;
  sections: LegalSection[];
}

/**
 * Public legal surface.
 *
 * These documents are a reviewable operating baseline, not counsel sign-off: the
 * gates in LEGAL_GATES_KUWAIT.md still have to be closed before commercial launch,
 * and every page says so in its own words rather than implying an approval that
 * does not exist. They exist as real, linkable pages because payment providers
 * (Lemon Squeezy among them) require reachable Terms, Privacy and Refund URLs
 * before a store is approved.
 */
const SUPPORT_EMAIL = 'info@skygateeducation.com';

const documents: LegalDocument[] = [
  {
    id: 'TERMS',
    label: tr('الشروط والأحكام'),
    title: tr('الشروط والأحكام'),
    summary: tr('يوضح هذا المستند دور مجال كمنصة تشغيل، وحدود مسؤولية كل طرف: المبدع، المنشأة المرخّصة، والعميل.'),
    icon: <Scale className="w-4 h-4" />,
    sections: [
      {
        heading: tr('1. طبيعة الخدمة'),
        body: [
          tr('مجال منصة تشغيل تربط المبدعين بالمنشآت التجارية المرخّصة، وتدير دورة الاكتشاف والمطابقة والحماية والتفاوض والتعاقد وبوابة الإطلاق والقياس والمستحقات.'),
          tr('مجال ليست منشأة إنتاج غذائي ولا جهة بيع مباشرة للمنتج النهائي. الإنتاج والبيع التجاري يتمان عبر المنشأة المرخّصة المذكورة في كل إطلاق.')
        ]
      },
      {
        heading: tr('2. الحسابات والصلاحيات'),
        body: [
          tr('يلتزم المستخدم بصحة بياناته وبالحفاظ على سرية بيانات الدخول، وبتفعيل المصادقة الثنائية عند توفرها للأدوار الحساسة.'),
          tr('الوصول إلى الأسرار التجارية والوصفات محكوم بمصفوفة صلاحيات ومستويات إفصاح ومنح زمنية. أي محاولة لتجاوزها تُسجَّل في سجل التدقيق وقد تؤدي إلى إيقاف الحساب.')
        ]
      },
      {
        heading: tr('3. الملكية الفكرية'),
        body: [
          tr('يحتفظ المبدع بملكية وصفته وأصوله الأصلية. لا ينتقل أي حق استغلال تجاري إلا بموجب عقد موقّع داخل المنصة يحدد النموذج والمدة والحصرية.'),
          tr('لا يمنح إنشاء حساب أو رفع منتج أي ترخيص ضمني للمنصة أو للمنشآت باستخدام الوصفة خارج نطاق العقد.')
        ]
      },
      {
        heading: tr('4. الطلبات والمدفوعات'),
        body: [
          tr('تُعرض الأسعار بالدينار الكويتي. لا يُعتبر أي طلب مدفوعًا إلا بعد تأكيد موثّق من مزوّد الدفع يصل إلى خوادم مجال.'),
          tr('إذا كان مزوّد الدفع يسوّي بعملة غير الدينار الكويتي، يُعرض سعر التحويل المعتمد قبل إتمام الدفع، وقد يفرض البنك المُصدِر رسوم تحويل إضافية خارج سيطرة مجال.')
        ]
      },
      {
        heading: tr('5. حدود المسؤولية'),
        body: [
          tr('تتحمل المنشأة المرخّصة المسؤولية عن سلامة الغذاء والجودة والتخزين والاستدعاء وفق الاشتراطات الصحية المعمول بها في دولة الكويت.'),
          tr('لا تتحمل مجال مسؤولية الأضرار غير المباشرة أو الأرباح الفائتة، ولا تقدّم أي ضمان ضمني يتجاوز ما ورد صراحةً في العقود الموقّعة داخل المنصة.')
        ]
      },
      {
        heading: tr('6. القانون الواجب التطبيق'),
        body: [
          tr('تخضع هذه الشروط لقوانين دولة الكويت، وتختص محاكمها بالنظر في أي نزاع لا يُحسم وديًا عبر آلية النزاعات داخل المنصة.'),
          tr('هذه الوثيقة إطار تشغيلي قابل للمراجعة، ولا تُغني عن اعتماد مستشار قانوني كويتي قبل أي أثر ملزم على معاملة حقيقية.')
        ]
      }
    ]
  },
  {
    id: 'PRIVACY',
    label: tr('سياسة الخصوصية'),
    title: tr('سياسة الخصوصية'),
    summary: tr('ما الذي نجمعه، لماذا نجمعه، أين يبقى، ومتى يُحذف — مكتوبة بلغة قابلة للتدقيق لا بلغة تسويقية.'),
    icon: <ShieldCheck className="w-4 h-4" />,
    sections: [
      {
        heading: tr('1. البيانات التي نجمعها'),
        body: [
          tr('بيانات الحساب: الاسم، البريد الإلكتروني، رقم الهاتف، الدور، وحالة المصادقة الثنائية.'),
          tr('بيانات التشغيل: المنتجات، إصدارات الوصفات، منح الوصول، التعاونات، العروض، العقود، الإطلاقات، الطلبات، والمستحقات.'),
          tr('بيانات تقنية محدودة: سجلات الطلبات، معرّف الجلسة المُجزّأ، وحدود المعدل. لا نبيع أي بيانات ولا نستخدمها لإعلانات طرف ثالث.')
        ]
      },
      {
        heading: tr('2. الأسس والأغراض'),
        body: [
          tr('نعالج البيانات لتنفيذ العقد بينك وبين المنصة، وللالتزام النظامي، ولحماية الأصول التجارية من الوصول غير المصرّح به.'),
          tr('الوصفات والأسرار التجارية تُصنَّف «مقيّدة»، ولا تُكشف إلا بمنح صريح من المبدع وبمستوى إفصاح محدد ومدة انتهاء.')
        ]
      },
      {
        heading: tr('3. المشاركة مع أطراف ثالثة'),
        body: [
          tr('تتم مشاركة الحد الأدنى الضروري فقط: مزوّد الدفع لإتمام العملية، ومزوّد الهوية عند التحقق، ومزوّد البريد/الإشعارات عند التفعيل.'),
          tr('لا تُرسل الوصفات أو الأسرار التجارية إلى أي مزوّد خارجي، بما في ذلك خدمات الذكاء الاصطناعي؛ طبقة الذكاء تستقبل سياقًا مُرشَّحًا بالصلاحية فقط.'),
          tr('المساعد الذكي في مجال غير متاح حاليًا في حسابات المستخدمين، ولا تُرسَل بياناتهم إلى خدمة ذكاء اصطناعي. وعند إتاحته يعمل بخدمة Gemini من Google.'),
          tr('عند إتاحة المساعد يُرسَل إلى Gemini ما يلزم للميزة فقط: النص الذي تكتبه للمساعد، واسم المنتج وفئته، واسم المنشأة ومعداتها، ومرحلة الصفقة وحالة العقد وأرقام العرض (السعر والنسب والمدة). فلا تكتب للمساعد وصفة سرية أو بيانات شخصية.')
        ]
      },
      {
        heading: tr('4. الاحتفاظ والحذف'),
        body: [
          tr('تُحفظ سجلات التدقيق والمعاملات المالية للمدة النظامية اللازمة. تُحذف البيانات التي لم تعد لها ضرورة تشغيلية أو نظامية.'),
          tr('يمكنك طلب الوصول إلى بياناتك أو تصحيحها أو حذفها عبر ') + SUPPORT_EMAIL + tr('، ونرد خلال مدة معقولة مع توثيق الطلب في سجل التدقيق.')
        ]
      },
      {
        heading: tr('5. الأمان'),
        body: [
          tr('كلمات المرور مُخزّنة بـ scrypt بملح مستقل، ورموز المصادقة الثنائية مشفّرة بـ AES-256-GCM، والجلسات لا تُخزَّن إلا كبصمة.'),
          tr('ملفات تعريف الارتباط المستخدمة ضرورية للجلسة وحماية CSRF فقط، وهي HttpOnly وSameSite، وSecure في بيئة الإنتاج. لا نستخدم كوكيز تتبّع إعلاني.')
        ]
      }
    ]
  },
  {
    id: 'REFUND',
    label: tr('سياسة الاسترجاع'),
    title: tr('سياسة الاسترجاع والإلغاء'),
    summary: tr('متى يمكن الإلغاء، متى يُسترد المبلغ، وكيف تُعالج حالات المنتجات الغذائية القابلة للتلف.'),
    icon: <RotateCcw className="w-4 h-4" />,
    sections: [
      {
        heading: tr('1. قبل التجهيز'),
        body: [
          tr('يمكن إلغاء الطلب واسترداد كامل المبلغ ما دام الطلب لم يدخل مرحلة التجهيز لدى المنشأة المرخّصة.'),
          tr('يُنفَّذ الاسترداد عبر نفس وسيلة الدفع الأصلية، ولا يُصرف نقدًا أو إلى وسيلة أخرى.')
        ]
      },
      {
        heading: tr('2. بعد التجهيز'),
        body: [
          tr('المنتجات الغذائية الطازجة قابلة للتلف، ولذلك لا تُقبل طلبات الإلغاء بعد بدء التجهيز إلا في حالات الخلل الموضّحة أدناه.'),
          tr('حالات الخلل تشمل: منتجًا مختلفًا عن الوصف، أو تالفًا عند الاستلام، أو غير مطابق لبيانات المكوّنات ومسببات الحساسية المعلنة.')
        ]
      },
      {
        heading: tr('3. كيفية تقديم الطلب'),
        body: [
          tr('أرسل رقم الطلب ووصف المشكلة وصورًا إن أمكن إلى ') + SUPPORT_EMAIL + tr(' خلال 24 ساعة من الاستلام.'),
          tr('تُراجع الحالة مع المنشأة المرخّصة، ويصلك القرار مع سببه. إذا لم تُحسم وديًا تُحوَّل إلى آلية النزاعات الرسمية داخل المنصة.')
        ]
      },
      {
        heading: tr('4. مدة المعالجة'),
        body: [
          tr('يُصدر الاسترداد المعتمد خلال مدة أقصاها خمسة أيام عمل من تاريخ الاعتماد، وقد يستغرق وصوله إلى حسابك مدة إضافية يحددها البنك أو مزوّد الدفع.'),
          tr('رسوم تحويل العملة التي يفرضها البنك المُصدِر عند الشراء بعملة غير الدينار الكويتي لا تخضع لسيطرة مجال وقد لا تُسترد.')
        ]
      },
      {
        heading: tr('5. مسببات الحساسية والسلامة'),
        body: [
          tr('إذا كنت تعاني حساسية غذائية، راجع قائمة المكوّنات ومسببات الحساسية المعلنة قبل الطلب.'),
          tr('أي بلاغ يتعلق بسلامة الغذاء يُعامل كأولوية قصوى ويُصعَّد فورًا إلى المنشأة المرخّصة وإلى فريق الامتثال في مجال.')
        ]
      }
    ]
  },
  {
    id: 'COMPLIANCE',
    label: tr('سجل الامتثال والتتبع'),
    title: tr('الامتثال وقابلية التتبع'),
    summary: tr('كيف تجعل مجال كل قرار حسّاس قابلًا للتفسير والمراجعة لاحقًا بدلًا من الثقة الضمنية.'),
    icon: <FileText className="w-4 h-4" />,
    sections: [
      {
        heading: tr('1. مبدأ انعدام الثقة الضمنية'),
        body: [
          tr('كل عملية حسّاسة تتطلب هوية وصلاحية وسياقًا وحالة صحيحة معًا. لا يكفي أي عنصر منها منفردًا.'),
          tr('إخفاء زر في الواجهة ليس ضابطًا أمنيًا؛ المنع يقع في طبقة المجال على الخادم أيضًا.')
        ]
      },
      {
        heading: tr('2. سجل التدقيق'),
        body: [
          tr('تُسجَّل عمليات العرض والتصدير والمنح والسحب لأي وصفة، مع صاحب القرار ودوره ووقته والتعاون المرتبط به.'),
          tr('إصدارات الوصفات غير قابلة للتعديل بعد إنشائها، ما يجعل المقارنة التاريخية مبنية على سجلات حقيقية لا على إعادة كتابة.')
        ]
      },
      {
        heading: tr('3. بوابة الإطلاق'),
        body: [
          tr('لا يتحول أي منتج إلى حالة «الإطلاق الحي» بضغطة زر: الشروط مشتقة من التحقق والمستندات والعقد ومستوى الحساسية وجاهزية الفروع.'),
          tr('الشروط التشغيلية اليدوية منفصلة عن الشروط المشتقة من النظام، وتظل مراقبة ومسجّلة.')
        ]
      },
      {
        heading: tr('4. سلامة الحالة المالية'),
        body: [
          tr('المبالغ تُحفظ بوحدات الفلس الصحيحة، ولا تُستخدم أرقام عشرية عائمة في أي حساب مالي.'),
          tr('الحجز لا يُنشئ بيعًا أو مستحقًا، واعتماد التسوية لا يساوي الدفع؛ التحويل إلى مدفوع مقفول حتى وصول مرجع موثّق من مزوّد الدفع.')
        ]
      }
    ]
  }
];

/** Visual cue per section (same order as the sections above); the legal text itself is untouched. */
const sectionIcons: Record<LegalDocumentId, LucideIcon[]> = {
  TERMS: [Building2, KeyRound, Lightbulb, Wallet, ShieldAlert, Gavel],
  PRIVACY: [Database, Target, Share2, Trash2, Lock],
  REFUND: [Undo2, Utensils, Send, Hourglass, ShieldAlert],
  COMPLIANCE: [LockKeyhole, ScrollText, Rocket, Banknote]
};

interface LegalCenterProps {
  initialDocument?: LegalDocumentId;
  onBack: () => void;
  /** Lets the app keep the URL, title and canonical tag in step with the selected tab. */
  onSelect?: (document: LegalDocumentId) => void;
}

export const LegalCenter: React.FC<LegalCenterProps> = ({ initialDocument = 'TERMS', onBack, onSelect }) => {
  const [active, setActive] = useState<LegalDocumentId>(initialDocument);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isFirstRender = useRef(true);

  useEffect(() => setActive(initialDocument), [initialDocument]);

  // Move focus to the new document title on switch so keyboard and screen-reader
  // users land on the content instead of staying on the tab they just left.
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    headingRef.current?.focus();
  }, [active]);

  const doc = useMemo(() => documents.find(item => item.id === active) ?? documents[0], [active]);
  // Reading time is derived from the text itself (about 160 Arabic words per minute).
  const readingMinutes = useMemo(() => {
    const words = [doc.summary, ...doc.sections.flatMap(section => [section.heading, ...section.body])].join(' ').split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 160));
  }, [doc]);
  const jumpTo = (index: number) => {
    const target = document.getElementById(`legal-${doc.id}-${index}`);
    target?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="majal-spread max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="majal-leaf-aside flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <span className="text-xs font-black text-gold-300">{tr('مجال القانوني')}</span>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-100">{tr('المركز القانوني والامتثال')}</h1>
        </div>
        <button onClick={onBack} className="px-4 py-2.5 rounded-xl glass-card border border-white/10 text-xs font-bold text-slate-200 hover:bg-white/5 flex items-center gap-2">
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
          <span>{tr('رجوع')}</span>
        </button>
      </div>

      <div className="majal-leaf-aside rounded-2xl border border-gold-300/20 bg-gold-500/[0.06] p-4 text-xs leading-6 text-slate-300">{tr('هذه المستندات إطار تشغيلي معلن وقابل للمراجعة. اكتمال الاعتماد القانوني والتنظيمي في دولة الكويت شرط مسبق لأي معاملة تجارية حقيقية، ولا تُغني هذه الصفحات عن اعتماد مستشار مختص.')}
      </div>

      <div className="majal-leaf-aside majal-surface-tabs majal-legal-tabs flex gap-2 overflow-x-auto no-scrollbar pb-1" role="tablist" aria-label={tr('المستندات القانونية')}>
        {documents.map(item => (
          <button
            key={item.id}
            role="tab"
            aria-selected={active === item.id}
            onClick={() => (onSelect ? onSelect(item.id) : setActive(item.id))}
            className={`shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
              active === item.id ? 'bg-gold-500 text-slate-950' : 'glass-card border border-white/10 text-slate-300 hover:bg-white/5'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <details className="majal-leaf-hide lg:hidden rounded-2xl border border-white/10 glass-card group mb-4">
        <summary className="flex items-center justify-between gap-2 min-h-11 px-4 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-xs font-black text-gold-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300">
          <span>{tr('في هذا المستند')}</span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="px-2 pb-2 space-y-0.5">
          {doc.sections.map((section, index) => (
            <button key={section.heading} type="button" onClick={(event) => { (event.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open'); window.requestAnimationFrame(() => jumpTo(index)); }} className="w-full text-start text-xs leading-6 text-slate-300 py-2 px-3 rounded-lg hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300">{section.heading}</button>
          ))}
        </div>
      </details>
      <div className="majal-leaf-contents lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6 lg:items-start">
      <nav aria-label={tr('فهرس المستند')} className="majal-leaf-index majal-leaf-show hidden lg:block sticky top-28 rounded-2xl border border-white/10 glass-card p-4 space-y-1">
        <div className="text-xs font-black text-gold-300 pb-2">{tr('في هذا المستند')}</div>
        {doc.sections.map((section, index) => (
          <button key={section.heading} type="button" onClick={() => jumpTo(index)} className="w-full text-start text-xs leading-6 text-slate-300 hover:text-gold-300 py-1.5 px-2 rounded-lg hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300">{section.heading}</button>
        ))}
      </nav>
      <article className="glass-panel rounded-[28px] border border-white/10 p-6 sm:p-9 space-y-7">
        <header className="space-y-3 pb-5 border-b border-white/10">
          <h2 ref={headingRef} tabIndex={-1} data-focus-silent className="text-xl sm:text-2xl font-black text-slate-100 outline-none">{doc.title}</h2>
          <p className="text-xs sm:text-sm text-slate-400 leading-7">{doc.summary}</p>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-slate-300"><Clock3 className="w-3.5 h-3.5" aria-hidden="true" />{tr('قراءة نحو')} {arCount(readingMinutes, AR.minute)}</span>
        </header>

        {doc.sections.map((section, sectionIndex) => {
          const SectionIcon = sectionIcons[doc.id]?.[sectionIndex];
          return (
          <section key={section.heading} id={`legal-${doc.id}-${sectionIndex}`} className="space-y-3 scroll-mt-28">
            <h3 className="text-sm font-black text-gold-300 flex items-center gap-2">
              {SectionIcon && <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-lg bg-gold-500/10 border border-gold-400/20 flex items-center justify-center"><SectionIcon className="w-4 h-4" /></span>}
              {section.heading}
            </h3>
            {section.body.map((paragraph, index) => (
              <p key={index} className="text-xs sm:text-[13px] text-slate-300 leading-8">{paragraph}</p>
            ))}
          </section>
          );
        })}

        <footer className="pt-5 border-t border-white/10 flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <Mail className="w-4 h-4 text-gold-300" />
          <span>{tr('للاستفسارات القانونية أو طلبات البيانات:')}</span>
          <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="inline-block py-0.5 text-gold-300 font-bold hover:underline">{SUPPORT_EMAIL}</a>
        </footer>
      </article>
      </div>
    </div>
  );
};
