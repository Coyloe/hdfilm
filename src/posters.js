  // ---------- posters (spliced into inject.js at the POST marker; top frame) ----------
  // The site sends its images with "Pragma: no-cache", which the browser treats as "ask again every time": every
  // poster on every page went back to the server and was often downloaded again, so posters showed up late.
  // They are kept in Cache Storage instead and shown from there at once. One older than a week (the site's own
  // max-age) is refreshed in the background.
  const isPoster = (u) => {
    try {
      const x = new URL(u);
      return x.origin === location.origin && /^\/images\/[\w\-/@.]+\.(webp|jpe?g|png|avif)$/.test(x.pathname);
    } catch (e) { return false; }
  };
  // The candidate of "url 1x, url 2x" the browser would take on this screen.
  const posterPick = (srcset, dpr) => {
    const c = String(srcset || '').split(',').map((s) => s.trim().split(/\s+/)).filter((p) => p[0])
      .map(([u, d]) => ({ u, x: parseFloat(d) || 1 })).sort((a, b) => a.x - b.x);
    return c.length ? (c.find((p) => p.x >= dpr) || c[c.length - 1]).u : null;
  };
  const posterBlobs = new Map(); // address -> Promise of a blob: URL, for this page
  let posterPruned = false;
  function posterUrl(u) {
    if (!posterBlobs.has(u)) posterBlobs.set(u, caches.open('hdx-posters').then(async (c) => {
      const get = async () => {
        const r = await fetch(u);
        if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw new Error('poster ' + r.status);
        await c.put(u, r.clone());
        return r;
      };
      let r = await c.match(u);
      if (!r) r = await get();
      else if (!(Date.now() - Date.parse(r.headers.get('date')) < 7 * 864e5)) get().catch(() => {});
      if (!posterPruned) { // about 40 KB each: keep the newest ~1500
        posterPruned = true;
        c.keys().then((k) => k.length > 1500 && k.slice(0, 300).forEach((q) => c.delete(q)));
      }
      return URL.createObjectURL(await r.blob());
    }));
    return posterBlobs.get(u);
  }
  // The site's lazy loader copies data-src into src when the poster nears the screen: both get the local copy.
  function posterImg(img) {
    const pick = posterPick(img.getAttribute('data-srcset') || img.getAttribute('srcset'), window.devicePixelRatio || 1)
      || img.getAttribute('data-src') || img.getAttribute('src');
    let u = '';
    try { u = new URL(pick || '', location.href).href; } catch (e) { return; }
    if (img.__hdxp === u || !isPoster(u)) return; // a blob: src (ours) is not a poster address
    img.__hdxp = u;
    img.setAttribute('data-hdx-src', u); // the real address, for whoever reads the page (history.js)
    posterUrl(u).then((b) => {
      img.removeAttribute('srcset');
      img.removeAttribute('data-srcset');
      if (img.hasAttribute('data-src')) img.setAttribute('data-src', b);
      img.src = b;
    }, () => { /* left to the site */ });
  }
  if (isTop && window.caches) {
    const scan = (n) => {
      if (n.tagName === 'IMG') posterImg(n);
      else if (n.querySelectorAll) n.querySelectorAll('img').forEach(posterImg);
    };
    new MutationObserver((ms) => ms.forEach((m) => (m.type === 'attributes' ? posterImg(m.target) : m.addedNodes.forEach(scan))))
      .observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-src', 'src'] });
  }
