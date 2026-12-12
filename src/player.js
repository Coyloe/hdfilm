// The Library's player (spliced into titlebar.html): a themed HTML5 <video> fed by the app's Range stream
// (http://hdx.localhost/v/<id>), with resume, next episode, audio/subtitle choice and keyboard shortcuts.
// Only functions here; playerMount() starts it.

const PLAYABLE = ['mp4', 'm4v', 'webm', 'mkv'];
function playable(x) { return PLAYABLE.includes(x.x); }

// SRT → WebVTT in memory (VTT passes through).
function srtToVtt(text) {
  const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  if (t.startsWith('WEBVTT')) return t;
  return `WEBVTT\n\n${t.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')}`;
}

// Subtitle bytes: UTF-8, else the old Turkish Windows code page most .srt files still use.
function subDecode(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1254').decode(bytes); }
}

// The episode after `id` in the same series, from the library's rows (null for a film or the last one).
function nextEpisode(items, id) {
  const x = items.find((i) => i.id === id);
  if (!x || x.s == null) return null;
  const eps = items.filter((i) => i.s === x.s).sort((a, b) => a.n - b.n || a.e - b.e);
  return eps[eps.indexOf(x) + 1] || null;
}

// Where to start: where you left off, but not for a few seconds in or once the credits were reached.
function startAt(pos, dur) {
  return pos > 5 && !(dur > 0 && pos >= dur * 0.95) ? pos : 0;
}

