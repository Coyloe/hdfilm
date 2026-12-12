  // ---------- downloads: a row each in the settings panel; pausing the film behind the İndir panel ----------
  const DLS = new Map(); // id -> latest numbers from download.rs
  function renderDl(box) {
    if (!box || !DLS.size) return;
    if (!box.firstChild) box.innerHTML = '<h4>İndirme</h4><section></section>';
    const list = box.querySelector('section');
    DLS.forEach((d, id) => {
      let r = list.querySelector(`[data-id="${id}"]`);
      if (!r) {
        r = document.createElement('div');
        r.className = 'dl';
        r.dataset.id = id;
        r.innerHTML = '<div class="dn"></div><div class="dt"><i></i></div><p></p><button class="dc">İptal et</button>';
        r.querySelector('.dc').onclick = () => { if (confirm('İndirme iptal edilsin mi?')) window.ipc.postMessage('dlcancel:' + id); };
        list.append(r);
      }
      r.querySelector('.dn').textContent = d.name;
      r.querySelector('i').style.width = dlPct(d) + '%';
      r.querySelector('p').textContent = dlText(d);
      r.querySelector('.dc').hidden = d.state !== 0;
    });
  }
  // The film plays in a frame of another site, so the pause is passed down frame by frame.
  const pauseAll = () => {
    document.querySelectorAll('video').forEach((v) => v.pause());
    for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage({ __hdxpause: 1 }, '*');
  };
  window.addEventListener('message', (e) => { if (window !== window.top && e.source === window.parent && e.data && e.data.__hdxpause) pauseAll(); });
  if (window === window.top) {
    window.hdxPause = pauseAll;
    window.hdxDownload = (d) => { DLS.set(+d.id, d); ui && ui.dl(); };
  }
