// Runs in every frame (player iframes too). Top frame owns the settings panel;
// settings reach cross-origin iframes via postMessage.
(() => {
  if (window.__hdx) return;
  // Cloudflare's human check (its iframe) must see an untouched browser, or it can keep re-asking.
  if (/(^|\.)cloudflare\.com$/.test(location.hostname)) return;
  window.__hdx = 1;
  const K = ['vol', 'hdr', 'br', 'ct', 'sat', 'spd', 'cmp', 'up', 'q', 'bg'];
  const DEF = [100, 0, 100, 100, 100, 100, 0, 0, 0, 0];
  const pack = (a) => Object.fromEntries(K.map((k, i) => [k, a[i]]));
  let S = pack([/*S*/]);
  const isTop = window === window.top;
  // Per-launch state lives in localStorage tagged with this launch's id: the site's film pages
  // (COOP same-origin) start with an empty sessionStorage.
  const LAUNCH = '/*L*/';
  const launchGet = (k) => { const v = localStorage.getItem(k) || ''; const i = v.indexOf('|');
    return i >= 0 && v.slice(0, i) === LAUNCH ? v.slice(i + 1) : null; };
  const launchSet = (k, v) => localStorage.setItem(k, LAUNCH + '|' + v);

  // The site's router swaps pages in place (pushState): the sidebar and the player's progress then stayed
  // tied to the loaded page (a film saved twice, once with an episode). Every page change is a real load.
  const push = history.pushState, to = (u) => u != null && new URL(u, location.href);
  if (isTop) history.pushState = function (s, t, u) { const n = to(u);
    return n && n.origin === location.origin && n.pathname !== location.pathname ? location.assign(n.href) : push.apply(this, arguments); };
  // ...and fast: a link held under the mouse is fetched ahead (Chromium speculation rules, HTML only, ~5x faster).
  if (isTop) document.addEventListener('DOMContentLoaded', () => { const r = document.createElement('script'); r.type = 'speculationrules';
    r.textContent = JSON.stringify({ prefetch: [{ eagerness: 'moderate', where: { and: [{ href_matches: '/*' }, { not: { href_matches: ['/rplayer/*', '/*cikis*', '/*logout*'] } }] } }] });
    document.head.append(r); });
  // Player frame: keep 30 s of played video (rewinds) instead of all of it: less RAM over a long film.
  // JW Player hands setup's hlsjsConfig to hls.js (measured; it ignores a longer forward buffer).
  let jw;
  if (!isTop) Object.defineProperty(window, 'jwplayer', { configurable: true, get: () => jw, set: (f) => { jw = typeof f !== 'function' ? f : new Proxy(f, { apply(t, self, a) {
    const api = Reflect.apply(t, self, a);
    if (api && api.setup && !api.__hdxb) { const setup = api.setup; api.__hdxb = 1; api.setup = function (c) {
      return setup.call(this, Object.assign({}, c, { hlsjsConfig: Object.assign({ backBufferLength: 30 }, c && c.hlsjsConfig) })); }; }
    return api; } }); } });

  // Count every media byte the page's player downloads (MSE), and keep its buffers for quality switches.
  const sbs = new Set(); let netBytes = 0;
  try {
    const SB = SourceBuffer.prototype, append = SB.appendBuffer;
    SB.appendBuffer = function (d) { sbs.add(this); netBytes += (d && d.byteLength) || 0; return append.apply(this, arguments); };
  } catch (e) { /* no MSE in this frame */ }

  // Rapidrame's player overlays a "VIP Sitemize Giriş" link to another site.
  const noVip = Object.assign(document.createElement('style'), { textContent: 'a.btn-vip{display:none!important}' });
  document.addEventListener('DOMContentLoaded', () => document.head.appendChild(noVip));

  // ---------- splash: app-style loading screen on the first page of a session ----------
  if (isTop && launchGet('hdxs') === null) {
    // Like a Windows app launch: the site's own icon on the window color, a progress ring under it.
    const sp = document.createElement('div');
    sp.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host{all:initial;position:fixed;inset:0;z-index:2147483647;background:#141414;transition:opacity .25s ease}
      canvas{position:absolute;left:50%;top:50%;width:112px;height:112px;margin:-76px 0 0 -56px} /* same spot as the window's own icon (main.rs) */
      svg{position:absolute;left:50%;top:50%;width:28px;height:28px;margin:72px 0 0 -14px;animation:spin 1.6s linear infinite}
      circle{fill:none;stroke:#ffffffb3;stroke-width:2.5;stroke-linecap:round;stroke-dasharray:24 52} /* spins on the compositor only: no stutter */
      @keyframes spin{to{transform:rotate(360deg)}}
      @media (prefers-reduced-motion:reduce){svg{animation:none}}
    </style><canvas width="192" height="192"></canvas><svg viewBox="0 0 28 28" role="progressbar" aria-label="Yükleniyor"><circle cx="14" cy="14" r="12"/></svg>`;
    // Drawn on a canvas, not an <img>: Cloudflare's check page forbids data: images (CSP), a decoded Blob is not a fetch.
    createImageBitmap(new Blob([Uint8Array.from(atob('/*ICON*/'), (c) => c.charCodeAt(0))], { type: 'image/png' }))
      .then((b) => sp.shadowRoot.querySelector('canvas').getContext('2d').drawImage(b, 0, 0), () => {});
    // Attach before the page paints anything (documentElement does not exist yet at injection time).
    const noBar = document.createElement('style');
    noBar.textContent = 'html{scrollbar-width:none}'; // hide the site's scrollbar behind the splash
    // A popover sits in the top layer, above the settings UI and the sidebar: never moved, so it never restarts (blinked).
    const attach = () => document.documentElement && (document.documentElement.append(noBar, sp), sp.popover = 'manual', sp.showPopover(), true);
    if (!attach()) new MutationObserver((_, o) => attach() && o.disconnect()).observe(document, { childList: true });
    requestAnimationFrame(() => requestAnimationFrame(() => window.ipc.postMessage('shown'))); // painted: the app's splash icon may go
    const challenge = () => /just a moment/i.test(document.title) || location.search.includes('__cf_chl');
    let gone = false;
    const hide = (done) => {
      if (gone) return;
      gone = true; if (done) launchSet('hdxs', '1');
      sp.style.opacity = '0';
      setTimeout(() => { sp.remove(); noBar.remove(); }, 300);
    };
    document.addEventListener('DOMContentLoaded', () => {
      // Cloudflare's check runs behind the splash; it reloads into the site when passed. Still here after
      // 10 s means it wants a click, so step aside.
      if (challenge()) setTimeout(() => hide(false), 10000);
      else setTimeout(() => hide(true), 1500); // don't wait for every poster image
    });
    window.addEventListener('load', () => { if (!challenge()) hide(true); });
    setTimeout(() => { if (!challenge()) hide(false); }, 12000);
  }

  // ---------- audio: boost + compressor (only hooked once needed) ----------
  let ctx; const nodes = new WeakMap();
  function audio(v) {
    let n = nodes.get(v);
    if (!n) {
      if (S.vol <= 100 && !S.cmp) return;
      try {
        ctx = ctx || new AudioContext();
        const src = ctx.createMediaElementSource(v);
        const c = ctx.createDynamicsCompressor();
        const g = ctx.createGain();
        src.connect(c); c.connect(g); g.connect(ctx.destination);
        n = { c, g };
        nodes.set(v, n);
      } catch (e) { return; }
    }
    n.g.gain.value = S.vol / 100;
    n.c.threshold.value = S.cmp ? -24 : 0;
    n.c.ratio.value = S.cmp ? 6 : 1;
    n.c.knee.value = S.cmp ? 20 : 0;
    if (ctx.state === 'suspended') ctx.resume();
  }

  /*UP*/
  /*HIST*/ /*WATCH*/ /*POST*/

  function video(v) {
    let b = S.br / 100, c = S.ct / 100, s = S.sat / 100;
    if (S.hdr) { b *= 1.05; c *= 1.18; s *= 1.3; }
    const f = b === 1 && c === 1 && s === 1 ? '' : `brightness(${b}) contrast(${c}) saturate(${s})`;
    // up 6 = AI (RTX): leave the video untouched so the NVIDIA driver's RTX Video Super Resolution
    // can upscale it; any CSS filter or our canvas takes the video off that path.
    const ai = S.up === 6; v.style.filter = ai ? '' : f;
    if (v.__spd !== S.spd) { v.playbackRate = S.spd / 100; v.__spd = S.spd; }
    audio(v);
    upscale(v);
    const u = ups.get(v);
    if (u) u.cv.style.filter = f;
  }
  // ---------- quality: drive the site's own JW Player, no custom player ----------
  // q: 0 auto (player decides), 1 highest, 2 balanced (<=720p), 3 data saver (lowest)
  const resName = (w, h) => (w >= 1800 ? '1080p' : w >= 1200 ? '720p' : w >= 960 ? '540p' : w >= 800 ? '480p' : h + 'p');
  let qLevels = -1; // real quality levels of the current source (-1: no player seen yet)
  // Switch right away: drop everything buffered from the playhead on, then seek in place so the
  // player fetches the current segment in the new quality now (without the seek hls.js can stall).
  function flushAhead(v) {
    const list = [...sbs];
    const busy = () => list.some((b) => { try { return b.updating; } catch (e) { return false; } });
    if (busy()) return void setTimeout(() => flushAhead(v), 20);
    const from = v.currentTime;
    list.forEach((b) => {
      try {
        if (b.buffered.length && b.buffered.end(b.buffered.length - 1) > from) b.remove(from, Infinity);
      } catch (e) { sbs.delete(b); } // detached (old video)
    });
    const seek = () => (busy() ? setTimeout(seek, 20) : (v.currentTime = from));
    seek();
  }
  function quality() {
    let p;
    try { p = window.jwplayer && window.jwplayer(); } catch (e) { return; }
    if (!p || !p.getQualityLevels) return;
    if (!p.__hdxq) { p.__hdxq = 1; p.on('levels', quality); }
    const L = p.getQualityLevels() || [];
    const real = L.map((l, i) => ({ i, w: l.width || 0, b: l.bitrate || 0 })).filter((l) => l.w);
    if (real.length > 1) {
      const hi = real.reduce((a, c) => (c.w > a.w || (c.w === a.w && c.b > a.b) ? c : a));
      const lo = real.reduce((a, c) => (c.w < a.w || (c.w === a.w && c.b < a.b) ? c : a));
      const mid = real.filter((l) => l.w <= 1280).reduce((a, c) => (!a || c.w > a.w ? c : a), null) || lo;
      let want = [-1, hi.i, mid.i, lo.i][S.q];
      if (!S.q && p.__hdxForced) want = L.findIndex((l) => !l.width); // back to the player's Auto
      const userChange = p.__hdxLastQ !== undefined && p.__hdxLastQ !== S.q;
      p.__hdxLastQ = S.q;
      if (want >= 0 && p.getCurrentQuality() !== want) {
        p.setCurrentQuality(want);
        const v = document.querySelector('video');
        if (userChange && v) flushAhead(v);
      }
      p.__hdxForced = !!S.q;
    }
    if (real.length !== qLevels) {
      qLevels = real.length;
      if (ui) ui.sync();
      if (!isTop) window.top.postMessage({ __hdxql: qLevels }, '*');
    }
  }

  // ---------- live meter: real bytes the player downloads, real decoded resolution ----------
  let live = null, meter = 0;
  function startMeter() {
    if (meter) return;
    let last = netBytes;
    const raw = [], hist = [];
    meter = setInterval(() => {
      const v = [...document.querySelectorAll('video')].find((x) => x.videoWidth);
      if (!v) return;
      raw.push(netBytes - last);
      last = netBytes;
      if (raw.length > 10) raw.shift();
      // Players fetch in multi-second chunks: a 10 s rolling average turns bursts into a steady rate.
      const avg = raw.reduce((a, b) => a + b, 0) / raw.length;
      hist.push(avg);
      if (hist.length > 40) hist.shift();
      setLive({ w: v.videoWidth, h: v.videoHeight, mbps: (avg * 8) / 1e6, total: netBytes, hist: hist.slice(), on: avg > 0,
        pos: v.currentTime, dur: v.duration });
    }, 1000);
  }
  function setLive(L) {
    live = L;
    if (ui) ui.live();
    if (isTop) watched(L.pos, L.dur); else window.top.postMessage({ __hdxlive: L }, '*');
  }

  // Data saver: stop buffering while the window is minimized / hidden.
  document.addEventListener('visibilitychange', () => {
    if (!S.bg || document.visibilityState !== 'hidden' || document.pictureInPictureElement) return; // PiP: keep playing
    document.querySelectorAll('video').forEach((v) => { if (!v.paused) { v.pause(); v.__hdxbg = 1; } });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    document.querySelectorAll('video').forEach((v) => { if (v.__hdxbg) { v.__hdxbg = 0; v.play().catch(() => {}); } });
  });

  function applyAll() {
    quality();
    document.querySelectorAll('video').forEach(video);
    for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage({ __hdx: S }, '*');
  }
  // ---------- cross-frame messaging ----------
  // top -> frames: {__hdx:S}          frame -> parent: {__hdxreq}
  // frame UI -> top: {__hdxset:S}     frame -> top: {__hdxplay:bool}, {__hdxfs}, {__hdxf2}
  let ui = null; // settings UI of this frame (top always; iframes only while fullscreen)
  let saveT;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => window.ipc.postMessage('s:' + K.map((k) => S[k]).join(',')), 400);
  };
  const toS = (o) => pack(K.map((k, i) => (typeof o[k] === 'number' ? o[k] : DEF[i])));
  // Called by a UI after the user changed S.
  function changed() {
    applyAll();
    if (isTop) save(); else window.top.postMessage({ __hdxset: S }, '*');
  }

  let childPlaying = false;
  const localPlaying = () => [...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended);
  function playState() {
    if (isTop) ui && ui.notch();
    else window.top.postMessage({ __hdxplay: localPlaying() }, '*');
    if (!isTop && ui) ui.notch();
  }

  const onMedia = (e) => {
    if (!(e.target instanceof HTMLVideoElement)) return;
    if (e.type === 'play' || e.type === 'loadedmetadata') { video(e.target); quality(); startMeter(); }
    playState();
  };
  ['play', 'loadedmetadata', 'pause', 'ended', 'emptied'].forEach((t) => document.addEventListener(t, onMedia, true));

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.__hdxreq && e.source) e.source.postMessage({ __hdx: S }, '*');
    if (d.__hdx && !isTop) { S = toS(d.__hdx); applyAll(); ui && ui.sync(); }
    if (!isTop) return;
    if (d.__hdxset) { S = toS(d.__hdxset); applyAll(); save(); ui && ui.sync(); }
    if ('__hdxplay' in d) { childPlaying = !!d.__hdxplay; playState(); }
    if (typeof d.__hdxql === 'number') { qLevels = d.__hdxql; ui && ui.sync(); }
    if (d.__hdxlive && typeof d.__hdxlive === 'object') {
      const L = d.__hdxlive;
      live = { w: +L.w || 0, h: +L.h || 0, mbps: +L.mbps || 0, total: +L.total || 0, on: !!L.on,
        hist: Array.isArray(L.hist) ? L.hist.slice(-40).map(Number) : [] };
      ui && ui.live();
      watched(+L.pos || 0, +L.dur || 0);
    }
    if (d.__hdxfs) window.ipc.postMessage('fs');
    if (d.__hdxf2 && ui) ui.toggle();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      if (isTop) window.ipc.postMessage('fs'); else window.top.postMessage({ __hdxfs: 1 }, '*');
    } else if (e.key === 'F2') {
      if (ui && ui.host.isConnected) ui.toggle(); else window.top.postMessage({ __hdxf2: 1 }, '*');
    }
  }, true);

  // The browser only paints the fullscreen element's subtree, so the UI moves inside it.
  function place() {
    const fe = document.fullscreenElement;
    if (fe && fe.tagName !== 'IFRAME' && fe.tagName !== 'VIDEO') {
      ui = ui || makeUI(isTop);
      fe.appendChild(ui.host);
    } else if (isTop) {
      ui && document.documentElement.appendChild(ui.host);
    } else if (ui) {
      ui.host.remove();
    }
    ui && ui.notch();
  }
  document.addEventListener('fullscreenchange', place);

  if (!isTop) window.parent.postMessage({ __hdxreq: 1 }, '*');

  // ---------- settings UI ----------
  const ROWS = [
    ['vol', 'Ses yükseltme', 100, 400, 10],
    ['br', 'Parlaklık', 50, 150, 1],
    ['ct', 'Kontrast', 50, 150, 1],
    ['sat', 'Doygunluk', 0, 200, 1],
    ['spd', 'Oynatma hızı', 50, 300, 25],
  ];
  const TOGGLES = [['hdr', 'Sahte HDR'], ['cmp', 'Ses dengeleyici'], ['bg', 'Küçültünce duraklat']];
  const UPN = ['Kapalı', 'Film', 'Aksiyon', 'Dizi', 'Animasyon', 'Eski film', 'AI (NVIDIA RTX)'];
  // RTX Video Super Resolution needs an RTX card; WebGL names the GPU the page renders on.
  const hasRTX = () => {
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const r = /RTX/i.test(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL));
      gl.getExtension('WEBGL_lose_context').loseContext();
      return r;
    } catch (e) { return false; }
  };
  // [label, hint] per quality mode
  const QN = [['Otomatik', 'Player internet hızına göre seçer.'], ['En yüksek', 'Her zaman en net kalite.'],
    ['Dengeli', '720p ve altı, daha az veri.'], ['Tasarruf', 'En düşük kalite, en az veri.']];
  const css = `/*CSS*/`;
  const ICON = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const GEAR = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>';
  const row = ([k, t, a, b, st]) =>
    `<label class="s"><span>${t}<b id="v_${k}"></b></span><input type="range" id="${k}" min="${a}" max="${b}" step="${st}"></label>`;
  const tog = ([k, t]) => `<label class="t">${t}<input type="checkbox" role="switch" id="${k}"></label>`;

  function makeUI(withReload) {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${css}</style>
      ${withReload ? `<button class="f rl" title="Yenile">${ICON('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>')}</button>` : ''}
      <button class="f g" title="Ayarlar (F2)">${ICON(GEAR)}</button>
      <div class="p" role="dialog" aria-label="Ayarlar"><header><h3>Ayarlar</h3><button class="x">Sıfırla</button></header>
      <h4>Kalite</h4><section>
        <div class="q" role="radiogroup">${QN.map(([n], i) => `<button data-q="${i}" role="radio">${n}</button>`).join('')}</div>
        <p class="qn"></p>
        <div class="lv"><div class="lh"><span class="d"></span>Canlı<span class="st"></span><span class="rs"></span></div>
          <div class="lb"><svg class="sp" viewBox="0 0 38 30" preserveAspectRatio="none"><g><polygon/><polyline/></g></svg>
          <div class="ls"><span><b class="mb"></b> Mbps</span><span class="gb"></span><span><b class="tt"></b> indirildi</span></div></div>
          <p class="e">Video oynayınca indirilen veri burada canlı görünür.</p></div>
        ${tog(TOGGLES[2])}</section>
      <h4>Upscaler</h4><section>
        <div class="u" role="radiogroup">${UPN.map((n, i) => `<button data-u="${i}" role="radio">${n}</button>`).join('')}</div>
        <p class="qn un"></p></section>
      <h4>Görüntü</h4><section>${tog(TOGGLES[0])}${ROWS.slice(1, 4).map(row).join('')}</section>
      <h4>Ses</h4><section>${row(ROWS[0])}${tog(TOGGLES[1])}</section>
      <h4>Oynatma</h4><section>${row(ROWS[4])}</section>
      <footer><kbd>F2</kbd> paneli açar, <kbd>F11</kbd> tam ekran yapar</footer></div>`;
    const panel = root.querySelector('.p');
    const gear = root.querySelector('.g');
    const ub = [...root.querySelectorAll('.u button')];
    const qb = [...root.querySelectorAll('.q button')];
    const qn = root.querySelector('.qn');
    const qbox = root.querySelector('.q');
    const un = root.querySelector('.un');
    const RTX = hasRTX();
    const lv = root.querySelector('.lv');
    const $ = (c) => root.querySelector(c);
    const sync = () => {
      ROWS.forEach(([k, , a, b]) => {
        const el = root.getElementById(k);
        el.value = S[k];
        el.style.setProperty('--p', ((S[k] - a) / (b - a)) * 100 + '%'); // filled part of the track
        root.getElementById('v_' + k).textContent = S[k] + '%';
      });
      TOGGLES.forEach(([k]) => { root.getElementById(k).checked = !!S[k]; });
      ub.forEach((b) => { b.classList.toggle('on', +b.dataset.u === S.up); b.setAttribute('aria-checked', +b.dataset.u === S.up); });
      qb.forEach((b) => { b.classList.toggle('on', +b.dataset.q === S.q); b.setAttribute('aria-checked', +b.dataset.q === S.q); });
      qbox.classList.toggle('off', qLevels === 1); qbox.style.setProperty('--i', S.q); // sliding thumb
      ub[6].classList.toggle('off', !RTX);
      un.innerHTML = S.up === 6 ? (RTX ? `Görüntüyü NVIDIA'nın yapay zekâsı büyütür. NVIDIA App'te <b>RTX Video Süper Çözünürlük</b> açık olmalı. Bu modda görüntü ayarları uygulanmaz.`
          : 'AI modu <b>NVIDIA RTX</b> ekran kartı ister.')
        : S.up ? 'Klasik upscaler, videonun çözünürlüğüne göre kendini ayarlar: düşük çözünürlükte daha az keskinleştirir.' : '';
      qn.innerHTML = QN[S.q][1] + ' ' + (qLevels > 1 ? `Bu kaynakta <b>${qLevels} kalite</b> var, seçim hemen uygulanır.`
        : qLevels === 1 ? `Bu kaynak <b>tek kalite</b> sunuyor. Kalite seçmek için player üstünden <b>Rapidrame</b>'yi seçin.`
        : 'Yalnızca birden fazla kalite sunan kaynaklarda (ör. <b>Rapidrame</b>) çalışır.');
      renderLive();
    };
    // Live meter: only touches the DOM while the panel is open.
    let ymax = 1;
    function renderLive() {
      if (!panel.classList.contains('o')) return;
      lv.classList.toggle('on', !!(live && live.on));
      $('.lb').style.display = live ? '' : 'none';
      $('.e').style.display = live ? 'none' : '';
      $('.st').textContent = live ? (live.on ? 'indiriyor' : 'beklemede') : '';
      if (!live) { $('.rs').textContent = ''; return; }
      $('.rs').innerHTML = `<b>${resName(live.w, live.h)}</b> ${live.w}×${live.h}`;
      $('.mb').textContent = live.mbps.toFixed(1);
      $('.gb').textContent = `~${(live.mbps * 0.45).toFixed(1)} GB/saat`;
      const mb = live.total / 1e6;
      $('.tt').textContent = mb >= 1000 ? (mb / 1000).toFixed(2) + ' GB' : Math.round(mb) + ' MB';
      // Scale grows at once but shrinks slowly, so the line doesn't jump.
      const h = live.hist;
      ymax = Math.max(1, ...h, ymax * 0.97);
      const x0 = 39 - (h.length - 1);
      const pts = h.map((b, i) => `${x0 + i},${(29 - (b / ymax) * 26).toFixed(2)}`).join(' ');
      $('.sp polyline').setAttribute('points', pts);
      $('.sp polygon').setAttribute('points', h.length ? `${x0},30 ${pts} 39,30` : '');
      // Newest point starts just off the right edge and slides in over the 1 s tick: continuous scroll.
      const g = $('.sp g');
      g.style.transition = 'none';
      g.style.transform = 'translateX(0)';
      g.getBoundingClientRect();
      g.style.transition = 'transform 1s linear';
      g.style.transform = 'translateX(-1px)';
    }
    const set = (k, v) => { S[k] = v; sync(); changed(); };
    ROWS.forEach(([k]) => root.getElementById(k).addEventListener('input', (e) => set(k, +e.target.value)));
    TOGGLES.forEach(([k]) => root.getElementById(k).addEventListener('change', (e) => set(k, e.target.checked ? 1 : 0)));
    ub.forEach((b) => b.addEventListener('click', () => set('up', +b.dataset.u)));
    qb.forEach((b) => b.addEventListener('click', () => set('q', +b.dataset.q)));
    root.querySelector('.x').onclick = () => { S = pack(DEF); sync(); changed(); };

    const toggle = (open = !panel.classList.contains('o')) => {
      panel.classList.toggle('o', open);
      gear.classList.toggle('act', open);
      renderLive();
    };
    gear.onclick = () => toggle();
    const rl = root.querySelector('.rl');
    if (rl) rl.onclick = () => { rl.classList.add('spin'); location.reload(); };
    // Close on any click outside the panel; a click into the player iframe only blurs this window.
    document.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(host)) toggle(false); }, true);
    window.addEventListener('blur', () => toggle(false));
    // Notch while a video plays or while fullscreen (that is always the player).
    const notch = () => host.classList.toggle('n', !!document.fullscreenElement || localPlaying() || childPlaying);
    sync();
    return { host, sync, toggle, notch, live: renderLive };
  }

  if (isTop) {
    // Open films on Rapidrame (multi-quality) instead of Close; once per group, so a manual pick sticks.
    // The page also has an inert decoy button, hence the inert/aria-hidden check.
    // The site's click handlers may attach after us: retry until the click takes.
    const preferRapid = (tries = 20) => {
      let pending = false;
      document.querySelectorAll('.alternative-links').forEach((g) => {
        if (g.__hdxr || g.offsetParent === null) return;
        const b = [...g.querySelectorAll('.alternative-link')].find((x) => /rapidrame/i.test(x.textContent) && !x.inert && x.getAttribute('aria-hidden') !== 'true');
        if (b && b.dataset.active !== '1') b.click();
        if (!b || b.dataset.active === '1') g.__hdxr = 1; else pending = true;
      });
      if (pending && tries) setTimeout(() => preferRapid(tries - 1), 300);
    };
    // Language tabs reveal another group: check again after a tab click.
    document.addEventListener('click', (e) => { if (e.isTrusted && !e.target.closest('.alternative-link')) setTimeout(preferRapid, 300); });
    const mount = () => { ui = makeUI(true); place(); preferRapid(); histVisit(); histNext(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
    else mount();

    // ---------- update notice: a newer GitHub release than this build ----------
    // hdxu (this launch): unset = not checked yet, '' = up to date, '-' = dismissed, else the new tag.
    const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number);
      for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
      return false; };
    const showUpdate = () => {
      const tag = launchGet('hdxu');
      if (!tag || tag === '-') return;
      const h = document.createElement('div');
      const r = h.attachShadow({ mode: 'closed' });
      r.innerHTML = `<style>
        div{position:fixed;top:18px;right:18px;z-index:2147483647;width:300px;box-sizing:border-box;padding:14px 16px;border-radius:8px;
          border:1px solid #ffffff1f;background:#202020f0;box-shadow:0 16px 48px #00000073;color:#f3f3f3;
          font:13px/1.4 'Segoe UI Variable Text','Segoe UI',sans-serif;animation:in .3s cubic-bezier(.1,.9,.2,1)}
        b{display:block;font-size:14px;font-weight:600;margin:0 24px 2px 0}
        p{margin:0 0 12px;color:#a8a8a8}
        button{font:inherit;border:0;cursor:pointer;border-radius:4px}
        .d{padding:5px 14px;background:#ff7a00;color:#1a1a1a;font-weight:600}
        .d:hover{background:#ff9233}
        .x{position:absolute;top:8px;right:8px;width:28px;height:28px;background:none;color:#a8a8a8;font-size:14px}
        .x:hover{background:#ffffff0f;color:#f3f3f3}
        @keyframes in{from{opacity:0;transform:translateY(-8px)}}
        @media (prefers-reduced-motion:reduce){div{animation:none}}
      </style><div role="status"><button class="x" aria-label="Kapat">✕</button><b></b>
        <p>Şu an v/*V*/ kullanıyorsun. Güncelle: yeni sürüm eskisinin yerine yazılır ve uygulama yeniden açılır; ayarların ve listen kalır.</p>
        <button class="d">Güncelle</button></div>`;
      r.querySelector('b').textContent = 'Yeni sürüm çıktı: v' + tag; // tag comes from the network: text, not HTML
      const close = () => { launchSet('hdxu', '-'); h.remove(); };
      r.querySelector('.x').onclick = close;
      r.querySelector('.d').onclick = (ev) => {
        launchSet('hdxu', '-');
        histSave(true); // the app closes without a pagehide once the new version starts
        window.ipc.postMessage('update');
        ev.target.disabled = true;
        ev.target.textContent = 'İndiriliyor…';
        r.querySelector('p').textContent = 'Bitince uygulama kendiliğinden yeniden açılır. Olmazsa indirme sayfası tarayıcıda açılır.';
        setTimeout(() => h.remove(), 60000);
      };
      document.documentElement.appendChild(h);
    };
    if (launchGet('hdxu') !== null) window.addEventListener('load', showUpdate);
    else fetch('https://api.github.com/repos/Coyloe/hdfilm/releases/latest')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((j) => {
        const tag = String(j.tag_name || '').replace(/^v/, '');
        launchSet('hdxu', /^\d+(\.\d+){0,2}$/.test(tag) && newer(tag, '/*V*/') ? tag : '');
        // After the splash, so the notice is seen.
        if (document.readyState === 'complete') setTimeout(showUpdate, 2000);
        else window.addEventListener('load', () => setTimeout(showUpdate, 2000));
      }, () => {}); // offline / rate-limited: try again next launch
  }
})();
