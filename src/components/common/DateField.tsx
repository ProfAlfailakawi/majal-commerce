import React from 'react';
import { CalendarDays } from 'lucide-react';
import { tr } from '../../i18n';

/**
 * حقل تاريخ بهوية مجال: النص العربي المنسَّق فوق حقل المتصفح نفسه (شفاف)، فيبقى منتقي
 * التاريخ الأصلي ولوحة المفاتيح وقارئ الشاشة كما هي، ولا يظهر «dd/mm/yyyy».
 * القيمة كما هي في المدخل الأصلي: yyyy-mm-dd أو yyyy-mm-ddThh:mm.
 */
type DateFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'className'> & {
  type?: 'date' | 'datetime-local';
  value: string;
  placeholder?: string;
  className?: string;
};

export const formatDateValue = (value: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!match) return '';
  const [, y, m, d, h, min] = match;
  // The parts are a wall clock already: format them as UTC so no timezone moves the day.
  const date = new Date(Date.UTC(+y, +m - 1, +d, +(h ?? 0), +(min ?? 0)));
  return new Intl.DateTimeFormat('ar-KW-u-nu-latn-ca-gregory', {
    timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
    ...(h ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(date);
};

export const DateField: React.FC<DateFieldProps> = ({ type = 'date', value, placeholder, className = '', onClick, ...rest }) => {
  const text = formatDateValue(value);
  return (
    <span className={`mj-date glass-input ${className}`}>
      <CalendarDays className="mj-date-icon" aria-hidden="true" />
      <span className={`mj-date-text ${text ? '' : 'mj-date-empty'}`} aria-hidden="true">
        {text || placeholder || (type === 'date' ? tr('اختر التاريخ') : tr('اختر التاريخ والوقت'))}
      </span>
      <input
        {...rest}
        type={type}
        value={value}
        onClick={event => {
          onClick?.(event);
          // Desktop browsers only open the picker from their own tiny icon, which is hidden here.
          try { event.currentTarget.showPicker?.(); } catch { /* unsupported or not user-activated */ }
        }}
      />
    </span>
  );
};
