  // ---------- upscalers (spliced into inject.js at the UP marker; shares its scope) ----------
  // Classic: Catmull-Rom scale + AMD-CAS style sharpening. Color-neutral: only luma detail
  // changes. Each preset is tuned for 480p / 720p / 1080p sources and blended by the playing
  // resolution: low-res sources get less sharpening (it would amplify blocks) and more cleanup.
  // [s: sharpness, d: flat-area denoise, l: line darkening] at 480p, 720p, 1080p.
  const PRESETS = [
    null,                                                    // 0 Kapalı
    [[0.10, 0.35, 0], [0.22, 0.22, 0], [0.35, 0.15, 0]],     // 1 Film: natural, keeps grain
    [[0.18, 0.25, 0], [0.40, 0.12, 0], [0.60, 0.05, 0]],     // 2 Aksiyon: crisp motion detail
    [[0.08, 0.55, 0], [0.25, 0.42, 0], [0.45, 0.30, 0]],     // 3 Dizi: cleans streaming compression
    [[0.30, 0.65, 0.1], [0.55, 0.55, 0.15], [0.80, 0.45, 0.2]], // 4 Animasyon: clean flats, firmer lines
    [[0.05, 0.80, 0], [0.25, 0.70, 0], [0.50, 0.60, 0]],     // 5 Eski film: strong cleanup
  ];
  // Height a 16:9 frame of this width would have: 1920x800 scope films count as 1080p.
  const srcH = (v) => Math.max(v.videoHeight, (v.videoWidth * 9) / 16);
  function tune(up, h) {
    const t = PRESETS[up];
    if (!t) return null;
    if (h <= 480) return t[0];
    if (h >= 1080) return t[2];
    const i = h < 720 ? 0 : 1, k = (h - [480, 720][i]) / [240, 360][i];
    return t[i].map((a, j) => a + (t[i + 1][j] - a) * k);
  }
  const VS = 'attribute vec2 p;varying vec2 uv;void main(){uv=p*.5+.5;uv.y=1.-uv.y;gl_Position=vec4(p,0.,1.);}';
  const FS = `precision highp float;uniform sampler2D t;uniform vec2 px;uniform vec4 P;varying vec2 uv;
    float Y(vec3 c){return dot(c,vec3(.299,.587,.114));}
    vec3 T(float x,float y){return texture2D(t,uv+px*vec2(x,y)).rgb;}
    vec3 S(vec2 q){return texture2D(t,q).rgb;}
    vec3 CR(){
      vec2 sp=uv/px,tp=floor(sp-.5)+.5,f=sp-tp;
      vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f);
      vec2 w12=w1+w2,c12=(tp+w2/w12)*px,c0=(tp-1.)*px,c3=(tp+2.)*px;
      float k0=w12.x*w0.y,k1=w0.x*w12.y,k2=w12.x*w12.y,k3=w3.x*w12.y,k4=w12.x*w3.y;
      return (S(vec2(c12.x,c0.y))*k0+S(vec2(c0.x,c12.y))*k1+S(c12)*k2+S(vec2(c3.x,c12.y))*k3+S(vec2(c12.x,c3.y))*k4)/(k0+k1+k2+k3+k4);
    }
    void main(){
      vec3 a=T(-1.,-1.),b=T(0.,-1.),c=T(1.,-1.),d=T(-1.,0.),e=T(0.,0.),f=T(1.,0.),g=T(-1.,1.),h=T(0.,1.),i=T(1.,1.);
      vec3 mn=min(min(min(d,e),min(f,b)),h),mx=max(max(max(d,e),max(f,b)),h);
      e=clamp(CR(),mn,mx); // Catmull-Rom instead of bilinear; clamped so it cannot ring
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
    if (u.sr) u.sr.destroy().catch(() => {});
    v.style.opacity = '';
  }
  // Canvas laid exactly over the video's picture (object-fit: contain).
  function overlay(v, cv, onLayout) {
    cv.style.cssText = 'position:absolute;pointer-events:none;margin:0;padding:0;border:0';
    const z = getComputedStyle(v).zIndex;
    if (z !== 'auto') cv.style.zIndex = z;
    v.after(cv);
    const u = { cv, dead: 0 };
    const layout = () => {
      const W = v.clientWidth, H = v.clientHeight, vr = v.videoWidth / v.videoHeight || W / H;
      let w = W, h = H;
      if (vr > W / H) h = W / vr; else w = H * vr;
      Object.assign(cv.style, { left: v.offsetLeft + (W - w) / 2 + 'px', top: v.offsetTop + (H - h) / 2 + 'px', width: w + 'px', height: h + 'px' });
      onLayout(w, h);
    };
    u.ro = new ResizeObserver(layout); u.ro.observe(v);
    v.addEventListener('loadedmetadata', layout);
    ups.set(v, u);
    layout();
    return u;
  }
  const next = (v, fn) => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(fn) : requestAnimationFrame(fn));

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
    const u = overlay(v, cv, (w, h) => {
      cv.width = Math.max(1, Math.round(w * devicePixelRatio));
      cv.height = Math.max(1, Math.round(h * devicePixelRatio));
      gl.viewport(0, 0, cv.width, cv.height);
    });
    const draw = () => {
      if (u.dead) return;
      const p = v.videoWidth && tune(S.up, srcH(v));
      // Fullscreen on the <video> itself hides the canvas: show the plain video then.
      if (document.fullscreenElement === v) v.style.opacity = '';
      else if (p) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v);
        } catch (e) { v.__upFail = 1; upStop(v); return; } // cross-origin video: fall back silently
        gl.uniform2f(uPx, 1 / v.videoWidth, 1 / v.videoHeight);
        gl.uniform4f(uP, p[0], p[1], p[2], 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        v.style.opacity = '0'; // video keeps decoding/audio; canvas shows the upscaled frame
      }
      next(v, draw);
    };
    draw();
  }

  // ---------- AI upscaler for any GPU: WebSR (MIT, github.com/sb2702/websr), a WebGPU CNN ----------
  // websr/cnn-m won an A/B on film frames against Anime4K's real-life retrain: crisper edges, no painterly look.
  let WSR; // the bundle is only evaluated the first time AI mode runs in a frame
  const websr = () => WSR !== undefined ? WSR : (WSR = (function () {
    // UMD bundle: hide the page's module systems so it exports onto this local `self`.
    // shortcut: the bundle also sets globalThis.context in the player frame; harmless unless a player uses that name.
    const self = {}, exports = undefined, module = undefined, define = undefined;
    /*WEBSR*/
    ;return self.WebSR;
  })());
  async function aiStart(v) {
    if (ups.has(v) || v.__aiFail || !v.parentNode || !navigator.gpu) return;
    const cv = document.createElement('canvas');
    const u = overlay(v, cv, () => {}); // WebSR sizes the canvas to 2x the source itself
    u.ai = 1;
    try {
      const W = websr(), gpu = await W.initWebGPU();
      if (!gpu) throw 0;
      if (u.dead) return void gpu.destroy();
      const weights = W.parseBinaryWeights(Uint8Array.from(atob('/*WSRW*/'), (c) => c.charCodeAt(0)).buffer);
      u.sr = new W({ network_name: 'websr/cnn-m', weights, gpu, canvas: cv });
    } catch (e) { v.__aiFail = 1; upStop(v); return; }
    // Weak GPUs: when we render under 80% of the frames the video presents, process a smaller
    // input (x0.75, then x0.5); still too slow -> give up and show the plain video.
    let base = -1, done = 0, scale = 1;
    const draw = async (now, meta) => {
      if (u.dead) return;
      if (document.fullscreenElement === v) v.style.opacity = '';
      else if (v.videoWidth) {
        try { await u.sr.render(v); } catch (e) { v.__aiFail = 1; upStop(v); return; } // e.g. cross-origin video
        if (u.dead) return;
        v.style.opacity = '0';
        done++;
      }
      if (meta && !v.paused) {
        if (base < 0) { base = meta.presentedFrames; done = 0; }
        else if (meta.presentedFrames - base >= 120) {
          if (done / (meta.presentedFrames - base) < 0.8) {
            if (scale <= 0.5) { v.__aiFail = 1; upStop(v); return; }
            u.sr.setInputScale(1 / (scale -= 0.25)); // k shrinks the source by 1/k
          }
          base = meta.presentedFrames; done = 0;
        }
      }
      next(v, draw);
    };
    draw();
  }

  function upscale(v) {
    const mode = S.up === 7 ? 'ai' : S.up && S.up < 6 ? 'classic' : '';
    const u = ups.get(v);
    if (u && (u.ai ? 'ai' : 'classic') !== mode) upStop(v);
    if (mode === 'ai') aiStart(v); else if (mode) upStart(v);
  }
