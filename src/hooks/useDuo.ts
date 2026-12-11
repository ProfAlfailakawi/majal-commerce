import { useSyncExternalStore } from 'react';

/**
 * iPhone Duo postures, presentation only. «كتاب مفتوح»: the inner screen held sideways (the same box the
 * book-spread CSS uses). «وضع الوقفة»: half open with a horizontal fold — the app shell sets
 * html[data-duo-stand] and fires `duo-stand`. Neither is ever true on another phone, an iPad or a desktop.
 */
const BOOK_QUERY = 'screen and (min-width: 860px) and (max-width: 1000px) and (min-height: 500px) and (max-height: 760px) and (orientation: landscape)';

const isDuo = () => typeof document !== 'undefined' && document.documentElement.dataset.device === 'duo';

export function useDuoBook(): boolean {
  return useSyncExternalStore(
    onChange => {
      const query = window.matchMedia(BOOK_QUERY);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => isDuo() && window.matchMedia(BOOK_QUERY).matches,
    () => false,
  );
}

export function useDuoStand(): boolean {
  return useSyncExternalStore(
    onChange => {
      window.addEventListener('duo-stand', onChange);
      return () => window.removeEventListener('duo-stand', onChange);
    },
    () => document.documentElement.hasAttribute('data-duo-stand'),
    () => false,
  );
}
