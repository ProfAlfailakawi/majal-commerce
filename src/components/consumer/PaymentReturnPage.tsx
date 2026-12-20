import React, { useEffect, useState } from 'react';
import { BadgeCheck, Clock, XCircle } from 'lucide-react';
import { MajalMark } from '../brand/MajalMark';
import { usePrivatePage } from '../../lib/privatePage';
import { request } from '../../lib/domainClient';
import { tr } from '../../i18n';

type Phase = 'CHECKING' | 'PAID' | 'PENDING' | 'FAILED' | 'UNKNOWN';

const POLL_MS = 3000;
const MAX_POLLS = 10;

/** Where the payment gateway sends the buyer back: `/payment/return?order=<id>`. The webhook, not this page, marks the order paid. */
export const PaymentReturnPage: React.FC<{ orderId: string | null; onDone: () => void }> = ({ orderId, onDone }) => {
  const [phase, setPhase] = useState<Phase>(orderId ? 'CHECKING' : 'UNKNOWN');
  usePrivatePage();

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      polls += 1;
      try {
        const { order } = await request<{ order: { status: string } }>(`/api/v1/orders/${encodeURIComponent(orderId)}`);
        if (!active) return;
        if (order.status === 'PAID' || order.status === 'FULFILLED') return setPhase('PAID');
        if (order.status === 'CANCELLED' || order.status === 'EXPIRED' || order.status === 'FAILED') return setPhase('FAILED');
      } catch {
        if (!active) return;
        return setPhase('UNKNOWN');
      }
      if (polls >= MAX_POLLS) return setPhase('PENDING');
      timer = setTimeout(check, POLL_MS);
    };
    check();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [orderId]);

  const view = {
    CHECKING: { icon: <Clock className="w-12 h-12 mx-auto text-gold-300" aria-hidden="true" />, text: tr('جارٍ تأكيد الدفع مع المزوّد… لا تغلق هذه الصفحة.') },
    PAID: { icon: <BadgeCheck className="w-12 h-12 mx-auto text-emerald-300" aria-hidden="true" />, text: tr('تم استلام دفعتك وتأكيد طلبك. ستجده في لوحتك، وستصلك تحديثات التجهيز.') },
    PENDING: { icon: <Clock className="w-12 h-12 mx-auto text-amber-300" aria-hidden="true" />, text: tr('لم يصلنا تأكيد الدفع بعد. إن خُصم المبلغ فسيُحدَّث طلبك تلقائيًا خلال دقائق، ولا حاجة لإعادة الدفع.') },
    FAILED: { icon: <XCircle className="w-12 h-12 mx-auto text-rose-300" aria-hidden="true" />, text: tr('لم تكتمل عملية الدفع وأُلغي الطلب. يمكنك المحاولة من جديد من صفحة الإطلاق.') },
    UNKNOWN: { icon: <XCircle className="w-12 h-12 mx-auto text-slate-300" aria-hidden="true" />, text: tr('تعذّر عرض حالة الطلب. سجّل الدخول بنفس الحساب الذي أجريت به الطلب وافتح لوحتك.') }
  }[phase];

  return (
    <div className="majal-spread max-w-md mx-auto px-4 py-10 sm:py-14 space-y-5">
      <div className="majal-leaf-aside majal-leaf-title mj-status-head flex flex-col items-center gap-3 text-center">
        <span className="mj-status-medal" aria-hidden="true"><MajalMark size={44} /></span>
        <span className="mj-status-eyebrow">MAJAL · PAY</span>
        <h1 className="text-2xl font-black">{tr('حالة الدفع')}</h1>
      </div>
      <div className="mj-status-card rounded-[28px] p-6 sm:p-8 text-center space-y-5">
        <div className="mj-status-icon">{view.icon}</div>
        <p role="status" className="text-[15px] leading-8 text-slate-200">{view.text}</p>
        <button type="button" onClick={onDone} className="w-full sm:w-auto px-6 py-3.5 rounded-2xl mj2-btn-primary text-sm font-black">{tr('العودة إلى مجال')}</button>
      </div>
    </div>
  );
};
