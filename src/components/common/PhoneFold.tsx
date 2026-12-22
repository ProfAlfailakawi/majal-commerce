import React, { useSyncExternalStore } from 'react';
import { ChevronDown } from 'lucide-react';

/** Below Tailwind's `sm`, where the card grids fall to one column and a page grows several screens long. */
const PHONE_QUERY = '(max-width: 599px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function usePhoneWidth(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE_QUERY).matches, () => false);
}

/**
 * A secondary section: on phones it waits behind its own title, on wider screens it is simply there.
 * Same native disclosure the market already uses for «عرض المزيد»; nothing is removed.
 */
export const PhoneFold: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => {
  if (!usePhoneWidth()) return <>{children}</>;
  return (
    <details className="group rounded-2xl border border-white/10 glass-card">
      <summary className="flex items-center gap-2 min-h-11 px-4 py-2 cursor-pointer list-none [&::-webkit-details-marker]:hidden font-bold text-slate-200 text-sm">
        <span className="shrink-0" aria-hidden="true">{icon}</span>
        <span className="flex-1">{title}</span>
        <ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="p-2 pt-0">{children}</div>
    </details>
  );
};
