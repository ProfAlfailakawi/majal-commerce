import React from 'react';
import { ChevronDown } from 'lucide-react';
import { DnaStepper } from '../dna/DnaKit';
import { journeyStages } from '../../data/journey';
import { tr } from '../../i18n';

/* The landing keeps its slower, deliberate pace and waits for the boot splash to clear. */
const STEP_MS = 750;
const REVEAL_THRESHOLD = 0.6;

/** Runs `cb` once the boot splash (#majal-splash) has faded out; returns a cancel function. */
function whenBootReady(cb: () => void): () => void {
  const root = document.documentElement;
  if (root.classList.contains('majal-ready')) { cb(); return () => {}; }
  let t: number | undefined;
  const mo = new MutationObserver(() => {
    if (!root.classList.contains('majal-ready')) return;
    mo.disconnect();
    t = window.setTimeout(cb, 560);
  });
  mo.observe(root, { attributes: true, attributeFilter: ['class'] });
  return () => { mo.disconnect(); window.clearTimeout(t); };
}

/**
 * The six MAJAL stations as one connected stepper in the single accent. The order is
 * the message; each station's explanation stays available as the node's tooltip and in
 * the «تفاصيل المحطات» disclosure, so no copy from src/data/journey.tsx is lost.
 */
export const JourneyStepper: React.FC<{
  detail?: 'body' | 'brief';
  className?: string;
  animate?: boolean;
  hold?: boolean;
  /** Which surface owns the one-time intro; the landing keeps its own key by default. */
  playKey?: string;
  /** Per-station pace; the landing keeps its slower, deliberate default. */
  stepMs?: number;
  /** Replaces the boot-splash gate (e.g. a short delay after a screen's own entrance). */
  revealGate?: (go: () => void) => () => void;
}> = ({ detail = 'body', className, animate = false, hold = false, playKey = 'landing-journey', stepMs = STEP_MS, revealGate = whenBootReady }) => {
  return (
  <div className={`journey-dna space-y-5 ${className ?? ''}`}>
    <DnaStepper
      size="lg"
      ariaLabel={tr('محطات رحلة مجال')}
      stateText={{ done: tr('محطة من الرحلة') }}
      reveal={animate}
      playKey={playKey}
      persist={false}
      hold={hold}
      stepMs={stepMs}
      threshold={REVEAL_THRESHOLD}
      revealGate={revealGate}
      steps={journeyStages.map(stage => ({
        key: stage.index,
        state: 'done' as const,
        icon: stage.icon,
        title: stage[detail],
        label: (
          <>
            <span className="journey-dna-title">{stage.title}</span>
            <span className="journey-dna-actor">{stage.actor}</span>
          </>
        )
      }))}
    />
    <details className="journey-dna-more group max-w-2xl mx-auto">
      <summary className="list-none mx-auto w-fit flex min-h-11 items-center gap-1.5 px-3 text-xs font-bold text-slate-400 hover:text-gold-300 cursor-pointer rounded-xl">{tr('تفاصيل المحطات')}
        <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <ol className="mt-3 divide-y divide-dashed divide-slate-700/60 text-start">
        {journeyStages.map(stage => (
          <li key={stage.index} className="flex gap-3 py-3">
            <span className="text-xs font-black text-gold-300 shrink-0 w-4" aria-hidden="true">{stage.index}</span>
            <p className="text-xs text-slate-400 leading-7">
              <span className="font-black text-slate-200">{stage.title}</span> · {stage[detail]}
            </p>
          </li>
        ))}
      </ol>
    </details>
  </div>
  );
};
