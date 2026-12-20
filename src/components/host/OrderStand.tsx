import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCheck, SkipForward, X } from 'lucide-react';
import type { HostOrders } from '../../lib/commerceClient';
import { useDuoStand } from '../../hooks/useDuo';
import { tr, DIR } from '../../i18n';

interface Props {
  orders: HostOrders['orders'];
  awaiting: number;
  busy: string;
  /** The list's own «تم التنفيذ»: nothing about fulfilment changes here. */
  onFulfil: (orderId: string) => void;
  message: string;
}

/**
 * «وضع الوقفة»: iPhone Duo standing half open on the kitchen counter. The top half shows the oldest waiting
 * order, readable from a step away; the bottom half holds two big buttons. A layer over the page, so the page
 * is untouched when the posture ends.
 */
export const OrderStand: React.FC<Props> = ({ orders, awaiting, busy, onFulfil, message }) => {
  const standing = useDuoStand();
  const [skip, setSkip] = useState(0);
  const [closed, setClosed] = useState(false);
  React.useEffect(() => { if (!standing) setClosed(false); }, [standing]);
  if (!standing || closed || !orders.length) return null;
  const order = orders[skip % orders.length];
  return createPortal(
    <div className="majal-stand" role="dialog" aria-label={tr('الطلب التالي للتنفيذ')} dir={DIR}>
      <div className="majal-stand-show" aria-live="polite">
        <div className="majal-stand-kicker">{order.fulfillment === 'DELIVERY' ? tr('توصيل') : tr('استلام')}{order.branch ? ` · ${order.branch}` : ''} {tr('· بانتظار التنفيذ')} {awaiting}</div>
        <div className="majal-stand-product">{order.product}</div>
        <div className="majal-stand-units">× {order.units}</div>
        <div className="majal-stand-who">{order.customer}</div>
      </div>
      <div className="majal-stand-act">
        <button type="button" disabled={Boolean(busy)} onClick={() => onFulfil(order.id)} className="majal-stand-done"><CheckCheck aria-hidden="true" />{busy === order.id ? tr('جارٍ التنفيذ…') : tr('تم التنفيذ')}</button>
        <div className="majal-stand-row">
          <button type="button" disabled={orders.length < 2} onClick={() => setSkip(n => n + 1)}><SkipForward className="rtl:-scale-x-100" aria-hidden="true" />{tr('الطلب التالي')}</button>
          <button type="button" onClick={() => setClosed(true)}><X aria-hidden="true" />{tr('القائمة')}</button>
        </div>
        {message && <div role="status" className="majal-stand-msg">{message}</div>}
      </div>
    </div>,
    document.body,
  );
};
