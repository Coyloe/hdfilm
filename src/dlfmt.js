  // ---------- download numbers as text: the İndir panel and the settings row show the same line ----------
  // d = { got, total, speed (bytes/s), state: 0 running, 1 stopped, 2 done, 3 cancelled }
  const dlPct = (d) => (d.state === 2 ? 100 : d.total > 0 ? Math.min(100, (d.got * 100) / d.total) : 0);
  const dlSize = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.floor(n / 1048576) + ' MB');
  const dlText = (d) => {
    if (d.state === 2) return 'İndirme bitti ✓';
    if (d.state === 3) return 'İndirme iptal edildi';
    if (d.state === 1) return 'İndirme durdu. Tekrar dene.';
    const t = d.total > 0 ? [`%${Math.floor(dlPct(d))}`, `${dlSize(d.got)} / ${dlSize(d.total)}`] : [dlSize(d.got)];
    if (d.speed > 0) {
      t.push((d.speed / 1048576).toFixed(1) + ' MB/s');
      const s = (d.total - d.got) / d.speed;
      if (d.total > 0) t.push(s < 60 ? Math.ceil(s) + ' sn' : Math.ceil(s / 60) + ' dk');
    }
    return t.join(' · ');
  };
