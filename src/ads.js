  // ---------- betting / casino ad filter (spliced into inject.js at the ADS marker; every frame) ----------
  // 1) The site renders every ad from hidden [data-ad] boxes (main.js reads them, then loads fmhdfc.click/pageskin scripts
  //    that draw banners, the yellow text bar and the sidebar). The boxes are removed while the page is parsed, before
  //    main.js runs, so nothing is ever requested. 2) Below: a generic sweep for anything that still gets through.
  const AD_SLOT = '[data-ad],.money-wrapper,.money-text,[data-fmh],ins[data-cp-host],.video-ust-banner';
  // Domain lists go stale when the site rotates ad hosts. This judges what an element IS: a link or frame that
  // leaves the site and either names gambling (host, text, image name) or is a text-less banner. Runs on every DOM change.
  const AD_WORD = /bahis|casino|kumar|jackpot|rulet|poker|slot|freespin|bonus|giri[sş]\s*adres|canl[ıi]\s+(bahis|casino)|\bbet\b|[a-zçğıöşü]bet\b|\b1xbet/i;
  const AD_LABEL = /bahis|casino|kumar|jackpot|rulet|poker|freespin|bonus|^\d*x?bet|bet\d*$|^slot|slot$/;
  const AD_OK = ['hdfilmcehennemi.download', 'cehennempass.pw', 'cloudflare.com']; // the İndir page and the human check
  const adSite = (h) => { const p = h.split('.'); return p.slice(p.length > 2 && p[p.length - 2].length <= 3 ? -3 : -2).join('.'); };
  const adBetHost = (h) => String(h).toLowerCase().split(/[.-]/).some((l) => AD_LABEL.test(l));
  const adExternal = (h) => !!h && adSite(h) !== adSite(location.hostname) && !AD_OK.includes(adSite(h));
  const adHost = (u) => { try { return new URL(u, location.href).hostname; } catch (e) { return ''; } };
  // shortcut: sizes come from the layout at scan time; a banner that is 0 px wide at that moment is judged by words only.
  function adIsAd(el) {
    const src = el.tagName === 'A' ? el.href : el.src, h = adHost(src);
    if (!adExternal(h)) return false;
    if (adBetHost(h)) return true;
    if (el.tagName === 'IFRAME') return false; // other frames are the players
    const media = el.querySelector('img,video,canvas,iframe,picture');
    const hint = [el.textContent, el.title, el.id, el.className, el.pathname + el.search,
      ...[...el.querySelectorAll('img')].map((i) => i.alt + ' ' + i.title + ' ' + i.src.split('/').pop())].join(' ');
    return AD_WORD.test(hint) || !!(media && !el.textContent.trim() && el.getBoundingClientRect().width >= 120);
  }
  // Remove the ad and the wrappers that only held it, so no empty strip or click-catching layer stays.
  function adKill(el) {
    let n = el;
    for (let i = 0; i < 3 && n.parentElement && n.parentElement !== document.body && n.parentElement.children.length === 1; i++) n = n.parentElement;
    n.remove();
  }
  function adSweep(root) {
    if (root.nodeType !== 1) return;
    const list = root.matches('a[href],iframe[src]') ? [root] : [];
    root.querySelectorAll('a[href],iframe[src]').forEach((e) => list.push(e));
    list.forEach((e) => { if (adIsAd(e)) adKill(e); });
  }
  if (document) {
    const adCss = Object.assign(document.createElement('style'), { textContent: AD_SLOT + '{display:none!important}body{padding-top:0!important}' +
      'a[href*="bahis" i],a[href*="casino" i],a[href*="bet" i][target=_blank]:not([href*="hdfilm" i]){display:none!important}' });
    // This runs before the page exists (documentElement is still null): the style goes in with the first parsed node.
    const adStyle = () => { if (!adCss.isConnected && document.documentElement) document.documentElement.appendChild(adCss); };
    const adSlots = (n) => { if (n.nodeType !== 1) return; if (n.matches(AD_SLOT)) n.remove(); else n.querySelectorAll(AD_SLOT).forEach((e) => e.remove()); };
    // A click on an ad that slipped through is swallowed before the page's own handlers see it.
    document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a && adIsAd(a)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    let adQ = new Set(), adT = 0;
    const adFlush = () => { adT = 0; const q = adQ; adQ = new Set(); q.forEach((n) => n.isConnected && adSweep(n)); };
    // The slot removal is synchronous (a microtask runs before the next parser-blocking script); the sweep waits a frame.
    new MutationObserver((ms) => { adStyle(); ms.forEach((m) => m.addedNodes.forEach((n) => { adSlots(n); adQ.add(n); })); adT = adT || requestAnimationFrame(adFlush); })
      .observe(document, { childList: true, subtree: true });
    const all = () => document.documentElement && adSweep(document.documentElement);
    document.addEventListener('DOMContentLoaded', () => { adSlots(document.documentElement); all(); });
    window.addEventListener('load', () => { all(); setTimeout(all, 2000); }); // ads that load late: layout is known by now
  }
