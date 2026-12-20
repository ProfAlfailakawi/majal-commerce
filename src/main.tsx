import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {loadDictionary} from './i18n';
import './index.css';
import './components/dna/dna-theme.css';
import './motion.css';
import {installMotionReveal} from './lib/motionReveal';
import {installAppUpdate} from './lib/app-update';
import {installDuoMarkers} from './lib/duo-markers';
import {installDockMotion} from './lib/dockMotion';
import {installThemeSync} from './lib/theme';
import './dock-motion.css';
import './design/signature.css'; // «توقيع مجال»: keep last

/**
 * Lifts the boot screen painted by index.html.
 *
 * Two rules the naive "hide it on mount" version gets wrong:
 *
 *  - A warm cache mounts in well under 100ms, and a brand that flashes for one frame
 *    reads as a rendering glitch rather than an intro. The splash is therefore held to
 *    a minimum beat measured from the timestamp index.html recorded at parse time —
 *    never from here, which already runs after the bundle downloaded.
 *  - The element is removed from the DOM only after its fade completes, so the
 *    transition is actually seen, and so a permanently-hidden overlay can never sit on
 *    top of the app swallowing clicks if the transition never fires.
 */
// The minimum beat only stops a warm cache from flashing the brand for a single frame; it
// is not an intro to sit through. It used to wait for the whole draw-in choreography
// (2.4s + the fade ≈ 3s on every open, audit Dec 2026), which made the app feel slow.
// Now a warm open lifts after 0.7s; a cold open lifts as soon as React has painted,
// whichever is later. The splash itself (mark, animation, colours) is unchanged.
const MIN_SPLASH_MS = 700;
const FADE_MS = 560;

function dismissBootSplash() {
  const splash = document.getElementById('majal-splash');
  if (!splash) return;

  const bootAt = (window as unknown as { __majalBootAt?: number }).__majalBootAt ?? Date.now();
  const remaining = Math.max(0, MIN_SPLASH_MS - (Date.now() - bootAt));

  window.setTimeout(() => {
    document.documentElement.classList.add('majal-ready');
    window.setTimeout(() => splash.remove(), FADE_MS);
  }, remaining);
}

installThemeSync();
installDuoMarkers();

// The interface language is decided before any screen module runs, so constants that hold labels are built in it.
void loadDictionary().then(() => import('./App.tsx')).then(({default: App}) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});

// التحديث الذاتي الصامت: بصمة الإصدار، منارتها، ثم التحديث والتصعيد عند اللزوم.
installAppUpdate();

// Two frames: the first is the commit React just scheduled, the second is the browser
// having actually painted it. Dismissing on the first would cross-fade the splash into
// a blank frame.
requestAnimationFrame(() => requestAnimationFrame(dismissBootSplash));

// Register the service worker so the app is installable and launches offline. Production
// only: a SW in dev would cache Vite's HMR chunks and fight live reload. Registered after
// `load` so it never competes with the first paint or the bundle fetch for bandwidth.
installMotionReveal();

// حركة شريط الأقسام (بصرية فقط): على الهاتف والدوو وحدهما؛ iPad وسطح المكتب كما هما.
if (document.documentElement.dataset.device === 'duo' || window.matchMedia('(max-width: 743px)').matches) {
  installDockMotion({dock: '.majal-section-rail', link: '.majal-section-chip', active: '.majal-section-chip[aria-current="page"]'});
}
installDockMotion({
  dock: '.majal-desktop-nav',
  link: ':scope > button, :scope > div > button',
  active: '.majal-more-current, button[aria-current="page"]',
  hover: true,
});

// Hidden Duo widget-corner diagnostic: nothing loads unless the URL asks for it.
if (new URLSearchParams(window.location.search).get('duo-debug') === '1') {
  void import('./lib/duoDebug').then(m => m.startDuoDebug());
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      // A failed SW registration must never break the app — the page works without it.
      console.error('MAJAL service worker registration failed:', error);
    });
  });
}
