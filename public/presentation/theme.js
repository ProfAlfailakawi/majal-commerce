/*
 * Appearance for the partner deck, before first paint. Same rule as the app (src/lib/theme.ts):
 * the visitor's choice on majal.web.app (same origin, same storage) wins; otherwise the device.
 * High contrast reads as the dark deck. majal-deck.js follows the device and offers the picker afterwards.
 */
(function () {
  var root = document.documentElement, pref = 'auto';
  root.classList.add('js');
  try {
    var stored = window.localStorage.getItem('majal-theme-pref'), legacy = window.localStorage.getItem('majal-theme');
    if (stored) pref = stored; else if (legacy === 'dark' || legacy === 'contrast') pref = legacy;
  } catch (e) { /* storage blocked */ }
  var dark = pref === 'dark' || pref === 'contrast' || (pref !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
