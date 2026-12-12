// The Library view (spliced into titlebar.html): local films and series from library.rs as a poster grid.
// Only functions here; libMount() starts it.

// Folded for search: lower case, no accents, dotless ı as i ("Kötü Işık" ~ "kotu isik").
function libFold(s) {
  return s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
}

// 0..1 for something started and not finished, else 0 (no bar).
function libProgress(x) {
  return !x.w && x.dur > 0 && x.pos > 0 && x.pos < x.dur * 0.95 ? x.pos / x.dur : 0;
}

// Rows → cards, A-Z: a film is a card, a series is one card holding its episodes in order.
function libGroup(items) {
  const series = new Map(), cards = [];
  for (const x of items) {
    if (x.s == null) { cards.push({ id: x.id, t: x.t, p: x.p, w: x.w, prog: libProgress(x), eps: null }); continue; }
    if (!series.has(x.s)) series.set(x.s, []);
    series.get(x.s).push(x);
  }
  for (const [t, eps] of series) {
    eps.sort((a, b) => a.n - b.n || a.e - b.e);
    cards.push({ id: eps[0].id, t, p: (eps.find((x) => x.p) || {}).p || null, w: eps.every((x) => x.w), prog: 0, eps });
  }
  const order = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });
  for (const c of cards) c.f = libFold(c.t);
  return cards.sort((a, b) => order.compare(a.t, b.t));
}

function libMatch(card, q) {
  return (card.f ?? libFold(card.t)).includes(libFold(q.trim()));
}

