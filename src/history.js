  // ---------- recently watched (spliced into inject.js at the HIST marker; top frame only) ----------
  // Kept by the app in %APPDATA%\hdfilm\history.json (survives the site's domain changes) and mirrored in
  // localStorage for the pages of this run. Paths only, resolved against the current origin.
  // Newest first; one entry per film / per series (its last episode).
  const histClean = (a) => (Array.isArray(a) ? a : [])
    .filter((x) => x && typeof x.p === 'string' && /^\/[\w\-/]+\/$/.test(x.p))
    .map((x) => ({ k: (x.p.match(/^\/dizi\/[\w-]+\//) || [x.p])[0], p: x.p, t: String(x.t || '').slice(0, 120), e: String(x.e || '').slice(0, 40),
      i: /^\/images\/[\w\-/@.]+$/.test(x.i) ? x.i : '', at: +x.at || 0, pos: +x.pos || 0, dur: +x.dur || 0 }))
    .slice(0, 20);
  const histParse = (s) => { try { return histClean(JSON.parse(s || '[]')); } catch (e) { return []; } };
  // Newest entry per film/series wins: the app's file (as of launch) and what pages wrote since.
  const histMerge = (...lists) => {
    const m = new Map();
    for (const x of lists.flat()) if (!m.has(x.k) || x.at > m.get(x.k).at) m.set(x.k, x);
    return [...m.values()].sort((a, b) => b.at - a.at).slice(0, 20);
  };
  let H = histMerge(histParse('/*H*/'), histParse(localStorage.getItem('hdxh2')));
  let histSaved = 0;
  const histSave = (now) => {
    const j = JSON.stringify(H);
    localStorage.setItem('hdxh2', j);
    if (now || Date.now() - histSaved > 10000) { histSaved = Date.now(); window.ipc.postMessage('h:' + j); }
  };
  window.addEventListener('pagehide', () => { if (histSaved) histSave(true); });

  // Page heading -> name: drops the year, "N. Sezon N. Bölüm" and the site's "izle" (at the end, or between
  // the Turkish and original names: "Odyssey izle The Odyssey" -> "Odyssey - The Odyssey").
  const histTitle = (s) => s.replace(/\s+/g, ' ').replace(/\s*\(\d{4}\)\s*$/, '').replace(/\s+\d+\. Sezon \d+\. Bölüm.*$/i, '')
    .replace(/\s+izle\s*$/i, '').replace(/\s+izle\s+/i, ' - ').trim();
  let histRender = null, histDrawn = 0;
  // Called with the playing video's position (top: from the player frame's live meter).
  function watched(pos, dur) {
    if (!(dur > 120 && isFinite(dur) && pos >= 10)) return; // a real film/episode, actually started
    const h1 = document.querySelector('h1');
    if (!h1 || !/^\/[\w\-/]+\/$/.test(location.pathname)) return;
    // Episode URLs vary (bolum-3/, bolum-3-hd1/, bolum-2604/): the series is the /dizi/<name>/ part,
    // the episode is read from the heading ("1. Sezon 3. Bölüm"), the URL only as a fallback.
    const ser = location.pathname.match(/^(\/dizi\/[\w-]+\/)sezon-(\d+)\/bolum-(\d+)/);
    const se = h1.textContent.match(/(\d+)\.\s*Sezon\s*(\d+)\.\s*Bölüm/i) || (ser && [0, ser[2], ser[3]]);
    const k = ser ? ser[1] : location.pathname;
    let e = H.find((x) => x.k === k);
    const fresh = !e || e.p !== location.pathname;
    if (fresh) {
      const cover = document.querySelector('img[src*="/images/list/cover/"]');
      e = { k, p: location.pathname, t: histTitle(h1.textContent), e: se ? `${se[1]}. Sezon ${se[2]}. Bölüm` : '',
        i: cover ? new URL(cover.src).pathname.replace('/list/cover/', '/list/poster/') : '' };
    }
    Object.assign(e, { at: Date.now(), pos, dur });
    H = [e, ...H.filter((x) => x.k !== k)].slice(0, 20);
    histSave();
    // Live in the sidebar: at once when it joins the list, then the progress every few seconds.
    if (histRender && (fresh || Date.now() - histDrawn > 5000)) histRender();
  }

  const HIST_ICON = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  // Sidebar on every page, in the left margin; the page shifts right when the margin is too narrow.
  function histBar() {
    const host = document.createElement('div');
    const r = host.attachShadow({ mode: 'closed' });
    r.innerHTML = `<style>
      aside{position:fixed;left:0;top:0;bottom:0;z-index:2147483646;width:272px;box-sizing:border-box;padding:62px 12px 20px;overflow:auto;
        background:#181818;border-right:1px solid #ffffff12;color:#f3f3f3;font:13px/1.35 'Segoe UI Variable Text','Segoe UI',sans-serif;
        scrollbar-width:thin;scrollbar-color:#ffffff30 transparent;transform:translateX(-100%);visibility:hidden;
        transition:transform .28s cubic-bezier(.2,.8,.2,1),visibility 0s linear .28s}
      aside.o{transform:none;visibility:visible;transition:transform .28s cubic-bezier(.2,.8,.2,1)}
      h2{margin:0 0 14px 4px;font:600 15px/20px 'Segoe UI Variable Display','Segoe UI',sans-serif;display:flex;align-items:center;gap:8px}
      h2::before{content:'';width:3px;height:16px;border-radius:2px;background:#ff7a00}
      button{font:inherit;color:inherit;border:0;padding:0;cursor:pointer;display:grid;place-items:center}
      .x{margin-left:auto;width:28px;height:28px;border-radius:4px;background:none;color:#a8a8a8}
      .x:hover{background:#ffffff0f;color:#f3f3f3}
      button:focus-visible{outline:2px solid #ff7a00;outline-offset:2px}
      /* closed: an edge notch like the settings one; hover widens it and shows the icon */
      .n{position:fixed;left:0;top:50%;z-index:2147483646;width:7px;height:56px;margin-top:-28px;border-radius:0 10px 10px 0;
        background:#ff7a00;color:#1b1b1b;opacity:.7;transition:width .2s cubic-bezier(.2,.8,.2,1),opacity .2s}
      .n::before{content:'';position:absolute;top:-14px;bottom:-14px;left:0;right:-22px}
      .n:hover,.n:focus-visible{width:34px;opacity:1}
      .n svg{opacity:0;transform:scale(.4);transition:opacity .2s,transform .2s}
      .n:hover svg,.n:focus-visible svg{opacity:1;transform:none}
      .n[hidden]{display:none}
      a{display:grid;grid-template-columns:60px 1fr;gap:12px;align-items:center;padding:8px;border-radius:8px;color:inherit;text-decoration:none;
        transition:background .15s}
      a:hover,a:focus-visible{background:#ffffff0f;outline:none}
      a:focus-visible{box-shadow:inset 0 0 0 2px #ff7a00}
      a.cur{background:#ff7a0014;box-shadow:inset 3px 0 0 #ff7a00}
      .i{width:60px;height:90px;border-radius:6px;background:#2a2a2a center/cover;box-shadow:0 2px 8px #0006;transition:transform .2s}
      a:hover .i{transform:scale(1.04)}
      b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600}
      .e{margin-top:3px;color:#ff7a00;font-size:12px;font-weight:600}
      .bar{height:3px;margin-top:8px;border-radius:2px;background:#ffffff1f;overflow:hidden}
      .bar i{display:block;height:100%;background:#ff7a00;transition:width .4s}
      .l{margin-top:4px;color:#8a8a8a;font-size:11.5px}
      a.cur .l{color:#ff9a40}
      p{margin:0 4px;color:#8a8a8a}
      @media (prefers-reduced-motion:reduce){aside,aside.o,.i,.n,.n svg,.bar i{transition:none}}
    </style><aside id="h" aria-label="Son izlenenler"><h2>Son izlenenler<button class="x" aria-label="Listeyi kapat">${HIST_ICON('M15 18l-6-6 6-6')}</button></h2>
      <div class="list"></div></aside>
    <button class="n" aria-label="Son izlenenleri aç" aria-controls="h">${HIST_ICON('M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2')}</button>`;
    const aside = r.querySelector('aside'), list = r.querySelector('.list');
    histRender = () => {
      histDrawn = Date.now();
      list.textContent = '';
      if (!H.length) list.innerHTML = '<p>Henüz bir şey izlemedin. İzlediğin film ve diziler, kaldığın yerle birlikte burada görünür.</p>';
      for (const x of H.slice(0, 12)) {
        const a = document.createElement('a');
        a.href = location.origin + x.p;
        const cur = x.p === location.pathname, left = x.dur - x.pos, done = x.pos / x.dur > 0.95;
        a.className = cur ? 'cur' : '';
        if (cur) a.setAttribute('aria-current', 'page');
        a.innerHTML = '<div class="i"></div><div><b></b><div class="e"></div><div class="bar"><i></i></div><div class="l"></div></div>';
        if (x.i) a.querySelector('.i').style.backgroundImage = `url("${location.origin + x.i}")`;
        a.querySelector('b').textContent = histTitle(x.t);
        a.querySelector('.e').textContent = x.e || 'Film';
        a.querySelector('.bar i').style.width = Math.min(100, (x.pos / x.dur) * 100) + '%';
        const rest = done ? 'İzlendi' : left >= 3600
          ? `${Math.floor(left / 3600)} sa ${Math.round((left % 3600) / 60)} dk kaldı` : `${Math.max(1, Math.round(left / 60))} dk kaldı`;
        a.querySelector('.l').textContent = cur ? 'Şimdi izleniyor · ' + rest : rest;
        list.append(a);
      }
    };
    histRender();
    // Content is centered at 1152px: keep 272px + a 16px gap free on the left (2*288 + 1152 = 1728),
    // shifting the page only as much as needed. Too narrow for both: starts closed, opening overlays.
    const room = document.createElement('style');
    room.textContent = 'html{transition:padding-left .28s cubic-bezier(.2,.8,.2,1)}html.hdxo{padding-left:max(0px,calc(1730px - 100vw))}';
    const wide = matchMedia('(min-width:1181px)');
    const notch = r.querySelector('.n');
    const set = (open) => {
      aside.classList.toggle('o', open);
      notch.hidden = open;
      notch.setAttribute('aria-expanded', open);
      document.documentElement.classList.toggle('hdxo', open && wide.matches);
    };
    const pref = () => wide.matches && localStorage.getItem('hdxhopen') !== '0'; // open by default
    r.querySelector('.x').onclick = () => { localStorage.setItem('hdxhopen', '0'); set(false); notch.focus(); };
    notch.onclick = () => { localStorage.setItem('hdxhopen', '1'); set(true); };
    wide.addEventListener('change', () => set(pref()));
    set(pref());
    document.head.append(room);
    document.documentElement.append(host);
  }
