/* The gate from the MAJAL mark, repeated into a corridor. Moving on is walking through it. */
window.Art = (function () {
  var cv = document.getElementById('art'), cx = cv.getContext('2d'), deck, W = 0, H = 0, D = 1, raf = 0, C = {}, now = 0, cam = 0, from = 0, to = 0, t0 = 0, dur = 1, box = null, boxA = null, boxB = null, last = 0, drift = 0;
  var K = 3, Q = 1.26, SP = 312, X = 500, Y = 400;
  var TOP = { /* x and y (0..1) of the vault at angle a */
    round: function (a) { return [Math.cos(a), Math.sin(a)]; },
    pointed: function (a) { var x = Math.cos(a), c = .55, k = Math.sqrt(1 - Math.pow(c / (1 + c), 2)); return [x, Math.sqrt(Math.max(0, 1 - Math.pow((Math.abs(x) + c) / (1 + c), 2))) / k]; },
    ogee: function (a) { var x = Math.cos(a); return [x, .8 * Math.sin(a) + .2 * Math.exp(-Math.abs(x) * 7)]; },
    lobed: function (a) { var r = .93 + .07 * Math.abs(Math.cos(a * 4)); return [Math.cos(a) * r, Math.sin(a) * r]; },
    tudor: function (a) { var x = Math.cos(a); return [x, Math.pow(1 - Math.pow(Math.abs(x), 2.7), 1 / 2.7)]; }
  };
  function shape(j) { var s = deck.slides[Math.max(0, Math.min(deck.slides.length - 1, Math.round(j / K)))]; return TOP[s.getAttribute('data-art')] || TOP.round; }
  function pts(j, inset) { var f = shape(j), o = [[-500 + inset, 340]], n = 56; for (var i = 0; i <= n; i++) { var p = f(Math.PI * (1 - i / n)); o.push([p[0] * (500 - inset), SP - Y - p[1] * (SP - inset)]); } o.push([500 - inset, 340]); return o; }
  function plan(i) { var m = deck.slides[i].querySelector('svg.g').getCTM ? place(i) : null; return m; }
  function place(i) { /* the gate sits where the figure will come to rest, whatever the entrance scale is doing now */
    var f = deck.slides[i].querySelector('.fig'), st = document.getElementById('stage').getBoundingClientRect(), k = st.width / document.getElementById('stage').offsetWidth, x = 0, y = 0, e = f; while (e && e.id !== 'stage') { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent; }
    var w = f.offsetWidth, h = f.offsetHeight, s = Math.min(w / 1000, h / 740); return { x: st.left + (x + w / 2) * k, y: st.top + (y + h / 2 + (Y - 370) * s) * k, s: s * k, l: st.left + x * k, r: st.left + (x + w) * k, t: st.top + y * k };
  }
  function layers(c, m) { /* far to near: what is drawn for a camera at c, with m = how much it is moving */
    var o = [], j; for (j = Math.floor(c) + 10; j >= Math.ceil(c) - 5; j--) { var s = Math.pow(Q, c - j), main = ((j % K) + K) % K === 0, a; if (j < -6) continue;
      if (s < .97) a = m * Math.min(1, .25 + s); else if (s < 1.03) a = 1; else a = Math.max(0, (main ? .95 : .6) * Math.pow(.42 + .3 * m, (s - 1) * 2.6)) * (1 - .35 * (1 - m)); if (a > .015) o.push({ j: j, s: s, a: a, main: main }); } return o;
  }
  function trace(p, s) { cx.beginPath(); p.forEach(function (q, i) { cx[i ? 'lineTo' : 'moveTo'](q[0] * s, q[1] * s); }); }
  function mix(a, b, k) { var o = {}; for (var n in a) o[n] = a[n] + (b[n] - a[n]) * k; return o; }
  function draw(t) {
    raf = 0; var p = Math.min(1, (t - t0) / dur), e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2, hero = deck.slides[now].hasAttribute('data-open') && !deck.calm();
    cam = from + (to - from) * e; box = boxA && boxB ? mix(boxA, boxB, e) : boxB; var m = p < 1 ? Math.sin(Math.PI * p) : 0, open = 0;
    if (deck.slides[now].hasAttribute('data-open')) { open = Math.max(m, e); if (hero) drift += Math.min(60, t - last) * .00016 * e; } else drift *= 1 - e; last = t; m = Math.max(m, open);
    if (!box) return; paint(cx, m, open);
    if (p < 1 || hero && !document.hidden) raf = requestAnimationFrame(draw);
  }
  function paint(c, m, open) {
    c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, W, H); c.save(); c.translate(box.x, box.y); c.scale(box.s, box.s);
    var g = c.createLinearGradient(-500, -400, 500, 340); g.addColorStop(0, C.gold1); g.addColorStop(.42, C.gold2); g.addColorStop(1, C.gold3);
    var L = layers(cam, m), at = L.filter(function (l) { return Math.abs(l.s - 1) < .13; })[0], done = false;
    function floor() { /* the inside: a lit room at rest, a corridor of light while walking */
      if (done) return; done = true; var j = Math.round(cam / K) * K; trace(pts(j, 0), open ? 1 : (at ? at.s : 1)); var r = c.createRadialGradient(0, -120, 0, 0, 0, 640); r.addColorStop(0, m > .02 ? blend(C.gate, C.glow, m * .85) : C.gate); r.addColorStop(1, blend(C.gate2, C.night, m)); c.fillStyle = r; c.globalAlpha = 1; c.fill();
    }
    floor(); c.lineJoin = 'round'; c.lineCap = 'butt';
    if (m > .02) { c.globalAlpha = m * .5; c.strokeStyle = g; c.lineWidth = 1.6; [[-500, 340], [500, 340], [-500, -88], [500, -88], [0, -400], [-380, -290], [380, -290]].forEach(function (q) { c.beginPath(); c.moveTo(q[0] * .1, q[1] * .1); c.lineTo(q[0] * .985, q[1] * .985); c.stroke(); }); }
    if (open) { c.save(); trace(pts(Math.round(cam / K) * K, 0), 1); c.clip(); L = L.filter(function (l) { return l.s > .97; }); layers(cam + drift, m).forEach(function (l) { if (l.s < 1.27) gate(l); }); c.restore(); }
    L.forEach(gate);
    function gate(l) { var P = pts(l.j, 0); c.globalAlpha = l.a; c.strokeStyle = g; c.lineWidth = (l.main ? 15 : 4.5) * l.s; trace(P, l.s); c.stroke(); if (l.main) { c.lineWidth = 2.6 * l.s; c.globalAlpha = l.a * .8; trace(pts(l.j, 22), l.s); c.stroke(); } }
    if (open > .02) { c.globalAlpha = open; var u = c.createRadialGradient(0, 0, 0, 0, 0, 120); u.addColorStop(0, C.gold1); u.addColorStop(1, alpha(C.gold1, 0)); c.fillStyle = u; c.beginPath(); c.arc(0, 0, 120, 0, 7); c.fill(); }
    c.restore(); /* the words stay clear of the echoes */
    var tall = document.documentElement.classList.contains('tall'), f; c.save(); c.globalCompositeOperation = 'destination-out';
    var s = deck.slides[now].querySelector('.t').getBoundingClientRect(), pad = 26 * box.s; c.globalAlpha = 1 - Math.min(.85, open ? 0 : m); if (tall) { f = c.createLinearGradient(0, box.t - 4 * pad, 0, box.t); f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = f; c.fillRect(0, 0, W, box.t); }
    else if (s.left > box.x) { f = c.createLinearGradient(box.r + 3.4 * pad, 0, box.r + pad, 0); f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = f; c.fillRect(box.r + pad, 0, W, H); }
    else { f = c.createLinearGradient(box.l - 3.4 * pad, 0, box.l - pad, 0); f.addColorStop(0, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = f; c.fillRect(0, 0, box.l - pad, H); } c.restore();
  }
  function hex(v) { return [1, 3, 5].map(function (i) { return parseInt(v.slice(i, i + 2), 16); }); }
  function blend(a, b, k) { a = hex(a); b = hex(b); return 'rgb(' + a.map(function (x, i) { return Math.round(x + (b[i] - x) * k); }).join(',') + ')'; }
  function alpha(a, k) { return 'rgba(' + hex(a).join(',') + ',' + k + ')'; }
  function kick() { if (!raf) raf = requestAnimationFrame(draw); }
  document.addEventListener('visibilitychange', function () { last = performance.now(); if (deck) kick(); });
  return {
    init: function (d) { deck = d; this.theme(true); },
    resize: function (i) { W = innerWidth; H = innerHeight; D = Math.min(2, devicePixelRatio || 1); cv.width = W * D; cv.height = H * D; if (i >= 0) { boxA = null; boxB = place(i); from = to = i * K; t0 = 0; dur = 1; kick(); } },
    theme: function (first) { var s = getComputedStyle(document.documentElement); ['gold1', 'gold2', 'gold3', 'gate', 'gate2', 'glow', 'night'].forEach(function (k) { C[k] = s.getPropertyValue('--' + k).trim(); }); if (!first) kick(); },
    go: function (a, i) { now = i; boxA = a < 0 ? null : (box || place(a)); boxB = place(i); from = a < 0 ? i * K : cam; drift %= 1; to = i * K; t0 = last = performance.now(); dur = a < 0 || deck.calm() ? 1 : 1150; kick(); },
    paper: function (s, i) { /* the same gate, printed */
      now = i; box = place(i); var st = document.getElementById('stage').getBoundingClientRect(), sr = s.getBoundingClientRect(), k = 1600 / st.width, bx = (box.x - sr.left) * k, by = (box.y - sr.top) * k, sc = box.s * k, old = s.querySelector('.paper'); if (old) old.remove();
      var open = s.hasAttribute('data-open') ? 1 : 0, f = function (n) { return Math.round(n * 10) / 10; }, d = function (p, z) { return 'M' + p.map(function (q) { return f(q[0] * z) + ' ' + f(q[1] * z); }).join('L'); }, flip = s.querySelector('.t').offsetLeft < s.querySelector('.fig').offsetLeft, edge = flip ? (box.l - sr.left) * k - 96 * sc : (box.r - sr.left) * k + 96 * sc, id = 'p' + i, h = '', bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), fade = 78 * sc;
      h += '<defs><linearGradient id="' + id + 'g" gradientUnits="userSpaceOnUse" x1="-500" y1="-400" x2="500" y2="340"><stop offset="0" stop-color="' + C.gold1 + '"/><stop offset=".42" stop-color="' + C.gold2 + '"/><stop offset="1" stop-color="' + C.gold3 + '"/></linearGradient><radialGradient id="' + id + 'r" gradientUnits="userSpaceOnUse" cx="0" cy="-120" r="640"><stop offset="0" stop-color="' + (open ? blend(C.gate, C.glow, .85) : C.gate) + '"/><stop offset="1" stop-color="' + (open ? C.night : C.gate2) + '"/></radialGradient><clipPath id="' + id + 'c"><rect x="' + (flip ? f(edge) : 0) + '" y="0" width="' + f(flip ? 1600 - edge : edge) + '" height="900"/></clipPath><linearGradient id="' + id + 'f" x1="' + (flip ? 1 : 0) + '" x2="' + (flip ? 0 : 1) + '" y1="0" y2="0"><stop offset="0" stop-color="' + bg + '" stop-opacity="0"/><stop offset="1" stop-color="' + bg + '"/></linearGradient></defs>';
      h += '<g clip-path="url(#' + id + 'c)"><g transform="translate(' + f(bx) + ' ' + f(by) + ') scale(' + sc.toFixed(4) + ')" fill="none" stroke="url(#' + id + 'g)"><path d="' + d(pts(i * K, 0), 1) + 'Z" fill="url(#' + id + 'r)" stroke="none"/>';
      layers(i * K, open).forEach(function (l) { h += '<path d="' + d(pts(l.j, 0), l.s) + '" stroke-width="' + f((l.main ? 15 : 4.5) * l.s) + '" opacity="' + l.a.toFixed(2) + '"/>' + (l.main ? '<path d="' + d(pts(l.j, 22), l.s) + '" stroke-width="' + f(2.6 * l.s) + '" opacity="' + (l.a * .8).toFixed(2) + '"/>' : ''); });
      s.insertAdjacentHTML('afterbegin', '<svg class="paper" viewBox="0 0 1600 900" aria-hidden="true">' + h + '</g></g><rect x="' + f(flip ? edge - 1 : edge - fade) + '" y="0" width="' + f(fade + 1) + '" height="900" fill="url(#' + id + 'f)"/></svg>');
    }
  };
})();
/* Deck engine. Arrows / space / swipe move; N notes; F full screen; T appearance; #7 opens slide 7.
   The picture layer (window.Art) is drawn once per deck and carries the same shapes from slide to slide. */
