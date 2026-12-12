// The İndir panel (download.rs): the site's own download page, restyled like the app, plus a close button.
// Only looks change: its buttons, Cloudflare check and limit work as the site made them.
(() => {
  const close = () => window.ipc.postMessage('dl:close');
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); }, true);
  const css = `
    body{background:#161412!important;font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif!important}
    .card{background:none!important;box-shadow:none!important;max-width:560px!important;text-align:left!important}
    .card h1{display:flex;align-items:center;gap:12px;font-size:22px!important;font-weight:600;color:#f2ede6!important}
    .video-name{color:#a79f94!important}
    .quality-row{gap:14px!important}
    .qbtn{background:#ffffff0a!important;border:1px solid #ffffff12!important;border-radius:4px!important;padding:22px 18px!important;
      font-size:18px!important;font-weight:600;text-align:left;color:#f2ede6!important}
    .qbtn small{display:block;margin-top:6px;font-size:13px;font-weight:400;color:#a79f94}
    .qbtn:hover{background:#ffffff14!important;border-color:#ff7a0080!important}
    .qbtn.selected{background:#ff7a0024!important;border-color:#ff7a00!important;color:#ff7a00!important}
    .qbtn.selected small{color:#ffb066}
    .info-banner{background:none!important;border:0!important;padding:0!important;color:#a79f94!important;text-align:left!important}
    .info-banner~.info-banner{display:none!important}
    .login-row a{background:#ffffff0a!important;border:1px solid #ffffff12!important;border-radius:4px!important;color:#f2ede6!important}
    .login-row a:hover{border-color:#ff7a0080!important}
    .turnstile-wrap{justify-content:flex-start!important}
    .start-btn,.download-btn{background:#ff7a00!important;color:#161412!important;border-radius:4px!important;font-weight:600!important}
    .start-btn:disabled{background:#ffffff14!important;color:#a79f94!important}
    .modal-overlay{background:#161412f2!important}
    .modal{background:#211e1b!important;border:1px solid #ffffff12}
    .spinner{border-top-color:#ff7a00!important}
    .modal .timer{color:#ff7a00!important}`;
  // The progress bar: a slim line that glides between updates. download.rs calls it twice a second (dlfmt.js).
  let label, fill;
  window.hdxProgress = (d) => {
    if (!label) {
      const bar = document.createElement('div');
      bar.style.cssText = 'position:fixed;left:18px;right:18px;bottom:18px;z-index:2147483647;padding:14px 16px;border-radius:4px;'
        + 'background:#211e1b;border:1px solid #ffffff1f;color:#f2ede6;font:14px "Segoe UI",sans-serif;font-variant-numeric:tabular-nums';
      bar.setAttribute('role', 'status');
      label = document.createElement('div');
      const track = document.createElement('div');
      track.style.cssText = 'height:6px;margin-top:10px;border-radius:3px;background:#ffffff14;overflow:hidden';
      fill = document.createElement('div');
      fill.style.cssText = 'width:0;height:100%;border-radius:3px;background:#ff7a00;transition:width .4s linear';
      track.append(fill);
      bar.append(label, track);
      document.body.append(bar);
      bar.animate?.([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: 'ease-out' });
    }
    fill.style.width = dlPct(d) + '%';
    label.textContent = dlText(d);
  };
  document.addEventListener('DOMContentLoaded', () => {
    if (location.host === 'cehennempass.pw') document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
    const h = document.querySelector('.card h1');
    if (h) h.textContent = 'İndir';
    const x = Object.assign(document.createElement('button'), { textContent: '✕', title: 'Kapat (Esc)', onclick: close });
    x.setAttribute('aria-label', 'Kapat');
    x.style.cssText = 'position:fixed;top:14px;right:18px;z-index:2147483647;width:38px;height:38px;border:0;border-radius:4px;'
      + 'background:#ffffff0f;color:#f2ede6;font:16px "Segoe UI",sans-serif;cursor:pointer';
    document.body.append(x);
  });
})();
