import React, { Suspense, lazy, useSyncExternalStore } from 'react';

// glisse is the largest piece of the entry bundle (~360 KB of source) and only portrait phones draw it.
// Loaded on demand so the page paints first; the bar itself (look, order, behaviour) is unchanged.
const TabBar = lazy(() => import('glisse').then(m => ({ default: m.TabBar })));

/** The portrait-phone condition of the bottom tab bar (index.css, «Bottom tab bar»). Keep the two in step. */
const PHONE_BAR_QUERY = 'screen and (max-width: 767px) and (min-height: 481px)';

type GlassTheme = 'light' | 'dark' | '';

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(PHONE_BAR_QUERY);
  mq.addEventListener('change', onChange);
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-device'] });
  return () => { mq.removeEventListener('change', onChange); mo.disconnect(); };
}

function snapshot(): GlassTheme {
  if (typeof window.matchMedia !== 'function' || !window.matchMedia(PHONE_BAR_QUERY).matches) return '';
  const root = document.documentElement;
  // The iPhone Duo keeps its own bar, and «تباين عالٍ» keeps the opaque black one.
  if (root.dataset.device === 'duo') return '';
  const theme = root.getAttribute('data-theme');
  if (theme === 'contrast') return '';
  return theme === 'light' ? 'light' : 'dark'; // no attribute = dark (theme.ts)
}

/**
 * Whether the section rail is drawn as glass right now, and in which resolved appearance:
 * portrait phones only, never the Duo, never the high-contrast theme. '' = the classic bar.
 */
export function useGlassBarTheme(): GlassTheme {
  return useSyncExternalStore(subscribe, snapshot, () => '' as GlassTheme);
}

export type GlassSection = { id: string; long: string; short: string; icon: React.ReactNode };

/**
 * The phone tab bar on one piece of Liquid Glass (glisse TabBar). Navigation chrome only.
 * Same sections, order, names and icons as the classic bar; index.css places it and hands it the tokens.
 */
export function GlassSectionBar({ sections, active, theme, label, onSelect }: {
  sections: GlassSection[];
  active: string;
  theme: 'light' | 'dark';
  label: string;
  onSelect: (id: string) => void;
}) {
  // glisse 1.0.2 places the selection lens from the left edge whatever the direction, so the bar is laid
  // out left-to-right and handed the sections reversed: the first section still sits at the right of this
  // right-to-left page, and the lens sits on the tab it belongs to.
  const ordered = [...sections].reverse();
  return (
    <Suspense fallback={<div className="majal-glass-pending" aria-hidden="true" />}>
    <TabBar
      dir="ltr"
      data-theme={theme}
      aria-label={label}
      value={sections.some(s => s.id === active) ? active : null}
      onValueChange={onSelect}
      items={ordered.map(s => ({
        value: s.id,
        icon: s.icon,
        label: (
          <>
            <span className="majal-chip-long">{s.long}</span>
            <span className="majal-chip-short" aria-hidden="true">{s.short}</span>
          </>
        ),
      }))}
    />
    </Suspense>
  );
}