(function () {
  var root = document.documentElement, stage = document.getElementById('stage');
  var S = [].slice.call(document.querySelectorAll('.s')), n = S.length, cur = -1, touch = null, idle = 0;
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  var $ = function (id) { return document.getElementById(id); };
  var Deck = window.Deck = { slides: S, calm: function () { return calm.matches; }, index: function () { return cur; } };

  function fit() {
    var w = innerWidth, h = innerHeight, a = w / h, W, H;
    if (a >= 1) { H = 900; W = Math.max(1200, Math.min(1950, 900 * a)); }
    else { W = 900; H = Math.max(1200, Math.min(1950, 900 / a)); }
    root.classList.toggle('tall', a < 1); root.classList.toggle('snug', a >= 1 && a < 1.5);
    stage.style.width = W + 'px'; stage.style.height = H + 'px';
    stage.style.transform = 'translate(-50%,-50%) scale(' + Math.min(w / W, h / H) + ')';
    if (window.Art) Art.resize(cur);
  }
  function count(el) {
    var end = el.getAttribute('data-n') || el.textContent; el.setAttribute('data-n', end);
    var v = parseFloat(end.replace(/,/g, '')); if (calm.matches || !isFinite(v)) { el.textContent = end; return; }
    var t0 = performance.now(), comma = end.indexOf(',') > 0, dec = (end.split('.')[1] || '').length;
    (function f(t) {
      var p = Math.min(1, (t - t0) / 1300), x = v * (1 - Math.pow(1 - p, 4));
      if (p >= 1) { el.textContent = el.getAttribute('data-n'); return; }
      el.textContent = comma ? Math.round(x).toLocaleString('en-US') : x.toFixed(dec); requestAnimationFrame(f);
    })(t0);
  }
  function go(i, first) {
    i = Math.max(0, Math.min(n - 1, i)); if (i === cur) return;
    var from = cur; cur = i;
    S.forEach(function (s, j) { s.classList.toggle('on', j === i); s.classList.toggle('past', j < i); s.inert = j !== i; });
    [].forEach.call(S[i].querySelectorAll('[data-count]'), count);
    $('prog').style.width = (i / Math.max(1, n - 1) * 100) + '%';
    $('pos').textContent = (i + 1) + ' / ' + n;
    $('prev').disabled = i === 0; $('next').disabled = i === n - 1;
    var note = S[i].querySelector('aside.n'); $('notes').innerHTML = note ? note.innerHTML : '';
    if (!first) { $('say').textContent = (S[i].querySelector('h1,h2') || {}).textContent || ''; try { history.replaceState(null, '', '#' + (i + 1)); } catch (e) { /* file:// */ } }
    if (window.Art) Art.go(from, i);
  }
  Deck.go = go;

  /* appearance: auto follows the device; the choice is kept under the site's own key */
  var KEY = root.getAttribute('data-theme-key'), dark = matchMedia('(prefers-color-scheme: dark)'), NAMES = { auto: 'تلقائي', light: 'نهاري', dark: 'ليلي' };
  function pref() { try { var v = localStorage.getItem(KEY); return NAMES[v] ? v : (v === 'contrast' ? 'dark' : 'auto'); } catch (e) { return 'auto'; } }
  function paint(p) {
    root.setAttribute('data-theme', p === 'auto' ? (dark.matches ? 'dark' : 'light') : p);
    $('mode').setAttribute('aria-label', 'المظهر: ' + NAMES[p]); $('mode').title = 'المظهر: ' + NAMES[p];
    $('mode').querySelector('use').setAttribute('href', p === 'auto' ? '#i-sun-moon' : p === 'dark' ? '#i-moon' : '#i-sun');
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (window.Art) Art.theme();
  }
  function cycle() { var p = { auto: 'light', light: 'dark', dark: 'auto' }[pref()]; try { localStorage.setItem(KEY, p); } catch (e) { /* storage blocked */ } paint(p); }
  dark.addEventListener('change', function () { paint(pref()); });

  function full() { if (document.fullscreenElement) document.exitFullscreen(); else if (root.requestFullscreen) root.requestFullscreen(); }
  function notes() { var on = root.classList.toggle('noted'); $('note').setAttribute('aria-pressed', on); }
  $('next').onclick = function () { go(cur + 1); }; $('prev').onclick = function () { go(cur - 1); };
  $('mode').onclick = cycle; $('note').onclick = notes; $('wide').onclick = full;
  if (!root.requestFullscreen) $('wide').hidden = true;
  addEventListener('keydown', function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key, onBtn = /^(BUTTON|A)$/.test((document.activeElement || {}).tagName || '');
    if (k === 'ArrowLeft' || k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !onBtn)) go(cur + 1);
    else if (k === 'ArrowRight' || k === 'ArrowUp' || k === 'PageUp') go(cur - 1);
    else if (k === 'Home') go(0); else if (k === 'End') go(n - 1);
    else if (/^[nN]$|^ى$/.test(k)) notes(); else if (/^[fF]$|^ب$/.test(k)) full(); else if (/^[tT]$|^ف$/.test(k)) cycle();
    else if (k === 'Escape') { root.classList.remove('noted'); $('note').setAttribute('aria-pressed', 'false'); return; } else return;
    e.preventDefault();
  });
  addEventListener('touchstart', function (e) { touch = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
  addEventListener('touchend', function (e) {
    if (!touch || root.classList.contains('noted')) return;
    var x = e.changedTouches[0].clientX - touch[0], y = e.changedTouches[0].clientY - touch[1]; touch = null;
    if (Math.abs(x) > 46 && Math.abs(x) > Math.abs(y) * 1.3) go(cur + (x > 0 ? 1 : -1));
  }, { passive: true });
  stage.addEventListener('click', function (e) { if (e.target.closest('a,button') || String(getSelection())) return; if (matchMedia('(pointer:fine)').matches) go(cur + (e.clientX > innerWidth * .8 ? -1 : 1)); });
  addEventListener('pointermove', function () { root.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(function () { root.classList.add('idle'); }, 2600); });
  addEventListener('hashchange', function () { var h = parseInt(location.hash.slice(1), 10); if (h) go(h - 1); });
  addEventListener('resize', fit);

  /* paper: the picture layer is written into each slide as SVG, in its final state */
  Deck.print = function () { if (root.classList.contains('tall')) root.classList.remove('tall'); stage.style.width = '1600px'; stage.style.height = '900px'; if (window.Art) S.forEach(function (s, i) { Art.paper(s, i); }); [].forEach.call(document.querySelectorAll('[data-n]'), function (e) { e.textContent = e.getAttribute('data-n'); }); };
  addEventListener('beforeprint', Deck.print);
  addEventListener('afterprint', function () { [].forEach.call(document.querySelectorAll('.paper'), function (e) { e.remove(); }); fit(); });

  if (window.Art) Art.init(Deck);
  fit(); paint(pref());
  function start() { fit(); go((parseInt(location.hash.slice(1), 10) || 1) - 1, true); }
  start();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (window.Art) Art.resize(cur); });
})();