function fmtTime(s) {
  s = Math.floor(s > 0 ? s : 0);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

// ---- view ----
function playerMount() {
  const $ = (id) => document.getElementById(id);
  const send = (m) => window.ipc.postMessage(m);
  const box = $('player'), v = $('pv'), seek = $('p-seek'), vol = $('p-vol'), sub = $('p-sub'), audio = $('p-audio');
  const G = { play: '', pause: '', vol: '', mute: '', fs: '', unfs: '' };
  let cur = null, fs = false, idle = 0, dragging = false, blobs = [], subNow = 'off';

  // The last volume comes with the library's state (this about:blank page has no localStorage).
  let volSet = false, volWait = 0;
  window.playerVolume = (s) => {
    if (volSet || !Array.isArray(s)) return;
    volSet = true;
    v.volume = Math.min(1, Math.max(0, +s[0] || 0)); v.muted = !!s[1];
  };

  const save = () => {
    if (!cur || !(v.duration > 0) || !isFinite(v.duration)) return;
    cur.pos = v.currentTime; cur.dur = v.duration;
    send(`item:pos:${cur.id}:${v.currentTime.toFixed(1)}:${v.duration.toFixed(1)}`);
  };
  setInterval(() => { if (cur && !v.paused) save(); }, 5000);

  const setFs = (on) => {
    fs = on;
    document.body.classList.toggle('pfs', on);
    $('p-fs').textContent = on ? G.unfs : G.fs;
    $('p-fs').setAttribute('aria-label', on ? 'Tam ekrandan çık (Esc)' : 'Tam ekran (F)');
    send(`pfs:${on ? 1 : 0}`);
  };
  const wake = () => {
    box.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => { if (!v.paused) box.classList.add('idle'); }, 2500);
  };

  const clearSubs = () => {
    v.querySelectorAll('track').forEach((t) => t.remove());
    blobs.forEach(URL.revokeObjectURL); blobs = [];
    sub.querySelectorAll('option[data-t]').forEach((o) => o.remove());
    sub.value = subNow = 'off';
  };
  const addSub = (text, label) => {
    const url = URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' }));
    blobs.push(url);
    const t = document.createElement('track');
    Object.assign(t, { kind: 'subtitles', label, srclang: 'tr', src: url });
    v.append(t);
    const o = new Option(label, String(v.querySelectorAll('track').length - 1));
    o.dataset.t = '1';
    sub.insertBefore(o, sub.querySelector('option[value=file]'));
    showSub(o.value);
  };
  const showSub = (which) => {
    [...v.textTracks].forEach((t, i) => { t.mode = String(i) === which ? 'showing' : 'hidden'; });
    sub.value = subNow = which;
  };

  window.playerOpen = (id) => {
    const x = (window.libItems || []).find((i) => i.id === id);
    if (!x) return;
    if (!playable(x)) return send(`item:play:${id}`); // AVI and the like: the Windows player
    save();
    cur = x;
    $('p-title').textContent = x.s ?? x.t;
    $('p-ep').textContent = x.s != null ? `${x.n}. Sezon ${x.e}. Bölüm` : '';
    $('p-msg').hidden = true;
    clearSubs();
    audio.hidden = true;
    const next = nextEpisode(window.libItems, id);
    $('p-next').hidden = !next;
    $('p-next').onclick = next ? () => window.playerOpen(next.id) : null;
    v.src = `http://hdx.localhost/v/${id}`;
    box.hidden = false;
    document.body.classList.add('playing');
    v.play().catch(() => {});
    box.focus({ preventScroll: true });
    wake();
    fetch(`http://hdx.localhost/sub/${id}`).then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => { if (b && cur === x) addSub(subDecode(new Uint8Array(b)), 'Altyazı (otomatik)'); }).catch(() => {});
  };
  const close = () => {
    if (!cur) return;
    save();
    if (fs) setFs(false);
    v.pause();
    v.removeAttribute('src'); v.load(); // lets go of the stream
    clearSubs();
    cur = null;
    box.hidden = true;
    document.body.classList.remove('playing');
    send('lib:1'); // the grid redraws with the new progress
  };
  window.playerClose = close;

  const toggle = () => { if (v.paused) v.play().catch(() => {}); else v.pause(); };
  const jump = (d) => { if (v.duration) v.currentTime = Math.min(Math.max(0, v.currentTime + d), v.duration - 0.5); wake(); };
  const louder = (d) => { v.muted = false; v.volume = Math.min(1, Math.max(0, Math.round((v.volume + d) * 100) / 100)); wake(); };

  v.addEventListener('loadedmetadata', () => {
    const t = startAt(cur?.pos ?? 0, v.duration);
    if (t) v.currentTime = t;
    const a = v.audioTracks; // needs AudioVideoTracks (browser args)
    audio.replaceChildren();
    if (a && a.length > 1) {
      for (let i = 0; i < a.length; i++) audio.append(new Option(a[i].label || (a[i].language ? a[i].language.toUpperCase() : `Ses ${i + 1}`), i));
      audio.value = String([...a].findIndex((t) => t.enabled));
      audio.hidden = false;
    }
  });
  audio.onchange = () => { const a = v.audioTracks; for (let i = 0; i < a.length; i++) a[i].enabled = String(i) === audio.value; };
  v.addEventListener('timeupdate', () => {
    const d = v.duration || 0;
    if (!dragging) seek.value = d ? (v.currentTime / d) * 1000 : 0;
    seek.style.setProperty('--p', `${seek.value / 10}%`);
    $('p-time').textContent = `${fmtTime(v.currentTime)} / ${fmtTime(d)}`;
  });
  v.addEventListener('progress', () => {
    const b = v.buffered, d = v.duration;
    if (b.length && d) seek.style.setProperty('--b', `${(b.end(b.length - 1) / d) * 100}%`);
  });
  const playIcon = () => { $('p-play').textContent = v.paused ? G.play : G.pause; $('p-play').setAttribute('aria-label', v.paused ? 'Oynat (Space)' : 'Durdur (Space)'); wake(); };
  v.addEventListener('play', playIcon);
  v.addEventListener('pause', () => { playIcon(); save(); });
  v.addEventListener('ended', save);
  v.addEventListener('error', () => { if (cur) $('p-msg').hidden = false; });
  v.addEventListener('volumechange', () => {
    vol.value = v.muted ? 0 : v.volume;
    vol.style.setProperty('--p', `${vol.value * 100}%`);
    $('p-mute').textContent = v.muted || !v.volume ? G.mute : G.vol;
    if (!volSet) return; // the starting value, not the user's
    clearTimeout(volWait);
    volWait = setTimeout(() => send(`vol:${v.volume.toFixed(2)}:${v.muted ? 1 : 0}`), 400);
  });
  v.dispatchEvent(new Event('volumechange'));
  v.addEventListener('click', toggle);
  v.addEventListener('dblclick', () => setFs(!fs));

  seek.addEventListener('input', () => { dragging = true; seek.style.setProperty('--p', `${seek.value / 10}%`); $('p-time').textContent = `${fmtTime((seek.value / 1000) * (v.duration || 0))} / ${fmtTime(v.duration)}`; });
  seek.addEventListener('change', () => { if (v.duration) v.currentTime = (seek.value / 1000) * v.duration; dragging = false; });
  vol.addEventListener('input', () => { v.muted = false; v.volume = +vol.value; });
  $('p-play').onclick = toggle;
  $('p-mute').onclick = () => { v.muted = !v.muted; };
  $('p-fs').onclick = () => setFs(!fs);
  $('p-back').onclick = close;
  $('p-ext').onclick = $('p-ext2').onclick = () => { const id = cur?.id; if (id == null) return; v.pause(); send(`item:play:${id}`); };
  sub.onchange = () => { if (sub.value === 'file') { sub.value = subNow; $('p-file').click(); } else showSub(sub.value); };
  $('p-file').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f && f.size < 5 << 20) addSub(subDecode(new Uint8Array(await f.arrayBuffer())), f.name);
  };
  box.addEventListener('mousemove', wake);

  // Shortcuts while the player is open; they win over the Library's keys (capture, before them).
  document.addEventListener('keydown', (e) => {
    if (!cur || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const act = {
      ' ': toggle, ArrowLeft: () => jump(-10), ArrowRight: () => jump(10), ArrowUp: () => louder(0.05), ArrowDown: () => louder(-0.05),
      f: () => setFs(!fs), m: () => { v.muted = !v.muted; wake(); }, Escape: () => (fs ? setFs(false) : close()),
    }[k];
    if (!act || (e.target.tagName === 'SELECT' && k !== 'Escape')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    act();
  }, true);
}