// ---- view ----
function libMount() {
  const $ = (id) => document.getElementById(id);
  const send = (m) => window.ipc.postMessage(m);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const grid = $('grid'), q = $('q'), menu = $('menu'), edit = $('edit');
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>';
  let cards = [], drawn = '', open = null, target = null;

  const sub = (c) => {
    if (!c.eps) return 'Film';
    const seasons = new Set(c.eps.map((x) => x.n)).size;
    return `${seasons > 1 ? `${seasons} sezon · ` : ''}${c.eps.length} bölüm`;
  };
  const art = (c) => {
    const po = el('div', 'po');
    if (c.p) {
      const img = el('img');
      img.loading = 'lazy'; img.decoding = 'async'; img.alt = '';
      img.src = `http://hdx.localhost/${encodeURIComponent(c.p)}`;
      img.onerror = () => img.replaceWith(holder(c));
      po.append(img);
    } else po.append(holder(c));
    if (c.prog) { const bar = el('i', 'prog'); bar.style.setProperty('--p', `${(c.prog * 100).toFixed(1)}%`); po.append(bar); }
    if (c.w) { const ok = el('span', 'ok'); ok.title = 'İzlendi'; ok.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>'; po.append(ok); }
    return po;
  };
  const holder = (c) => { const ph = el('div', 'ph'); ph.innerHTML = ICON; ph.append(el('span', null, c.t)); return ph; };

  const draw = () => {
    closePicker();
    const frag = document.createDocumentFragment();
    cards.forEach((c, i) => {
      const card = el('div', 'card');
      card.setAttribute('role', 'listitem');
      card.dataset.i = i;
      const b = el('button', 'pc');
      b.setAttribute('aria-label', `${c.t}, ${sub(c)}${c.w ? ', izlendi' : ''}`);
      if (c.eps) b.setAttribute('aria-expanded', 'false');
      b.append(art(c));
      card.append(b, el('div', 'nm', c.t), el('div', 'sub', sub(c)));
      frag.append(card);
    });
    grid.replaceChildren(frag);
    filter();
  };
  const filter = () => {
    let shown = 0;
    for (const card of grid.children) shown += (card.hidden = !libMatch(cards[card.dataset.i], q.value)) ? 0 : 1;
    $('none').hidden = !(cards.length && !shown);
  };

  // Episode picker: floats over the cards below (absolute, on top), never pushes them.
  function closePicker() {
    if (!open) return;
    open.querySelector('.pc').setAttribute('aria-expanded', 'false');
    open.querySelector('.eps')?.remove();
    open = null;
  }
  const picker = (card) => {
    const c = cards[card.dataset.i], box = el('div', 'eps');
    box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', `${c.t} bölümleri`);
    let season = null;
    for (const x of c.eps) {
      if (x.n !== season) { season = x.n; box.append(el('h3', null, `${season}. Sezon`)); }
      const row = el('button', x.w ? 'ep w' : 'ep');
      row.setAttribute('role', 'menuitem');
      row.dataset.id = x.id;
      row.append(el('span', null, `${x.e}. Bölüm`));
      const p = libProgress(x);
      row.append(el('small', null, x.w ? 'İzlendi' : p ? `%${Math.round(p * 100)}` : ''));
      box.append(row);
    }
    card.append(box);
    const r = box.getBoundingClientRect(), m = grid.getBoundingClientRect();
    if (r.right > m.right) box.classList.add('right');
    card.querySelector('.pc').setAttribute('aria-expanded', 'true');
    open = card;
    box.querySelector('.ep')?.focus({ preventScroll: true });
  };

  grid.addEventListener('click', (e) => {
    const ep = e.target.closest('.ep');
    if (ep) { closePicker(); window.playerOpen(+ep.dataset.id); return; }
    const card = e.target.closest('.pc')?.parentElement;
    if (!card) return;
    const c = cards[card.dataset.i];
    if (!c.eps) window.playerOpen(c.id);
    else if (open === card) closePicker();
    else { closePicker(); picker(card); }
  });

  // Right click (or Shift+F10 / the menu key) on a card.
  const closeMenu = () => { if (!menu.hidden) { menu.hidden = true; target?.querySelector('.pc')?.focus({ preventScroll: true }); } };
  grid.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    e.preventDefault();
    closePicker();
    target = card;
    const c = cards[card.dataset.i];
    $('m-watched').textContent = c.w ? 'İzlenmedi işaretle' : 'İzlendi işaretle';
    menu.hidden = false;
    const r = card.getBoundingClientRect();
    const x = e.clientX || r.left + 16, y = e.clientY || r.top + 16;
    menu.style.left = `${Math.min(x, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${Math.min(y, innerHeight - menu.offsetHeight - 8)}px`;
    menu.querySelector('button').focus();
  });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !target) return;
    const c = cards[target.dataset.i];
    closeMenu();
    if (b.id === 'm-watched') send(`item:watched:${c.id}:${c.w ? 0 : 1}`);
    if (b.id === 'm-reveal') send(`item:reveal:${(c.eps ? c.eps[0] : c).id}`);
    if (b.id === 'm-edit') {
      $('e-name').value = c.t;
      $('e-art').replaceChildren(art({ ...c, prog: 0, w: false }));
      edit.dataset.id = c.id;
      edit.showModal();
    }
  });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    if (e.key === 'Tab') closeMenu();
  });
  $('e-poster').onclick = () => send(`item:poster:${edit.dataset.id}`);
  edit.addEventListener('close', () => {
    const name = $('e-name').value.trim(), c = cards.find((x) => String(x.id) === edit.dataset.id);
    if (edit.returnValue === 'save' && c && name && name !== c.t) send(`item:title:${c.id}:${name.replace(/[\u0000-\u001f]/g, ' ')}`);
    edit.returnValue = '';
  });

  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target)) closeMenu();
    if (open && !open.contains(e.target)) closePicker();
  }, true);
  // Esc closes the menu / picker first, the dialog by itself; only then the Library.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (edit.open) return e.stopPropagation();
    if (!menu.hidden || open) { closeMenu(); closePicker(); e.stopPropagation(); }
  }, true);
  $('main').addEventListener('scroll', closeMenu, { passive: true });

  let wait = 0;
  q.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(filter, 150); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Escape' && q.value) { q.value = ''; filter(); e.stopPropagation(); } });
  $('pick').onclick = () => send('lib:pick');
  $('scan').onclick = () => send('lib:scan');

  // From the app, whenever the library changes.
  window.libState = (s) => {
    const films = (s.items || []).filter((x) => x.s == null).length, series = new Set((s.items || []).filter((x) => x.s != null).map((x) => x.s)).size;
    $('scan').hidden = !s.folder;
    $('pick').textContent = s.folder ? 'Klasörü değiştir' : 'Klasör seç';
    $('status').textContent = s.folder ? `${s.folder} · ${films} film · ${series} dizi` : '';
    $('status').title = s.folder || '';
    $('empty').hidden = !!s.count;
    $('emptyS').textContent = s.folder ? 'Bu klasörde video yok (.mp4 .mkv .webm .avi).' : 'Film ve dizilerinin olduğu klasörü seç; yeni eklenenler kendiliğinden gelir.';
    window.libItems = s.items || []; // the player looks rows up here
    window.playerVolume?.(s.vol || [1, false]);
    const key = JSON.stringify(s.items || []);
    if (key === drawn) return; // nothing new: no redraw, images and scroll stay
    drawn = key;
    cards = libGroup(s.items || []);
    draw();
  };
}
