// Runs in every frame (player iframes too). Top frame owns the settings panel;
// settings reach cross-origin iframes via postMessage.
(() => {
  if (window.__hdx) return;
  window.__hdx = 1;
  const K = ['vol', 'hdr', 'br', 'ct', 'sat', 'spd', 'cmp', 'up'];
  const DEF = [100, 0, 100, 100, 100, 100, 0, 0];
  const pack = (a) => Object.fromEntries(K.map((k, i) => [k, a[i]]));
  let S = pack([/*S*/]);
  const isTop = window === window.top;

  // ---------- audio: boost + compressor (only hooked once needed) ----------
  let ctx;
  const nodes = new WeakMap();
  function audio(v) {
    let n = nodes.get(v);
    if (!n) {
      if (S.vol <= 100 && !S.cmp) return;
      try {
        ctx = ctx || new AudioContext();
        const src = ctx.createMediaElementSource(v);
        const c = ctx.createDynamicsCompressor();
        const g = ctx.createGain();
        src.connect(c); c.connect(g); g.connect(ctx.destination);
        n = { c, g };
        nodes.set(v, n);
      } catch (e) { return; }
    }
    n.g.gain.value = S.vol / 100;
    n.c.threshold.value = S.cmp ? -24 : 0;
    n.c.ratio.value = S.cmp ? 6 : 1;
    n.c.knee.value = S.cmp ? 20 : 0;
    if (ctx.state === 'suspended') ctx.resume();
  }

  // ---------- upscaler: GPU bilinear scale + AMD-CAS style sharpening ----------
  // s: sharpness, d: flat-area denoise, l: line darkening. Color-neutral: only luma
  // detail is changed, hue/saturation/contrast of the film are left untouched.
  const PRESETS = [
    null,                         // 0 Kapalı
    { s: 0.35, d: 0.15, l: 0.0 }, // 1 Film: natural, keeps grain
    { s: 0.60, d: 0.05, l: 0.0 }, // 2 Aksiyon: crisp motion detail
    { s: 0.45, d: 0.30, l: 0.0 }, // 3 Dizi: cleans streaming compression
    { s: 0.80, d: 0.45, l: 0.2 }, // 4 Animasyon: clean flats, firmer lines
    { s: 0.55, d: 0.60, l: 0.0 }, // 5 Eski / düşük kalite
  ];
  const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;uv.y=1.-uv.y;gl_Position=vec4(p,0.,1.);}';
  const FS = `precision mediump float;uniform sampler2D t;uniform vec2 px;uniform vec4 P;varying vec2 uv;
    float Y(vec3 c){return dot(c,vec3(.299,.587,.114));}
    vec3 T(float x,float y){return texture2D(t,uv+px*vec2(x,y)).rgb;}
    void main(){
      vec3 a=T(-1.,-1.),b=T(0.,-1.),c=T(1.,-1.),d=T(-1.,0.),e=T(0.,0.),f=T(1.,0.),g=T(-1.,1.),h=T(0.,1.),i=T(1.,1.);
      vec3 mn=min(min(min(d,e),min(f,b)),h),mx=max(max(max(d,e),max(f,b)),h);
      mn+=min(mn,min(min(a,c),min(g,i)));mx+=max(mx,max(max(a,c),max(g,i)));
      vec3 avg=(b+d+f+h+e*4.)*.125;
      e=mix(e,avg,P.y*(1.-smoothstep(.04,.25,Y(mx)-Y(mn))));
      vec3 amp=sqrt(clamp(min(mn,2.-mx)/max(mx,1e-4),0.,1.));
      vec3 w=amp*(-1./mix(8.,5.,P.x));
      vec3 o=((b+d+f+h)*w+e)/(1.+4.*w);
      float dl=Y(o)-Y(e)-P.z*2.*max(Y(avg)-Y(e),0.);
      gl_FragColor=vec4(clamp(e+dl,0.,1.),1.);
    }`;
  const ups = new WeakMap();
  function upStop(v) {
    const u = ups.get(v);
    if (!u) return;
    u.dead = 1; u.ro.disconnect(); u.cv.remove(); ups.delete(v);
    v.style.opacity = '';
  }
  function upStart(v) {
    if (ups.has(v) || v.__upFail || !v.parentNode) return;
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl', { alpha: false, antialias: false, desynchronized: true, powerPreference: 'high-performance' });
    if (!gl) { v.__upFail = 1; return; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { v.__upFail = 1; return; }
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
     [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
      .forEach(([k, val]) => gl.texParameteri(gl.TEXTURE_2D, k, val));
    const uPx = gl.getUniformLocation(pr, 'px'), uP = gl.getUniformLocation(pr, 'P');
    cv.style.cssText = 'position:absolute;pointer-events:none;margin:0;padding:0;border:0';
    const z = getComputedStyle(v).zIndex;
    if (z !== 'auto') cv.style.zIndex = z;
    v.after(cv);
    const u = { cv, dead: 0 };
    const layout = () => {
      const W = v.clientWidth, H = v.clientHeight, vr = v.videoWidth / v.videoHeight || W / H;
      let w = W, h = H;
      if (vr > W / H) h = W / vr; else w = H * vr; // object-fit: contain
      Object.assign(cv.style, { left: v.offsetLeft + (W - w) / 2 + 'px', top: v.offsetTop + (H - h) / 2 + 'px', width: w + 'px', height: h + 'px' });
      cv.width = Math.max(1, Math.round(w * devicePixelRatio));
      cv.height = Math.max(1, Math.round(h * devicePixelRatio));
      gl.viewport(0, 0, cv.width, cv.height);
    };
    u.ro = new ResizeObserver(layout); u.ro.observe(v);
    const draw = () => {
      if (u.dead) return;
      const p = PRESETS[S.up];
      // Fullscreen on the <video> itself hides the canvas: show the plain video then.
      if (document.fullscreenElement === v) v.style.opacity = '';
      else if (p && v.videoWidth) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v);
        } catch (e) { v.__upFail = 1; upStop(v); return; } // cross-origin video: fall back silently
        gl.uniform2f(uPx, 1 / v.videoWidth, 1 / v.videoHeight);
        gl.uniform4f(uP, p.s, p.d, p.l, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        v.style.opacity = '0'; // video keeps decoding/audio; canvas shows the upscaled frame
      }
      v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
    };
    ups.set(v, u);
    v.addEventListener('loadedmetadata', layout);
    layout(); draw();
  }

  function video(v) {
    let b = S.br / 100, c = S.ct / 100, s = S.sat / 100;
    if (S.hdr) { b *= 1.05; c *= 1.18; s *= 1.3; }
    const f = b === 1 && c === 1 && s === 1 ? '' : `brightness(${b}) contrast(${c}) saturate(${s})`;
    v.style.filter = f;
    if (v.__spd !== S.spd) { v.playbackRate = S.spd / 100; v.__spd = S.spd; }
    audio(v);
    if (S.up) upStart(v); else upStop(v);
    const u = ups.get(v);
    if (u) u.cv.style.filter = f;
  }
  function applyAll() {
    document.querySelectorAll('video').forEach(video);
    for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage({ __hdx: S }, '*');
  }
  // ---------- cross-frame messaging ----------
  // top -> frames: {__hdx:S}          frame -> parent: {__hdxreq}
  // frame UI -> top: {__hdxset:S}     frame -> top: {__hdxplay:bool}, {__hdxfs}, {__hdxf2}
  let ui = null; // settings UI of this frame (top always; iframes only while fullscreen)
  let saveT;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => window.ipc.postMessage('s:' + K.map((k) => S[k]).join(',')), 400);
  };
  const toS = (o) => pack(K.map((k, i) => (typeof o[k] === 'number' ? o[k] : DEF[i])));
  // Called by a UI after the user changed S.
  function changed() {
    applyAll();
    if (isTop) save(); else window.top.postMessage({ __hdxset: S }, '*');
  }

  let childPlaying = false;
  const localPlaying = () => [...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended);
  function playState() {
    if (isTop) ui && ui.notch();
    else window.top.postMessage({ __hdxplay: localPlaying() }, '*');
    if (!isTop && ui) ui.notch();
  }

  const onMedia = (e) => {
    if (!(e.target instanceof HTMLVideoElement)) return;
    if (e.type === 'play' || e.type === 'loadedmetadata') video(e.target);
    playState();
  };
  ['play', 'loadedmetadata', 'pause', 'ended', 'emptied'].forEach((t) => document.addEventListener(t, onMedia, true));

  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.__hdxreq && e.source) e.source.postMessage({ __hdx: S }, '*');
    if (d.__hdx && !isTop) { S = toS(d.__hdx); applyAll(); ui && ui.sync(); }
    if (!isTop) return;
    if (d.__hdxset) { S = toS(d.__hdxset); applyAll(); save(); ui && ui.sync(); }
    if ('__hdxplay' in d) { childPlaying = !!d.__hdxplay; playState(); }
    if (d.__hdxfs) window.ipc.postMessage('fs');
    if (d.__hdxf2 && ui) ui.toggle();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      if (isTop) window.ipc.postMessage('fs'); else window.top.postMessage({ __hdxfs: 1 }, '*');
    } else if (e.key === 'F2') {
      if (ui && ui.host.isConnected) ui.toggle(); else window.top.postMessage({ __hdxf2: 1 }, '*');
    }
  }, true);

  // The browser only paints the fullscreen element's subtree, so the UI moves inside it.
  function place() {
    const fe = document.fullscreenElement;
    if (fe && fe.tagName !== 'IFRAME' && fe.tagName !== 'VIDEO') {
      ui = ui || makeUI(isTop);
      fe.appendChild(ui.host);
    } else if (isTop) {
      ui && document.documentElement.appendChild(ui.host);
    } else if (ui) {
      ui.host.remove();
    }
    ui && ui.notch();
  }
  document.addEventListener('fullscreenchange', place);

  if (!isTop) window.parent.postMessage({ __hdxreq: 1 }, '*');

  // ---------- settings UI ----------
  const ROWS = [
    ['vol', 'Ses yükseltme', 100, 400, 10],
    ['br', 'Parlaklık', 50, 150, 1],
    ['ct', 'Kontrast', 50, 150, 1],
    ['sat', 'Doygunluk', 0, 200, 1],
    ['spd', 'Oynatma hızı', 50, 300, 25],
  ];
  const TOGGLES = [['hdr', 'Sahte HDR'], ['cmp', 'Ses dengeleyici']];
  const UPN = ['Kapalı', 'Film', 'Aksiyon', 'Dizi', 'Animasyon', 'Eski film'];
  const O = '#ff7a00';
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  const css = `
    :host{all:initial}
    .f{position:fixed;z-index:2147483647;border:0;border-radius:50%;background:${O};color:#1b1b1b;cursor:pointer;
       box-shadow:0 4px 14px #0008;opacity:.55;display:grid;place-items:center;padding:0;
       transition:opacity .28s,transform .2s,right .28s ${EASE},bottom .28s ${EASE},width .28s ${EASE},height .28s ${EASE},border-radius .28s ${EASE},box-shadow .28s}
    .f:hover,.g.act{opacity:1}
    .f:active{transform:scale(.92)}
    .f svg{transition:opacity .2s,transform .28s ${EASE}}
    .g{right:18px;bottom:18px;width:46px;height:46px;border-radius:23px}
    /* hover zone reaches the screen edge so the expanded button keeps the hover */
    .g::before{content:'';position:absolute;top:-14px;bottom:-14px;left:-22px;right:-18px}
    /* watching: dock above the player's progress bar, collapsed into an edge notch */
    :host(.n) .g{bottom:110px}
    :host(.n) .g:not(:hover):not(.act){right:0;width:7px;height:56px;border-radius:10px 0 0 10px;opacity:.7;box-shadow:none}
    :host(.n) .g:not(:hover):not(.act) svg{opacity:0;transform:scale(.3) rotate(-90deg)}
    .rl{left:12px;top:12px;width:34px;height:34px}
    .rl.spin svg{animation:sp .6s ease}
    @keyframes sp{to{transform:rotate(360deg)}}
    .p{position:fixed;right:18px;bottom:74px;z-index:2147483647;width:310px;max-height:calc(100vh - 100px);overflow:auto;
       padding:16px 18px;border-radius:14px;background:#1e1e1e;color:#e8e8e8;font:14px 'Segoe UI',sans-serif;
       box-shadow:0 12px 34px #000b;border:1px solid #333;box-sizing:border-box;
       opacity:0;visibility:hidden;transform:translateY(10px) scale(.97);transform-origin:bottom right;
       transition:opacity .16s ease,transform .16s ${EASE},visibility 0s linear .16s}
    :host(.n) .p{bottom:166px;max-height:calc(100vh - 190px)}
    .p.o{opacity:1;visibility:visible;transform:none;transition:opacity .16s ease,transform .16s ${EASE}}
    .p::-webkit-scrollbar{width:6px}.p::-webkit-scrollbar-thumb{background:#444;border-radius:3px}
    h3{margin:0 0 10px;font-size:16px;color:${O}}
    h4{margin:14px 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#999}
    label{display:block;margin:9px 0 2px}
    .r{display:flex;justify-content:space-between}
    .r b{color:${O};font-weight:600}
    input[type=range]{width:100%;accent-color:${O}}
    .t{display:flex;justify-content:space-between;align-items:center;margin:8px 0;padding:8px 10px;background:#2a2a2a;border-radius:8px}
    input[type=checkbox]{accent-color:${O};width:18px;height:18px}
    .u{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
    .u button{padding:7px 4px;border:1px solid #3a3a3a;border-radius:8px;background:#2a2a2a;color:#ddd;cursor:pointer;font:12px 'Segoe UI',sans-serif;transition:background .15s,border-color .15s}
    .u button:hover{border-color:${O}}
    .u button.on{background:${O};border-color:${O};color:#1b1b1b;font-weight:600}
    button.x{margin-top:12px;width:100%;padding:8px;border:1px solid ${O};border-radius:8px;background:transparent;color:${O};cursor:pointer;font:inherit;transition:background .15s,color .15s}
    button.x:hover{background:${O};color:#1b1b1b}
    small{display:block;margin-top:8px;color:#777}`;
  const ICON = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const GEAR = '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>';
  const row = ([k, t, a, b, st]) =>
    `<label><span class="r">${t}<b id="v_${k}"></b></span><input type="range" id="${k}" min="${a}" max="${b}" step="${st}"></label>`;
  const tog = ([k, t]) => `<div class="t">${t}<input type="checkbox" id="${k}"></div>`;

  function makeUI(withReload) {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${css}</style>
      ${withReload ? `<button class="f rl" title="Yenile">${ICON('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>')}</button>` : ''}
      <button class="f g" title="Ayarlar (F2)">${ICON(GEAR)}</button>
      <div class="p"><h3>Ayarlar</h3>
      <h4>Upscaler</h4><div class="u">${UPN.map((n, i) => `<button data-u="${i}">${n}</button>`).join('')}</div>
      <h4>Görüntü</h4>${tog(TOGGLES[0])}${ROWS.slice(1, 4).map(row).join('')}
      <h4>Ses</h4>${row(ROWS[0])}${tog(TOGGLES[1])}
      <h4>Oynatma</h4>${row(ROWS[4])}
      <button class="x">Sıfırla</button><small>F2 ayarlar · F11 tam ekran</small></div>`;
    const panel = root.querySelector('.p');
    const gear = root.querySelector('.g');
    const ub = [...root.querySelectorAll('.u button')];
    const sync = () => {
      ROWS.forEach(([k]) => { root.getElementById(k).value = S[k]; root.getElementById('v_' + k).textContent = S[k] + '%'; });
      TOGGLES.forEach(([k]) => { root.getElementById(k).checked = !!S[k]; });
      ub.forEach((b) => b.classList.toggle('on', +b.dataset.u === S.up));
    };
    const set = (k, v) => { S[k] = v; sync(); changed(); };
    ROWS.forEach(([k]) => root.getElementById(k).addEventListener('input', (e) => set(k, +e.target.value)));
    TOGGLES.forEach(([k]) => root.getElementById(k).addEventListener('change', (e) => set(k, e.target.checked ? 1 : 0)));
    ub.forEach((b) => b.addEventListener('click', () => set('up', +b.dataset.u)));
    root.querySelector('.x').onclick = () => { S = pack(DEF); sync(); changed(); };

    const toggle = (open = !panel.classList.contains('o')) => {
      panel.classList.toggle('o', open);
      gear.classList.toggle('act', open);
    };
    gear.onclick = () => toggle();
    const rl = root.querySelector('.rl');
    if (rl) rl.onclick = () => { rl.classList.add('spin'); location.reload(); };
    // Close on any click outside the panel; a click into the player iframe only blurs this window.
    document.addEventListener('pointerdown', (e) => { if (!e.composedPath().includes(host)) toggle(false); }, true);
    window.addEventListener('blur', () => toggle(false));
    // Notch while a video plays or while fullscreen (that is always the player).
    const notch = () => host.classList.toggle('n', !!document.fullscreenElement || localPlaying() || childPlaying);
    sync();
    return { host, sync, toggle, notch };
  }

  if (isTop) {
    const mount = () => { ui = makeUI(true); place(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
    else mount();
  }
})();
