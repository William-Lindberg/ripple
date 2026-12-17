// Ripple WebGL globe (three.js 0.187.0 via the import map in index.html).
// Loaded only when the hero is near the viewport and WebGL works. The page is fully usable without it.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const TEAL = [0.961, 0.761, 0.106];   // #f5c21b (story countries)
const ALERT = [1.0, 0.604, 0.322];    // #ff9a52
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 16));
const nextIdle = () => new Promise((r) => idle(r));

function xyz(lon, lat, r = 1) {
  const la = lat * D2R, lo = lon * D2R, c = Math.cos(la);
  return [r * c * Math.sin(lo), r * Math.sin(la), r * c * Math.cos(lo)];
}

export async function createGlobe(o) {
  const { canvas, d3 } = o;
  const small = () => innerWidth < 768;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: devicePixelRatio < 2, alpha: true, powerPreference: 'default' });
  renderer.setClearColor(0x000000, 0);
  let dprCap = small() ? 1.5 : 1.75;
  renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  const globe = new THREE.Group();
  globe.rotation.order = 'XYZ';
  scene.add(globe);

  /* ---------- land raster (one pass: land red, story countries green) ---------- */
  const RW = 2048, RH = 1024;
  const cv = document.createElement('canvas'); cv.width = RW; cv.height = RH;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const path = d3.geoPath(d3.geoEquirectangular().fitSize([RW, RH], { type: 'Sphere' }), ctx);
  ctx.fillStyle = '#f00'; ctx.beginPath(); path(o.land); ctx.fill();
  ctx.fillStyle = '#0f0'; ctx.beginPath(); o.hot.forEach((f) => path(f)); ctx.fill();
  const px = ctx.getImageData(0, 0, RW, RH).data;
  await nextIdle();

  /* ---------- Fibonacci dots, sampled in idle chunks ---------- */
  const N = small() ? 13000 : 26000, GA = Math.PI * (3 - Math.sqrt(5));
  const pos = [], hot = [];
  for (let s = 0; s < N; s += 2000) {
    for (let i = s; i < Math.min(N, s + 2000); i++) {
      const y = 1 - ((i + 0.5) * 2) / N, rr = Math.sqrt(1 - y * y), th = i * GA;
      const x = Math.cos(th) * rr, z = Math.sin(th) * rr;
      const lat = Math.asin(y), lon = Math.atan2(x, z);
      const u = Math.min(RW - 1, Math.max(0, Math.round(((lon + Math.PI) / (2 * Math.PI)) * RW)));
      const v = Math.min(RH - 1, Math.max(0, Math.round(((Math.PI / 2 - lat) / Math.PI) * RH)));
      const k = (v * RW + u) * 4;
      if (px[k] > 100 || px[k + 1] > 100) { pos.push(x, y, z); hot.push(px[k + 1] > 100 ? 1 : 0); }
    }
    await nextIdle();
  }

  /* ---------- base sphere ---------- */
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - max(dot(vN, vV), 0.0), 2.5) * 0.35; gl_FragColor = vec4(vec3(0.02,0.025,0.04) + vec3(0.45,0.62,0.95) * f, 1.0); }`,
  }));
  sphere.renderOrder = 0;
  globe.add(sphere);

  /* ---------- atmosphere ---------- */
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.14, 64, 48), new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vNormal; void main(){ vNormal = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vNormal;
      void main(){ float i = pow(max(0.68 - dot(vNormal, vec3(0.0,0.0,1.0)), 0.0), 3.0) * 0.75; gl_FragColor = vec4(mix(vec3(0.25,0.45,0.85), vec3(1.0,0.86,0.55), clamp(i,0.0,1.0)), 1.0) * i; }`,
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));
  atmo.renderOrder = 1;
  scene.add(atmo); // a thin blue-white rim, like a planet seen from space

  /* ---------- graticule (every 15°) ---------- */
  {
    const v = [], a = [];
    const seg = (p, q, al) => { v.push(...p, ...q); a.push(al, al); };
    for (let lat = -75; lat <= 75; lat += 15) for (let lon = -180; lon < 180; lon += 3) seg(xyz(lon, lat, 1.002), xyz(lon + 3, lat, 1.002), lat === 0 ? 0.18 : 0.10);
    for (let lon = -180; lon < 180; lon += 15) for (let lat = -84; lat < 84; lat += 3) seg(xyz(lon, lat, 1.002), xyz(lon, lat + 3, 1.002), 0.10);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('aA', new THREE.Float32BufferAttribute(a, 1));
    const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      vertexShader: `attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(1.0,1.0,1.0, vA * 0.55); }`,
      transparent: true, depthWrite: false,
    }));
    m.renderOrder = 2; globe.add(m);
  }

  /* ---------- dotted land ---------- */
  const dotUni = { uDpr: { value: renderer.getPixelRatio() }, uSize: { value: 2.0 }, uDist: { value: 3.3 } };
  const dotGeo = new THREE.BufferGeometry();
  const setDots = (step) => {
    const p = [], h = [];
    for (let i = 0, j = 0; i < hot.length; i++) if (i % step === 0) { p.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); h.push(hot[i]); j++; }
    dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    dotGeo.setAttribute('aHot', new THREE.Float32BufferAttribute(h, 1));
    dotGeo.computeBoundingSphere();
  };
  setDots(1);
  const dots = new THREE.Points(dotGeo, new THREE.ShaderMaterial({
    uniforms: dotUni,
    vertexShader: `attribute float aHot; uniform float uDpr; uniform float uSize; uniform float uDist; varying float vA; varying float vHot;
      void main(){
        vec4 mv = modelViewMatrix*vec4(position,1.0);
        vec3 n = normalize(normalMatrix*position); vec3 v = normalize(-mv.xyz);
        vA = mix(0.07, 1.0, smoothstep(-0.15, 0.30, dot(n, v)));
        vHot = aHot;
        gl_PointSize = uSize * uDpr * (uDist / -mv.z) * (1.0 + 0.25 * aHot);
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: `varying float vA; varying float vHot;
      void main(){
        float a = 1.0 - smoothstep(0.35, 0.5, length(gl_PointCoord - 0.5));
        vec3 c = mix(vec3(0.78,0.80,0.84), vec3(0.961,0.761,0.106), vHot);
        gl_FragColor = vec4(c, a * mix(0.85, 1.0, vHot) * vA);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  dots.renderOrder = 3; globe.add(dots);

  /* ---------- arcs ---------- */
  const arcUni = { uTime: { value: 0 }, uHover: { value: 0 }, uStatic: { value: 0 } };
  const arcGeo = new THREE.BufferGeometry();
  const arcOwners = []; // per arc: [isoA, isoB]
  {
    const v = [], at = [], sd = [], hi = [];
    o.arcs.forEach((arc, k) => {
      const [A, B] = arc; arcOwners.push([A.iso, B.iso]);
      const ip = d3.geoInterpolate([A.lon, A.lat], [B.lon, B.lat]), ang = d3.geoDistance([A.lon, A.lat], [B.lon, B.lat]);
      const seed = (k * 0.6180339) % 1, S = 64;
      let prev = null;
      for (let i = 0; i <= S; i++) {
        const t = i / S, [lo, la] = ip(t), h = Math.sin(Math.PI * t) * (0.04 + 0.22 * ang / Math.PI);
        const p = xyz(lo, la, 1.006 + h);
        if (prev) { v.push(...prev.p, ...p); at.push(prev.t, t); sd.push(seed, seed); hi.push(0, 0); }
        prev = { p, t };
      }
    });
    arcGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    arcGeo.setAttribute('aT', new THREE.Float32BufferAttribute(at, 1));
    arcGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(sd, 1));
    arcGeo.setAttribute('aHi', new THREE.Float32BufferAttribute(hi, 1));
  }
  const arcs = new THREE.LineSegments(arcGeo, new THREE.ShaderMaterial({
    uniforms: arcUni,
    vertexShader: `attribute float aT; attribute float aSeed; attribute float aHi; varying float vT; varying float vSeed; varying float vHi; varying float vFace;
      void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vFace = dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz)); vT = aT; vSeed = aSeed; vHi = aHi; gl_Position = projectionMatrix*viewMatrix*wp; }`,
    fragmentShader: `uniform float uTime; uniform float uHover; uniform float uStatic; varying float vT; varying float vSeed; varying float vHi; varying float vFace;
      void main(){
        float base = uHover > 0.5 ? (vHi > 0.5 ? 0.6 : 0.08) : 0.22;
        float head = uStatic > 0.5 ? 0.0 : 1.0 - smoothstep(0.0, 0.12, abs(fract(uTime / 6.0 + vSeed) - vT));
        if (uHover > 0.5 && vHi < 0.5) head *= 0.15;
        vec3 c = mix(vec3(0.961,0.761,0.106), vec3(1.0,0.95,0.8), head);
        gl_FragColor = vec4(c, (base + head * 0.8) * mix(0.0, 1.0, smoothstep(-0.12, 0.12, vFace)));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  arcs.renderOrder = 4; globe.add(arcs);

  /* ---------- markers (instanced camera-facing quads) ---------- */
  const M = o.markers.map((m) => ({ ...m, v: new THREE.Vector3(...xyz(m.lon, m.lat, 1.006)) }));
  const mkUni = { uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uStatic: { value: 0 }, uMk: { value: 1 } };
  const quad = new THREE.PlaneGeometry(1, 1);
  const mkGeo = new THREE.InstancedBufferGeometry();
  mkGeo.index = quad.index; mkGeo.setAttribute('position', quad.getAttribute('position'));
  mkGeo.instanceCount = M.length;
  const hoverAttr = new THREE.InstancedBufferAttribute(new Float32Array(M.length), 1);
  mkGeo.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(M.flatMap((m) => m.v.toArray())), 3));
  mkGeo.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(M.map((m) => 6 + 2 * Math.min(m.count, 5))), 1));
  mkGeo.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(M.flatMap((m) => (m.dev ? ALERT : TEAL))), 3));
  mkGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(M.map((_, i) => ((i * 0.37) / 2.4) % 1)), 1));
  mkGeo.setAttribute('aHover', hoverAttr);
  const mkVert = (Q) => `attribute vec3 aPos; attribute float aSize; attribute vec3 aCol; attribute float aPhase; attribute float aHover;
    uniform vec2 uRes; uniform float uTime; uniform float uStatic; uniform float uMk;
    varying vec2 vUv; varying float vFace; varying vec3 vCol; varying float vT; varying float vPx;
    void main(){
      vec4 wp = modelMatrix*vec4(aPos,1.0);
      vFace = dot(normalize(wp.xyz), normalize(cameraPosition - wp.xyz));
      vec4 clip = projectionMatrix*viewMatrix*wp;
      float px = aSize * uMk * (1.0 + 0.3 * aHover) * ${Q};
      clip.xy += position.xy * px * 2.0 / uRes * clip.w;
      gl_Position = clip; vUv = position.xy + 0.5; vCol = aCol; vPx = px;
      vT = uStatic > 0.5 ? 0.35 : fract(uTime / 2.4 + aPhase);
    }`;
  const cores = new THREE.Mesh(mkGeo, new THREE.ShaderMaterial({
    uniforms: mkUni, vertexShader: mkVert('2.5'),
    fragmentShader: `varying vec2 vUv; varying float vFace; varying vec3 vCol; varying float vT; varying float vPx;
      void main(){
        float d = length(vUv - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.4 - 2.0 / vPx, 0.4, d);
        float halo = 0.12 * pow(max(0.0, 1.0 - d), 2.0);
        vec3 c = mix(vec3(0.961,0.761,0.106), vec3(1.0,0.95,0.8), core);
        float a = max(core, halo) * smoothstep(0.05, 0.2, vFace);
        if (a < 0.003) discard;
        gl_FragColor = vec4(c, a);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  const rings = new THREE.Mesh(mkGeo, new THREE.ShaderMaterial({
    uniforms: mkUni, vertexShader: mkVert('2.8'),
    fragmentShader: `uniform float uStatic; varying vec2 vUv; varying float vFace; varying vec3 vCol; varying float vT; varying float vPx;
      void main(){
        float d = length(vUv - 0.5) * 2.0;
        float rr = mix(1.0 / 2.8, 1.0, vT) * 0.96; // grows from the core size to 2.8x
        float w = 3.0 / vPx;
        float a = (1.0 - smoothstep(0.0, w, abs(d - rr))) * (uStatic > 0.5 ? 0.5 : 0.7 * (1.0 - vT));
        a *= smoothstep(0.05, 0.2, vFace);
        if (a < 0.003) discard;
        gl_FragColor = vec4(vCol, a);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
  }));
  cores.frustumCulled = rings.frustumCulled = false;
  rings.renderOrder = 5; cores.renderOrder = 6;
  globe.add(rings); globe.add(cores);

  /* ---------- stars (768 and up, static) ---------- */
  let stars = null;
  if (false) { // no stars (calm design)
    const v = [];
    for (let i = 0; i < 300; i++) { const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u); v.push(30 * r * Math.cos(t), 30 * u, 30 * r * Math.sin(t) - 10); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbfeee9, size: 1, sizeAttenuation: false, transparent: true, opacity: 0.25, depthWrite: false }));
    stars.renderOrder = -1; scene.add(stars);
  }

  /* ---------- view state ---------- */
  let yaw = -(o.lon0 || 15) * D2R, pitch = 0.35, vYaw = 0, vPitch = 0;
  let zoom = 1, zoomFrom = 1, zoomTo = 1, zoomT0 = 0;
  let paused = !!o.paused, active = true, inView = true, hovering = false, dragging = false, idleUntil = 0;
  let W = 1, H = 1, R = 200, dist = 3.3;
  globe.rotation.set(pitch, yaw, 0);

  function layout() {
    const L = o.layout();
    W = Math.max(1, L.w); H = Math.max(1, L.h); R = L.r * zoom;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    // distance so that the sphere's silhouette radius is R px
    const t = (R / (H / 2)) * Math.tan((35 / 2) * D2R);
    dist = 1 / Math.sin(Math.atan(t));
    camera.position.set(0, 0, dist); camera.lookAt(0, 0, 0);
    camera.setViewOffset(W, H, -(L.cx - W / 2), -(L.cy - H / 2), W, H);
    camera.updateProjectionMatrix();
    mkUni.uRes.value.set(W, H);
    mkUni.uMk.value = Math.max(0.6, Math.min(1, R / 250)); // smaller dots on a small globe
    dotUni.uDist.value = dist;
    dotUni.uSize.value = Math.max(1.5, Math.min(2.6, 2.1 * (L.r / 270))) * Math.sqrt(zoom);
    dotUni.uDpr.value = renderer.getPixelRatio();
  }
  layout();

  /* ---------- picking ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tmp = new THREE.Vector3(), camDir = new THREE.Vector3();
  const hotB = o.hot.map((f) => ({ f, b: d3.geoBounds(f) }));
  const inBox = (b, lon, lat) => lat >= b[0][1] - 0.5 && lat <= b[1][1] + 0.5 && (b[0][0] <= b[1][0] ? lon >= b[0][0] - 0.5 && lon <= b[1][0] + 0.5 : lon >= b[0][0] || lon <= b[1][0]);
  function pick(cx, cy, touch) {
    const rc = canvas.getBoundingClientRect(), x = cx - rc.left, y = cy - rc.top;
    globe.updateMatrixWorld();
    let best = null, bd = touch ? 32 : 24;
    for (const m of M) {
      tmp.copy(m.v).applyMatrix4(globe.matrixWorld);
      camDir.copy(camera.position).sub(tmp).normalize();
      if (tmp.clone().normalize().dot(camDir) < 0.05) continue;
      tmp.project(camera);
      const sx = (tmp.x + 1) / 2 * W, sy = (1 - tmp.y) / 2 * H, d = Math.hypot(sx - x, sy - y);
      if (d < bd) { bd = d; best = m.iso; }
    }
    if (best) return best;
    ndc.set((x / W) * 2 - 1, -(y / H) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(sphere, false)[0];
    if (!hit) return null;
    const p = globe.worldToLocal(hit.point.clone()).normalize();
    const lat = Math.asin(p.y) / D2R, lon = Math.atan2(p.x, p.z) / D2R;
    for (const h of hotB) if (inBox(h.b, lon, lat) && d3.geoContains(h.f, [lon, lat])) return h.f.id;
    return null;
  }
  let hoverIso = null;
  function setHover(iso) {
    if (iso === hoverIso) return;
    hoverIso = iso;
    M.forEach((m, i) => { hoverAttr.array[i] = m.iso === iso ? 1 : 0; });
    hoverAttr.needsUpdate = true;
    const hi = arcGeo.getAttribute('aHi');
    for (let k = 0; k < arcOwners.length; k++) { const on = iso && arcOwners[k].includes(iso) ? 1 : 0; for (let j = 0; j < 128; j++) hi.array[k * 128 + j] = on; }
    hi.needsUpdate = true;
    arcUni.uHover.value = iso && arcOwners.some((a) => a.includes(iso)) ? 1 : 0;
    canvas.style.cursor = iso ? 'pointer' : dragging ? 'grabbing' : 'grab';
  }

  /* ---------- pointer controls ---------- */
  const ptrs = new Map();
  let downX = 0, downY = 0, lastX = 0, lastY = 0, moved = 0, pinch0 = 0, zoom0 = 1, hoverQueued = null;
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2 && innerWidth >= 768) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); zoom0 = zoomTo; }
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    dragging = true; moved = 0; downX = lastX = e.clientX; downY = lastY = e.clientY; vYaw = vPitch = 0;
    o.onDragStart && o.onDragStart();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dragging) {
      if (ptrs.size === 2 && pinch0) { const [a, b] = [...ptrs.values()]; setZoom(zoom0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch0, true); return; }
      const dx = e.clientX - lastX, dy = e.clientY - lastY; lastX = e.clientX; lastY = e.clientY;
      moved = Math.max(moved, Math.hypot(e.clientX - downX, e.clientY - downY));
      const k = 1 / Math.max(120, R);
      vYaw = dx * k; vPitch = dy * k;
      yaw += vYaw; pitch = Math.max(-60 * D2R, Math.min(60 * D2R, pitch + vPitch));
      if (moved > 6) { setHover(null); o.onHover && o.onHover(null); }
      return;
    }
    if (e.pointerType !== 'mouse') return;
    hovering = true;
    if (!hoverQueued) hoverQueued = requestAnimationFrame(() => {
      hoverQueued = null;
      const iso = pick(e.clientX, e.clientY, false);
      setHover(iso);
      o.onHover && o.onHover(iso, e.clientX, e.clientY, 'mouse');
    });
  });
  const end = (e) => {
    const wasDrag = dragging; ptrs.delete(e.pointerId);
    if (ptrs.size) return;
    dragging = false; pinch0 = 0; idleUntil = performance.now() + 4000;
    if (wasDrag && moved < 6 && e.type === 'pointerup') {
      const touch = e.pointerType !== 'mouse', iso = pick(e.clientX, e.clientY, touch);
      if (touch) { setHover(iso); o.onTap && o.onTap(iso, e.clientX, e.clientY); }
      else if (iso) o.onClick && o.onClick(iso);
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); dragging = false; pinch0 = 0; idleUntil = performance.now() + 4000; });
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hovering = false; idleUntil = performance.now() + 4000; if (!dragging) { setHover(null); o.onHover && o.onHover(null); } } });
  canvas.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom(zoomTo * (e.deltaY < 0 ? 1.08 : 1 / 1.08), true); }
    else o.onWheelHint && o.onWheelHint();
  }, { passive: false });

  function setZoom(z, instant) {
    z = Math.max(0.75, Math.min(1.45, z));
    zoomFrom = zoom; zoomTo = z; zoomT0 = instant ? 0 : performance.now();
    if (instant) { zoom = z; layout(); }
  }

  /* ---------- loop, visibility and quality ladder ---------- */
  let raf = 0, last = performance.now(), first = true, t0 = performance.now(), dead = false;
  let qSum = 0, qN = 0, qStart = performance.now() + 2000, qStep = 0;
  const running = () => active && inView && !document.hidden;
  function frame(now) {
    raf = 0;
    if (dead || !running()) return;
    const dt = Math.min(0.05, (now - last) / 1000), fdt = now - last; last = now;
    // zoom easing (200ms)
    if (zoomT0) { const k = Math.min(1, (now - zoomT0) / 200), e = 1 - Math.pow(1 - k, 3); zoom = zoomFrom + (zoomTo - zoomFrom) * e; layout(); if (k >= 1) zoomT0 = 0; }
    if (!dragging) {
      if (Math.abs(vYaw) > 1e-5 || Math.abs(vPitch) > 1e-5) { yaw += vYaw; pitch = Math.max(-60 * D2R, Math.min(60 * D2R, pitch + vPitch)); vYaw *= 0.92; vPitch *= 0.92; }
      else if (!paused && !hovering && now > idleUntil) yaw += 0.045 * dt;
    }
    globe.rotation.set(pitch, yaw, 0);
    const time = (now - t0) / 1000;
    arcUni.uTime.value = time; mkUni.uTime.value = time;
    renderer.render(scene, camera);
    if (first) { first = false; canvas.style.opacity = '1'; o.onReady && o.onReady(); }
    // adaptive quality: average frame time over 2s windows
    if (now > qStart) { qSum += fdt; qN++; if (now - qStart > 2000) { const avg = qSum / qN; qSum = qN = 0; qStart = now; if (avg > 20) degrade(); } }
    if (!dead) raf = requestAnimationFrame(frame);
  }
  function degrade() {
    qStep++;
    if (qStep === 1) { renderer.setPixelRatio(1); dotUni.uDpr.value = 1; layout(); }
    else if (qStep === 2) { setDots(2); if (stars) { scene.remove(stars); stars = null; } }
    else if (qStep === 3) { arcUni.uStatic.value = 1; mkUni.uStatic.value = 1; }
    else { dead = true; stop(); o.onTooSlow && o.onTooSlow(); }
  }
  const start = () => { if (!raf && !dead && running()) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
  const io = new IntersectionObserver((en) => { inView = en[0].isIntersecting; inView ? start() : stop(); });
  io.observe(canvas);
  const onVis = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVis);
  let rsT = 0;
  const ro = new ResizeObserver(() => { clearTimeout(rsT); rsT = setTimeout(() => { layout(); if (!raf) renderer.render(scene, camera); }, 100); });
  ro.observe(canvas.parentElement);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); o.onFail && o.onFail(new Error('WebGL context lost')); });
  start();

  return {
    zoom(dir) { setZoom(zoomTo * (dir > 0 ? 1.15 : 1 / 1.15)); },
    setPaused(p) { paused = !!p; if (!p) idleUntil = 0; },
    setActive(a) { active = !!a; a ? start() : stop(); },
    highlight(iso) { setHover(iso || null); },
    relayout() { layout(); },
    destroy() {
      dead = true; stop(); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', onVis);
      scene.traverse((n) => { if (n.geometry) n.geometry.dispose(); if (n.material) n.material.dispose(); });
      renderer.dispose(); canvas.remove();
    },
  };
}
