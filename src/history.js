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
  // Removed by the user: key -> when. Older copies (the launch-time file, other pages) stay out;
  // watching it again brings it back.
  let HDEL = {};
  try { HDEL = JSON.parse(localStorage.getItem('hdxdel') || '{}') || {}; } catch (e) { /* none */ }
  // Newest entry per film/series wins: the app's file (as of launch) and what pages wrote since.
  const histMerge = (...lists) => {
    const m = new Map();
    for (const x of lists.flat()) if (x.at > (+HDEL[x.k] || 0) && (!m.has(x.k) || x.at > m.get(x.k).at)) m.set(x.k, x);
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
  const histGone = new Set(); // removed on this page: its still-playing video must not add it straight back
  const histDelete = (k) => {
    const now = Date.now();
    for (const d in HDEL) if (!(now - HDEL[d] < 30 * 864e5)) delete HDEL[d];
    HDEL[k] = now;
    histGone.add(k);
    localStorage.setItem('hdxdel', JSON.stringify(HDEL));
    H = H.filter((x) => x.k !== k);
    histSave(true);
    if (histRender) histRender();
  };

  // Page heading -> name: drops the year, "N. Sezon N. Bölüm" and the site's "izle" (at the end, or between
  // the Turkish and original names: "Odyssey izle The Odyssey" -> "Odyssey - The Odyssey").
  const histTitle = (s) => s.replace(/\s+/g, ' ').replace(/\s*\(\d{4}\)\s*$/, '').replace(/\s+\d+\. Sezon \d+\. Bölüm.*$/i, '')
    .replace(/\s+izle\s*$/i, '').replace(/\s+izle\s+/i, ' - ').trim();
  // A film's / series' page -> its poster: the first cover or poster image on it is its own.
  const histPosterOf = (html) => {
    const m = String(html).match(/\/images\/list\/(?:cover|poster)\/[\w\-@.]+?\.(?:webp|jpe?g|png|avif)/);
    return m ? m[0].replace('/list/cover/', '/list/poster/') : '';
  };
  // Sidebar posters as small data: URLs too, so a new page shows them in its first frame (Cache Storage is async).
  let histPics = {};
  try { histPics = JSON.parse(localStorage.getItem('hdxpic') || '{}') || {}; } catch (e) { /* made again */ }
  function histThumb(i, src) {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'), k = Math.max(120 / img.width, 180 / img.height);
      c.width = 120; c.height = 180; // the 60x90 card at 2x
      c.getContext('2d').drawImage(img, (120 - img.width * k) / 2, (180 - img.height * k) / 2, img.width * k, img.height * k);
      const keep = {}; // only posters still in the list
      for (const x of H) if (histPics[x.i]) keep[x.i] = histPics[x.i];
      keep[i] = c.toDataURL('image/webp', 0.8);
      histPics = keep;
      try { localStorage.setItem('hdxpic', JSON.stringify(keep)); } catch (e) { /* full: Cache Storage still has it */ }
    };
    img.src = src;
  }
  // Saved without a poster (a version lost the address): read it from its page, once per page.
  const histHealing = new Set();
  function histHeal(x) {
    if (histHealing.has(x.k)) return;
    histHealing.add(x.k);
    fetch(location.origin + x.k).then((r) => r.text()).then((t) => {
      const i = histPosterOf(t), e = H.find((y) => y.k === x.k);
      if (!i || !e || e.i) return;
      e.i = i;
      histSave(true);
      if (histRender) histRender();
    }).catch(() => { /* next page tries again */ });
  }
  const histLeft = (x) => {
    if (!x.dur) return 'Başlanmadı';
    const left = x.dur - x.pos;
    return x.pos / x.dur > 0.95 ? 'İzlendi' : left >= 3600
      ? `${Math.floor(left / 3600)} sa ${Math.round((left % 3600) / 60)} dk kaldı` : `${Math.max(1, Math.round(left / 60))} dk kaldı`;
  };
  let histRender = null, histTick = null, histDrawn = 0;
  // Opening another episode of a series you watch makes it where you are, even before it plays
  // (prev/next and the episode list then count from it).
  function histVisit() {
    const ser = location.pathname.match(/^(\/dizi\/[\w-]+\/)sezon-\d+\/bolum-[\w-]+\/$/);
    const h1 = document.querySelector('h1');
    const e = ser && h1 && H.find((x) => x.k === ser[1]);
    const se = h1 && h1.textContent.match(/(\d+)\.\s*Sezon\s*(\d+)\.\s*Bölüm/i);
    if (!e || !se || e.p === location.pathname) return; // !se: e.g. Cloudflare's check page at this URL
    Object.assign(e, { p: location.pathname, e: `${se[1]}. Sezon ${se[2]}. Bölüm`, at: Date.now(), pos: 0, dur: 0 });
    H = [e, ...H.filter((x) => x !== e)];
    histSave(true);
    if (histRender) histRender();
  }
  // Called about once a second with the playing video's position (top: from the player frame's live meter).
  // Joins the list after 10 s actually played on this page: a seek or a resume point doesn't count.
  let histPlayed = 0, histLast = -1;
  function watched(pos, dur) {
    if (!(dur > 120 && isFinite(dur))) return; // a real film/episode, not a trailer
    const step = pos - histLast;
    histLast = pos;
    if (step > 0 && step < 3) histPlayed += step; // a seek jumps further, a pause adds nothing
    if (histPlayed < 10) return;
    const h1 = document.querySelector('h1');
    if (!h1 || !/^\/[\w\-/]+\/$/.test(location.pathname)) return;
    // Episode URLs vary (bolum-3/, bolum-3-hd1/, bolum-2604/): the series is the /dizi/<name>/ part,
    // the episode is read from the heading ("1. Sezon 3. Bölüm"), the URL only as a fallback.
    const ser = location.pathname.match(/^(\/dizi\/[\w-]+\/)sezon-(\d+)\/bolum-(\d+)/);
    const se = h1.textContent.match(/(\d+)\.\s*Sezon\s*(\d+)\.\s*Bölüm/i) || (ser && [0, ser[2], ser[3]]);
    const k = ser ? ser[1] : location.pathname;
    if (histGone.has(k)) return;
    let e = H.find((x) => x.k === k);
    const fresh = !e || e.p !== location.pathname, moved = !H.length || H[0].k !== k;
    if (fresh) e = { k, p: location.pathname, t: histTitle(h1.textContent), e: se ? `${se[1]}. Sezon ${se[2]}. Bölüm` : '', i: '' };
    if (!e.i) { // posters.js swaps the page's image for a local copy and keeps the address in data-hdx-src
      const cover = document.querySelector('img[data-hdx-src*="/images/list/cover/"], img[src*="/images/list/cover/"]');
      const src = cover && (cover.getAttribute('data-hdx-src') || cover.src);
      e.i = src ? new URL(src).pathname.replace('/list/cover/', '/list/poster/') : '';
    }
    Object.assign(e, { at: Date.now(), pos, dur });
    H = [e, ...H.filter((x) => x.k !== k)].slice(0, 20);
    histSave();
    // Live in the sidebar: rebuilt when it joins or moves to the top, otherwise only its progress (so open
    // episode lists and their scroll stay put).
    if (!histRender) return;
    if (fresh || moved) histRender();
    else if (Date.now() - histDrawn > 5000) histTick(e);
  }

  // Episodes of a series, read from its page (cached 6 h: new episodes come out weekly).
  const EP_PATH = /^\/dizi\/[\w-]+\/sezon-\d+\/bolum-[\w-]+\/$/;
  // Where an episode sits in the list: by address, else by its "N. Sezon N. Bölüm" (addresses vary: bolum-6-hd1/).
  const epIndex = (l, p, label) => {
    const i = l.findIndex((e) => e.p === p), se = !(i >= 0) && String(label).match(/(\d+)\.\s*Sezon\s*(\d+)\.\s*Bölüm/i);
    return se ? l.findIndex((e) => e.s === +se[1] && e.n === +se[2]) : i;
  };
  const EP_MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];
  // The list's release date ("03 Şubat 2011") -> local midnight ms, 0 if it isn't one.
  const epDate = (d) => {
    const m = String(d).match(/^(\d{1,2}) (\S+) (\d{4})$/), mon = m ? EP_MONTHS.indexOf(m[2].toLocaleLowerCase('tr-TR')) : -1;
    return mon < 0 ? 0 : new Date(+m[3], mon, +m[1]).getTime();
  };
  // Newest episode after position i released after the day you last watched (at), else null.
  const epNewSince = (l, i, at) => {
    const day = new Date(at), after = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    return l.slice(i + 1).filter((x) => epDate(x.d) >= after).pop() || null;
  };
  // Next episode after the one on this page, for the end-of-episode countdown (watch.js).
  let epNext = null;
  function histNext() {
    const ser = location.pathname.match(/^(\/dizi\/[\w-]+\/)sezon-\d+\/bolum-[\w-]+\/$/), h1 = document.querySelector('h1');
    if (ser && h1) histEpisodes(ser[1]).then((all) => {
      const l = all.filter((e) => EP_PATH.test(e.p)), i = epIndex(l, location.pathname, h1.textContent);
      epNext = (i >= 0 && l[i + 1]) || null;
    });
  }
  const epMem = {};
  function histEpisodes(k) {
    if (epMem[k]) return epMem[k];
    let c = {};
    try { c = JSON.parse(localStorage.getItem('hdxep') || '{}') || {}; } catch (e) { /* rebuilt below */ }
    if (c[k] && Date.now() - c[k].t < 6 * 3600e3 && Array.isArray(c[k].l)) return (epMem[k] = Promise.resolve(c[k].l));
    return (epMem[k] = fetch(location.origin + k).then((r) => (r.ok ? r.text() : Promise.reject())).then((html) => {
      const d = new DOMParser().parseFromString(html, 'text/html');
      const seen = new Set(), l = [];
      for (const a of d.querySelectorAll(`a[href*="${k}sezon-"]`)) {
        const p = new URL(a.getAttribute('href'), location.origin).pathname;
        if (seen.has(p) || !EP_PATH.test(p)) continue;
        seen.add(p);
        const t = a.textContent.replace(/\s+/g, ' ');
        const m = t.match(/(\d+)\.\s*Sezon\s*(\d+)\.\s*Bölüm/i) || p.match(/sezon-(\d+)\/bolum-(\d+)/);
        if (m) l.push({ p, s: +m[1], n: +m[2], d: (t.match(/\d{1,2} [^\s\d]+ \d{4}/) || [''])[0] });
      }
      l.sort((a, b) => a.s - b.s || a.n - b.n);
      const keep = { [k]: { t: Date.now(), l } }; // only series still in the history
      for (const x of H) if (c[x.k] && x.k !== k) keep[x.k] = c[x.k];
      try { localStorage.setItem('hdxep', JSON.stringify(keep)); } catch (e) { /* full: next time */ }
      return l;
    }).catch(() => { delete epMem[k]; return []; }));
  }

  const HIST_ICON = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const histOpen = new Set(); // series whose episode list is open on this page
  // Prev/next buttons and a fold-out episode list under a series card.
  function histSeries(it, x) {
    const ctl = document.createElement('div');
    ctl.className = 'ctl';
    ctl.innerHTML = `<button class="pv" disabled aria-label="Önceki bölüm">${HIST_ICON('M15 18l-6-6 6-6')}</button>`
      + `<button class="tg" aria-expanded="false">Bölümler${HIST_ICON('M6 9l6 6 6-6')}</button>`
      + `<button class="nx" disabled aria-label="Sonraki bölüm">${HIST_ICON('M9 18l6-6-6-6')}</button>`;
    const eps = document.createElement('div');
    eps.className = 'eps';
    eps.innerHTML = '<div><div class="sc" role="list"><p>Bölümler yükleniyor…</p></div></div>';
    it.append(ctl, eps);
    const [pv, tg, nx] = ctl.children, sc = eps.querySelector('.sc');
    // Center the episode you are on; on open, glide there from the top.
    const toCur = (smooth) => {
      const c = sc.querySelector('.cur');
      if (!c) return;
      const top = c.offsetTop - sc.clientHeight / 2 + c.offsetHeight / 2;
      if (!smooth) { sc.style.scrollBehavior = 'auto'; sc.scrollTop = top; sc.style.scrollBehavior = ''; return; }
      sc.scrollTop = 0;
      setTimeout(() => sc.scrollTo({ top, behavior: 'smooth' }), 140);
    };
    const open = (on, anim) => {
      if (!anim) eps.classList.add('now');
      eps.classList.toggle('o', on);
      tg.setAttribute('aria-expanded', on);
      if (on) { histOpen.add(x.k); toCur(anim); } else histOpen.delete(x.k);
      if (!anim) requestAnimationFrame(() => eps.classList.remove('now'));
    };
    tg.onclick = () => open(!eps.classList.contains('o'), true);
    histEpisodes(x.k).then((all) => {
      const l = all.filter((e) => EP_PATH.test(e.p));
      const i = epIndex(l, x.p, x.e), fresh = i >= 0 && epNewSince(l, i, x.at);
      if (fresh) {
        const nw = document.createElement('span');
        nw.className = 'nw';
        nw.textContent = 'Yeni bölüm';
        nw.title = `${fresh.s}. Sezon ${fresh.n}. Bölüm çıktı (${fresh.d})`;
        it.querySelector('.e').append(nw);
      }
      const go = (b, e, label) => {
        if (!e) return;
        b.disabled = false;
        b.title = `${label}: ${e.s}. Sezon ${e.n}. Bölüm`;
        b.onclick = () => { location.href = location.origin + e.p; };
      };
      if (i >= 0) { go(pv, l[i - 1], 'Önceki'); go(nx, l[i + 1], 'Sonraki'); }
      sc.textContent = '';
      if (!l.length) sc.innerHTML = '<p>Bölüm listesi alınamadı.</p>';
      let season = 0;
      l.forEach((e, j) => {
        if (e.s !== season) { season = e.s; sc.insertAdjacentHTML('beforeend', `<h3>${e.s}. Sezon</h3>`); }
        const r = document.createElement('a');
        r.href = location.origin + e.p;
        r.className = j === i ? 'ep cur' : 'ep';
        r.setAttribute('role', 'listitem');
        r.innerHTML = '<span></span><small></small>';
        r.firstChild.textContent = `${e.n}. Bölüm`;
        r.lastChild.textContent = j === i ? 'Kaldığın yer' : e.d;
        sc.append(r);
      });
      if (histOpen.has(x.k)) open(true, false);
    });
  }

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
      button:focus-visible,a:focus-visible{outline:2px solid #ff7a00;outline-offset:-2px}
      /* closed: an edge notch like the settings one; hover widens it and shows the icon */
      .n{position:fixed;left:0;top:50%;z-index:2147483646;width:7px;height:56px;margin-top:-28px;border-radius:0 10px 10px 0;
        background:#ff7a00;color:#1b1b1b;opacity:.7;transition:width .2s cubic-bezier(.2,.8,.2,1),opacity .2s}
      .n::before{content:'';position:absolute;top:-14px;bottom:-14px;left:0;right:-22px}
      .n:hover,.n:focus-visible{width:34px;opacity:1}
      .n svg{opacity:0;transform:scale(.4);transition:opacity .2s,transform .2s}
      .n:hover svg,.n:focus-visible svg{opacity:1;transform:none}
      .n[hidden]{display:none}
      .it{position:relative;border-radius:8px;margin-bottom:2px;transition:background .15s}
      /* remove: a small x on hover, then "Emin misiniz?" over the card */
      .del{position:absolute;top:6px;right:6px;width:24px;height:24px;border-radius:6px;background:none;color:#a8a8a8;
        opacity:0;transition:opacity .15s,background .15s,color .15s}
      .del svg{width:14px;height:14px}
      .it:hover .del,.del:focus-visible{opacity:1}
      .del:hover{color:#fff}
      .ask{position:absolute;inset:0;z-index:2;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:8px;
        border-radius:8px;background:#181818eb;-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);animation:ask .15s ease}
      .ask span{flex-basis:100%;text-align:center;font-weight:600}
      .ask button{padding:5px 14px;border-radius:6px;background:#ffffff14;font-size:12px;font-weight:600}
      .ask button:hover{background:#ffffff24}
      .ask .yes{background:#ff7a00;color:#1a1a1a}
      .ask .yes:hover{background:#ff9233}
      @keyframes ask{from{opacity:0}}
      .it.cur{background:#ff7a0014;box-shadow:inset 3px 0 0 #ff7a00}
      a{color:inherit;text-decoration:none}
      a.c{display:grid;grid-template-columns:60px 1fr;gap:12px;align-items:center;padding:8px;border-radius:8px;transition:background .15s}
      .it:not(.cur):hover{background:#ffffff0a}
      .i{width:60px;height:90px;border-radius:6px;background:#2a2a2a center/cover;box-shadow:0 2px 8px #0006;transition:transform .2s}
      a.c:hover .i{transform:scale(1.04)}
      b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600}
      .e{margin-top:3px;color:#ff7a00;font-size:12px;font-weight:600}
      .nw{display:inline-block;margin-left:6px;padding:0 6px;border-radius:4px;background:#ff7a00;color:#1a1a1a;font-size:10.5px;line-height:16px;vertical-align:1px}
      .bar{height:3px;margin-top:8px;border-radius:2px;background:#ffffff1f;overflow:hidden}
      .bar i{display:block;height:100%;background:#ff7a00;transition:width .4s}
      .l{margin-top:4px;color:#8a8a8a;font-size:11.5px}
      .it.cur .l{color:#ff9a40}
      p{margin:0 4px;color:#8a8a8a}
      /* series: prev / episodes / next, then the fold-out list */
      .ctl{display:flex;gap:4px;margin:0 8px 0 80px;padding-bottom:8px}
      .ctl button{height:26px;border-radius:6px;background:#ffffff0a;color:#c8c8c8;transition:background .15s,color .15s}
      .ctl button:hover:not(:disabled){background:#ffffff17;color:#fff}
      .ctl button:disabled{opacity:.3;cursor:default}
      .ctl svg{width:16px;height:16px}
      .pv,.nx{width:30px}
      .tg{flex:1;display:flex!important;align-items:center;justify-content:center;gap:4px;font-size:12px;font-weight:600}
      .tg svg{transition:transform .3s cubic-bezier(.2,.8,.2,1)}
      .tg[aria-expanded=true]{color:#ff7a00!important}
      .tg[aria-expanded=true] svg{transform:rotate(180deg)}
      .eps{display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;margin:0 8px;
        transition:grid-template-rows .32s cubic-bezier(.2,.8,.2,1),opacity .25s,margin .32s,visibility 0s linear .32s}
      .eps.o{grid-template-rows:1fr;opacity:1;visibility:visible;margin-bottom:8px;
        transition:grid-template-rows .32s cubic-bezier(.2,.8,.2,1),opacity .25s,margin .32s}
      .eps.now{transition:none}
      .eps>div{overflow:hidden;min-height:0}
      .sc{position:relative;max-height:186px;overflow:auto;overscroll-behavior:contain;scroll-behavior:smooth;padding:0 4px 4px;
        border-radius:8px;background:#ffffff07;scrollbar-width:thin;scrollbar-color:#ffffff30 transparent}
      .sc p{padding:10px 4px}
      .sc h3{position:sticky;top:0;z-index:1;margin:0 -4px;padding:8px 12px 4px;background:#1d1d1d;color:#8a8a8a;
        font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
      a.ep{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 8px;border-radius:6px;font-size:12.5px;
        color:#d0d0d0;transition:background .15s,color .15s}
      a.ep:hover{background:#ffffff0f;color:#fff}
      a.ep small{color:#7a7a7a;font-size:11px}
      a.ep.cur{background:#ff7a001a;color:#ff7a00;font-weight:600}
      a.ep.cur small{color:#ff9a40}
      /* Apple-style picker: episodes settle at the middle, the ones toward the edges tilt away and fade */
      @supports (animation-timeline:view()){
        .sc{scroll-snap-type:y proximity}
        a.ep{scroll-snap-align:center;animation:wheel linear both;animation-timeline:view()}
        @keyframes wheel{
          0%{opacity:.3;transform:perspective(420px) rotateX(48deg) scale(.86)}
          30%,70%{opacity:1;transform:none}
          100%{opacity:.3;transform:perspective(420px) rotateX(-48deg) scale(.86)}}}
      @media (prefers-reduced-motion:reduce){aside,aside.o,.i,.n,.n svg,.bar i,.eps,.eps.o,.tg svg,.del{transition:none}.ask,a.ep{animation:none}.sc{scroll-behavior:auto}}
    </style><aside id="h" aria-label="Son izlenenler"><h2>Son izlenenler<button class="x" aria-label="Listeyi kapat">${HIST_ICON('M15 18l-6-6 6-6')}</button></h2>
      <div class="list"></div></aside>
    <button class="n" aria-label="Son izlenenleri aç" aria-controls="h">${HIST_ICON('M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2')}</button>`;
    const aside = r.querySelector('aside'), list = r.querySelector('.list');
    let rows = new Map();
    histRender = () => {
      histDrawn = Date.now();
      rows = new Map();
      list.textContent = '';
      if (!H.length) list.innerHTML = '<p>Henüz bir şey izlemedin. İzlediğin film ve diziler, kaldığın yerle birlikte burada görünür.</p>';
      for (const x of H.slice(0, 12)) {
        const it = document.createElement('div');
        const cur = x.p === location.pathname;
        it.className = cur ? 'it cur' : 'it';
        const a = document.createElement('a');
        a.className = 'c';
        a.href = location.origin + x.p;
        if (cur) a.setAttribute('aria-current', 'page');
        a.innerHTML = '<div class="i"></div><div><b></b><div class="e"></div><div class="bar"><i></i></div><div class="l"></div></div>';
        const pic = a.querySelector('.i'), url = location.origin + x.i, show = (u) => { pic.style.backgroundImage = `url("${u}")`; };
        if (histPics[x.i]) show(histPics[x.i]);
        else if (x.i) (window.caches ? posterUrl(url) : Promise.reject()).then((u) => { show(u); histThumb(x.i, u); }, () => show(url));
        else histHeal(x);
        a.querySelector('b').textContent = histTitle(x.t);
        a.querySelector('.e').textContent = x.e || 'Film';
        const row = { bar: a.querySelector('.bar i'), l: a.querySelector('.l'), cur };
        rows.set(x.k, row);
        const del = document.createElement('button');
        del.className = 'del';
        del.setAttribute('aria-label', 'Listeden sil');
        del.innerHTML = HIST_ICON('M18 6L6 18M6 6l12 12');
        del.onclick = () => {
          if (it.querySelector('.ask')) return;
          const q = document.createElement('div');
          q.className = 'ask';
          q.setAttribute('role', 'alertdialog');
          q.setAttribute('aria-label', 'Listeden silinsin mi?');
          q.innerHTML = '<span>Emin misiniz?</span><button class="no">Vazgeç</button><button class="yes">Sil</button>';
          const [no, yes] = q.querySelectorAll('button');
          no.onclick = () => { q.remove(); del.focus(); };
          yes.onclick = () => histDelete(x.k);
          q.onkeydown = (ev) => { if (ev.key === 'Escape') no.onclick(); };
          it.append(q);
          no.focus();
        };
        it.append(a, del);
        histTick(x, row);
        if (x.k.startsWith('/dizi/')) histSeries(it, x);
        list.append(it);
      }
    };
    histTick = (x, row = rows.get(x.k)) => {
      if (!row) return;
      histDrawn = Date.now();
      row.bar.style.width = (x.dur ? Math.min(100, (x.pos / x.dur) * 100) : 0) + '%';
      row.l.textContent = !row.cur ? histLeft(x) : x.dur ? 'Şimdi izleniyor · ' + histLeft(x) : 'Şu an bu bölümdesin';
    };
    histRender();
    // Content is centered at 1152px: keep 272px + a 16px gap free on the left (2*288 + 1152 = 1728),
    // never more than that 288px (narrower, the site fills what's left: more would only squeeze it and leave a gap),
    // shifting the page only as much as needed. Too narrow for both: starts closed, opening overlays.
    const room = document.createElement('style');
    room.textContent = 'html.hdxo{padding-left:clamp(0px,calc(1730px - 100vw),288px)}';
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
    // Already where it was on the last page: animated only from the first frame on (opening, closing).
    aside.style.transition = 'none';
    set(pref());
    document.documentElement.append(room, host);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      aside.style.transition = '';
      room.textContent += 'html{transition:padding-left .28s cubic-bezier(.2,.8,.2,1)}';
    }));
    // A card or episode under the mouse is fetched ahead, like the page's own links (inject.js).
    const ahead = new Set([location.href]);
    list.addEventListener('pointerover', (ev) => {
      const a = ev.target.closest('a[href]');
      if (!a || ahead.has(a.href) || !document.head) return;
      ahead.add(a.href);
      const s = document.createElement('script');
      s.type = 'speculationrules';
      s.textContent = JSON.stringify({ prefetch: [{ urls: [a.href], eagerness: 'immediate' }] });
      document.head.append(s);
    });
  }
  // In before the page paints (not at DOMContentLoaded): the page doesn't jump right, the list doesn't slide in.
  if (isTop) {
    if (document.documentElement) queueMicrotask(histBar); // after posters.js (spliced after this file) has run
    else new MutationObserver((_, o) => document.documentElement && (o.disconnect(), histBar())).observe(document, { childList: true });
  }
