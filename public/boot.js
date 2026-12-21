/*
 * Boot guard — served as an external file so the production CSP (script-src 'self')
 * allows it. Loaded synchronously before the module bundle.
 * The boot timestamp lets main.tsx hold the splash for a minimum beat.
 * Failsafe: if React has not mounted after 8s (bundle 404, thrown before mount,
 * blocked by an extension), lift the splash and show the plain-HTML fallback.
 */
(function () {
  window.__majalBootAt = Date.now();
  // Apply the appearance before first paint (keep in step with src/lib/theme.ts): the stored
  // preference (auto by default; legacy "dark"/"contrast" carried over), auto = the device setting.
  try {
    var pref = 'auto';
    try {
      var stored = window.localStorage.getItem('majal-theme-pref');
      var legacy = window.localStorage.getItem('majal-theme');
      if (stored === 'auto' || stored === 'light' || stored === 'dark' || stored === 'contrast') pref = stored;
      else if (legacy === 'dark' || legacy === 'contrast') pref = legacy;
    } catch (e) { /* storage blocked: auto */ }
    var systemDark = false;
    try { systemDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { /* light */ }
    var theme = pref === 'auto' ? (systemDark ? 'dark' : 'light') : pref;
    if (theme !== 'dark') document.documentElement.setAttribute('data-theme', theme);
    var color = theme === 'light' ? '#f7f4ec' : theme === 'contrast' ? '#000000' : '#0b1220';
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', color);
    var scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', theme === 'light' ? 'only light' : 'dark');
  } catch (e) { /* tokens fall back to the stylesheet */ }
  // Interface language (keep in step with src/i18n/index.ts): Arabic and right-to-left unless the visitor chose English.
  try {
    if (window.localStorage.getItem('majal-lang') === 'en') {
      document.documentElement.lang = 'en';
      document.documentElement.dir = 'ltr';
      document.title = 'Majal | From idea to a commercial product';
      document.addEventListener('DOMContentLoaded', function () {
        var failed = document.getElementById('majal-boot-failed');
        if (failed) {
          var h = failed.querySelector('h1'), pp = failed.querySelector('p'), r = document.getElementById('majal-boot-retry');
          if (h) h.textContent = 'Majal could not load';
          if (pp) pp.textContent = 'We could not fetch the platform files. Check your connection and try again.';
          if (r) r.textContent = 'Try again';
        }
      });
    }
  } catch (e) { /* storage blocked: Arabic */ }
  // Liquid Glass tab bar (glisse): Android Chrome pays most for refraction; it keeps the frost and the tint.
  try { if (/Android/i.test(navigator.userAgent)) document.documentElement.setAttribute('data-glisse-refraction', 'off'); } catch (e) { /* glass keeps its default */ }
  function wireRetry() {
    var retry = document.getElementById('majal-boot-retry');
    if (retry) retry.addEventListener('click', function () { location.reload(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireRetry);
  else wireRetry();
  window.setTimeout(function () {
    document.documentElement.classList.add('majal-ready');
    var root = document.getElementById('root');
    if (root && root.childElementCount === 0) {
      var fallback = document.getElementById('majal-boot-failed');
      if (fallback) fallback.hidden = false;
    }
  }, 8000);
})();
