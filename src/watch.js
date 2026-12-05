  // ---------- end of an episode, picture-in-picture (spliced into inject.js at the WATCH marker; every frame) ----------
  // The countdown lives in the frame that plays the video, inside the player, so it also shows in fullscreen.
  // Only the top page knows the next episode (history.js epNext): it tells the player frame the label, and the
  // frame only ever answers "go", never an address.
  let nextLabel = '', nextOff = false, nextBox = null;
  const nextName = () => (isTop ? (epNext ? `${epNext.s}. Sezon ${epNext.n}. Bölüm` : '') : nextLabel);
  // The page it opens starts playing by itself: its poster is clicked for you (autoplay is allowed in main.rs).
  const nextOpen = () => { launchSet('hdxauto', epNext.p); location.href = location.origin + epNext.p; };
  if (isTop) window.addEventListener('load', () => {
    if (launchGet('hdxauto') !== location.pathname) return;
    launchSet('hdxauto', '');
    // Switching to Rapidrame on load (inject.js preferRapid) resets the player: click until a video is there.
    let tries = 30;
    const t = setInterval(() => {
      const poster = document.querySelector('.play-that-video'), frame = document.querySelector('iframe.rapidrame');
      let video = null;
      try { video = frame && frame.contentWindow.document.querySelector('video'); } catch (e) { /* not loaded yet */ }
      if (video || !tries--) return clearInterval(t);
      if (poster && !poster.hidden && !(frame && frame.getAttribute('src'))) poster.click();
    }, 500);
  });
  const nextGo = () => {
    nextOff = true;
    if (nextBox) { nextBox.remove(); nextBox = null; }
    if (!isTop) window.top.postMessage({ __hdxgo: 1 }, '*');
    else if (epNext) nextOpen();
  };
  function nextCard(v, name) {
    const host = document.createElement('div');
    const r = host.attachShadow({ mode: 'closed' });
    r.innerHTML = `<style>
      div{position:absolute;right:24px;bottom:84px;z-index:2147483647;width:260px;box-sizing:border-box;padding:14px 16px;border-radius:10px;
        border:1px solid #ffffff1f;background:#202020eb;-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);box-shadow:0 12px 40px #0009;
        color:#f3f3f3;font:13px/1.35 'Segoe UI Variable Text','Segoe UI',sans-serif;animation:in .3s cubic-bezier(.1,.9,.2,1)}
      small{color:#a8a8a8}
      b{display:block;margin:2px 0 12px;font-size:15px;font-weight:600}
      nav{display:flex;gap:8px}
      button{flex:1;padding:7px 0;border:0;border-radius:6px;font:600 12.5px 'Segoe UI Variable Text','Segoe UI',sans-serif;cursor:pointer;
        background:#ffffff17;color:#f3f3f3}
      button:hover{background:#ffffff26}
      .go{background:#ff7a00;color:#1a1a1a}
      .go:hover{background:#ff9233}
      button:focus-visible{outline:2px solid #fff;outline-offset:2px}
      @keyframes in{from{opacity:0;transform:translateY(10px)}}
      @media (prefers-reduced-motion:reduce){div{animation:none}}
    </style><div role="status"><small>Sonraki bölüm</small><b></b><nav><button class="no">İptal</button><button class="go">Şimdi izle</button></nav></div>`;
    r.querySelector('b').textContent = name;
    const go = r.querySelector('.go');
    go.onclick = nextGo;
    r.querySelector('.no').onclick = () => { nextOff = true; host.remove(); nextBox = null; };
    // The player toggles play/pause on clicks inside it.
    ['click', 'dblclick', 'pointerdown', 'pointerup', 'mousedown', 'mouseup'].forEach((t) => host.addEventListener(t, (e) => e.stopPropagation()));
    (v.closest('.jwplayer') || v.parentElement).appendChild(host);
    host.count = (s) => { go.textContent = `Şimdi izle · ${s}`; };
    return host;
  }
  // On the video's own clock: pausing pauses the count, rewinding hides the card.
  const nextTick = (e) => {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || nextOff) return;
    const left = v.duration - v.currentTime, name = nextName();
    if (!name || !(v.duration > 120) || !(left <= 10)) { if (nextBox) { nextBox.remove(); nextBox = null; } return; }
    if (v.ended || left < 0.5) return nextGo();
    if (!nextBox) nextBox = nextCard(v, name);
    nextBox.count(Math.ceil(left));
  };
  document.addEventListener('timeupdate', nextTick, true);
  document.addEventListener('ended', nextTick, true);
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (!isTop && e.source === window.top && typeof d.__hdxnext === 'string') nextLabel = d.__hdxnext.slice(0, 40);
    if (!isTop) return;
    if (d.__hdxlive && e.source && nextName()) e.source.postMessage({ __hdxnext: nextName() }, '*'); // the frame playing
    if (d.__hdxgo && epNext) nextOpen();
  });

  // ---------- mini player: the app window itself becomes the picture-in-picture ----------
  // The browser's own PiP is a separate window (its own taskbar button, title, icon and a site name that stays).
  // JW Player's PiP button asks the top page instead; main.rs shrinks the window to a small one on top.
  if (!isTop) ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'keydown'].forEach((t) => document.addEventListener(t, (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.jw-icon-pip')) return;
    if (t === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (t !== 'click' && t !== 'keydown') return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    window.top.postMessage({ __hdxmini: 1 }, '*');
  }, true));
  // Player frame in the mini player: the site's "Yardım" / "İndir" buttons over the video go (the top page's
  // switch reaches it as a storage event), and the button is named for what it does here.
  const miniOn = () => launchGet('hdxmini') === '1';
  if (!isTop) {
    const miniCls = () => document.documentElement.classList.toggle('hdxmini', miniOn());
    document.addEventListener('DOMContentLoaded', () => {
      document.head.append(Object.assign(document.createElement('style'),
        { textContent: 'html.hdxmini .jw-wrapper>a.btn-help,html.hdxmini .jw-wrapper>a.btn-download{display:none!important}' }));
      miniCls();
    });
    window.addEventListener('storage', (e) => { if (e.key === 'hdxmini') miniCls(); });
    const miniName = (b) => {
      const t = miniOn() ? 'Uygulamaya dön' : 'Videoyu küçült';
      b.setAttribute('aria-label', t);
      const tip = b.querySelector('.jw-text');
      if (tip) tip.textContent = t;
    };
    document.addEventListener('pointerover', (e) => {
      const b = e.target instanceof Element && e.target.closest('.jw-icon-pip');
      if (b) { miniName(b); setTimeout(() => miniName(b), 0); } // JW fills its tooltip on hover too
    }, true);
  }
  let mini = false, miniBar = null;
  const MINI_CSS = `html.hdxmini,html.hdxmini body{overflow:hidden!important;padding:0!important}
    html.hdxmini>:not(head):not(body){display:none!important}
    html.hdxmini body *:not(:has(iframe.rapidrame)):not(iframe.rapidrame):not([data-hdxmini]){visibility:hidden!important}
    html.hdxmini iframe.rapidrame{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;
      max-width:none!important;max-height:none!important;margin:0!important;border:0!important;z-index:2147483646!important;background:#000}`;
  function miniStrip() {
    const host = document.createElement('div');
    host.dataset.hdxmini = '';
    const r = host.attachShadow({ mode: 'closed' });
    r.innerHTML = `<style>
      div{position:fixed;inset:0 0 auto;z-index:2147483647;height:40px;display:flex;align-items:center;justify-content:flex-end;padding:0 8px;
        box-sizing:border-box;background:linear-gradient(#000000b3,#0000);opacity:0;transition:opacity .2s;cursor:grab}
      div:hover{opacity:1}
      button{display:flex;align-items:center;gap:6px;padding:5px 10px;border:0;border-radius:6px;background:#ffffff2e;color:#fff;cursor:pointer;
        font:600 12px 'Segoe UI Variable Text','Segoe UI',sans-serif;-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
      button:hover{background:#ffffff47}
      button:focus-visible{outline:2px solid #fff;outline-offset:2px}
      @media (prefers-reduced-motion:reduce){div{transition:none}}
    </style><div title="Sürükleyerek taşı, çift tıklayınca uygulamaya döner"><button><svg width="14" height="14" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>Uygulamaya dön</button></div>`;
    const bar = r.querySelector('div');
    bar.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('button')) window.ipc.postMessage('drag'); });
    bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) setMini(false); });
    r.querySelector('button').onclick = () => setMini(false);
    return host;
  }
  // tell: false when the window already is mini (a page opened inside it, e.g. the next episode).
  function setMini(on, tell = true) {
    if (on === mini) return;
    mini = on;
    launchSet('hdxmini', on ? '1' : '');
    if (!document.getElementById('hdxmini')) {
      const st = document.createElement('style');
      st.id = 'hdxmini';
      st.textContent = MINI_CSS;
      document.head.append(st);
    }
    document.documentElement.classList.toggle('hdxmini', on);
    if (on) document.body.append(miniBar = miniStrip());
    else if (miniBar) { miniBar.remove(); miniBar = null; }
    if (tell) window.ipc.postMessage(on ? 'mini:1' : 'mini:0');
  }
  if (isTop) {
    window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.__hdxmini) setMini(!mini); });
    document.addEventListener('DOMContentLoaded', () => { if (launchGet('hdxmini') === '1') setMini(true, false); });
  }
