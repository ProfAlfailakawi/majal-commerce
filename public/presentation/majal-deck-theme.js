/*
 * Appearance for the partner deck, before first paint. Same rule as the app (src/lib/theme.ts):
 * the visitor's choice on majal.web.app (same origin, same storage) wins; otherwise the device.
 * High contrast reads as the dark deck. Without this file the CSS media query alone follows the device.
 */
(function () {
  try {
    var pref = 'auto';
    try {
      var stored = window.localStorage.getItem('majal-theme-pref');
      var legacy = window.localStorage.getItem('majal-theme');
      if (stored === 'auto' || stored === 'light' || stored === 'dark' || stored === 'contrast') pref = stored;
      else if (legacy === 'dark' || legacy === 'contrast') pref = legacy;
    } catch (e) { /* storage blocked */ }
    var dark = pref === 'auto' ? !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) : pref !== 'light';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0b1220' : '#f4f6fa');
    if (pref === 'auto' && window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var follow = function () { document.documentElement.setAttribute('data-theme', mq.matches ? 'dark' : 'light'); if (meta) meta.setAttribute('content', mq.matches ? '#0b1220' : '#f4f6fa'); };
      if (mq.addEventListener) mq.addEventListener('change', follow); else if (mq.addListener) mq.addListener(follow);
    }
  } catch (e) { /* the media query in the stylesheet still applies */ }
})();
