// SPDX-License-Identifier: GPL-3.0-or-later
// La portada: ruedas fónicas de acero que giran frente a sus sensores. La señal de abajo se calcula de los dientes
// que están ahí: si se quita uno, falta en la señal, cambia el nombre de la rueda y así se abre en el Studio.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Core } from './trace.js';
import { $, $$, h, studioURL } from './common.js';
import { crearEquipo } from './equipo.js';

const TAU = Math.PI * 2, rad = d => d * Math.PI / 180;
export const PRESETS = [
  { id: '60-2', n: 60, gaps: [58, 59], cam: [{ start: 66, width: 180 }] },
  { id: '36-1', n: 36, gaps: [35], cam: [{ start: 60, width: 180 }] },
  { id: '36-2-2-2', n: 36, gaps: [16, 17, 28, 29, 34, 35], cam: [{ start: 60, width: 60 }, { start: 300, width: 30 }] },
  { id: 'Toyota 4+1', n: 4, gaps: [], rot: 720, cam: [{ start: 127.5, width: 15 }] },
  { id: 'Honda 24+4', n: 24, gaps: [], rot: 720, cam: [0, 180, 360, 540].map(s => ({ start: s, width: 15 })) },
];
const st = { n: 36, gaps: new Set([35]), rot: 360, cam: [], theta: 0, vel: 0, rpm: 60, drag: null, table: null, pat: null };
const BINS = 2880;   // 0,25° por casilla en 720°

function teeth() { const p = st.rot / st.n, o = []; for (let k = 0; k < st.n * 720 / st.rot; k++) if (!st.gaps.has(k % st.n)) o.push(k * p); return o; }
function rebuildSignal() {
  // sensor inductivo: el voltaje es la derivada del hierro que pasa: sube al llegar el diente y baja al irse
  const t = new Float32Array(BINS), w = st.rot / st.n * 0.25, s = Math.min(w * 0.62, 7);
  for (const a of teeth()) for (let i = -Math.ceil((w + 4 * s) * 4); i <= (w + 4 * s) * 4; i++) {
    const x = i / 4, v = Math.exp(-(((x + w) / s) ** 2)) - Math.exp(-(((x - w) / s) ** 2));
    t[(((Math.round((a + w) * 4) + i) % BINS) + BINS) % BINS] += v;
  }
  st.table = t;
  const crank = { on: true, teeth: st.n, missing: 0, rot: st.rot, duty: 50, phase: 0, channels: [1, 4], gaps: [...st.gaps] };
  try { const g = Core.generate({ cycle: 720, crank, cam: { on: true, pulses: st.cam, channels: [2, 5] } }); st.pat = { n: g.n, d: g.d, cycle: 720 }; } catch { st.pat = null; }
  const real = st.n - st.gaps.size;
  $('#hName').textContent = st.gaps.size ? groups() : `${st.n} dientes`;
  $('#hTeeth').textContent = st.rot === 720 ? 'en el eje del distribuidor' : `${real} ${real === 1 ? 'diente' : 'dientes'} de ${st.n} posiciones`;
  if (st.pat) $('#hOpen').href = studioURL({ ...st.pat, nombre: $('#hName').textContent });
}
// 36-2-2-2 y no «36-6»: los huecos se nombran por grupos, como en el taller
function groups() {
  const g = [...st.gaps].sort((a, b) => a - b), out = [];
  if (g.length >= st.n) return 'Sin dientes';
  let start = 0; while (st.gaps.has((start + st.n - 1) % st.n)) start = (start + st.n - 1) % st.n;
  for (let i = 0, run = 0; i <= st.n; i++) { if (i < st.n && st.gaps.has((start + i) % st.n)) run++; else if (run) { out.push(run); run = 0; } }
  return [st.n, ...out].join('-');
}
const crankAt = d => { d = ((d % st.rot) + st.rot) % st.rot; const p = st.rot / st.n, k = Math.floor(d / p); return !st.gaps.has(k) && d - k * p < p / 2; };
const camAt = d => { d = ((d % 720) + 720) % 720; return st.cam.some(p => (d >= p.start && d < p.start + p.width) || d + 720 < p.start + p.width); };

/* ---- señal: lo nuevo sale del sensor (izquierda) y viaja a la derecha ---- */
const graf = () => document.documentElement.dataset.tema === 'grafito';
let cv, cx, cw = 0, chh = 0, dpr = 1;
function sizeStrip() { const r = cv.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); cw = r.width; chh = r.height; cv.width = cw * dpr; cv.height = chh * dpr; }
function drawStrip() {
  const span = cw < 700 ? 420 : 800, k = span / cw, amp = Math.min(1, 0.34 + Math.abs(st.vel) / 900);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, cw, chh);
  const mid = chh * 0.36, A = chh * 0.27 * amp, y1 = chh * 0.76, y0 = chh * 0.93;
  cx.strokeStyle = 'rgba(255,255,255,.14)'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(0, mid + .5); cx.lineTo(cw, mid + .5); cx.stroke();
  cx.lineJoin = 'round'; cx.lineWidth = 2.4; cx.strokeStyle = graf() ? '#ffb01f' : '#fff'; cx.beginPath();
  for (let x = 0; x <= cw; x += 0.5) { const d = (((st.theta - x * k) % 720) + 720) % 720; cx.lineTo(x, mid - st.table[Math.floor(d * 4) % BINS] * A); }
  cx.stroke();
  cx.strokeStyle = graf() ? '#3fd0e0' : '#ff4a3d'; cx.beginPath();
  for (let x = 0; x <= cw; x += 1) cx.lineTo(x, camAt(st.theta - x * k) ? y1 : y0);
  cx.stroke();
}

/* ---- ruedas ---- */
function gearShape(n, gaps, r0, r1, duty, holes) {
  const s = new THREE.Shape(), p = TAU / n;
  let first = true; const at = (r, a) => { const x = Math.cos(a) * r, y = Math.sin(a) * r; first ? s.moveTo(x, y) : s.lineTo(x, y); first = false; };
  for (let k = 0; k < n; k++) {
    const a = k * p, w = p * duty, e = Math.min(w * 0.14, 0.02);
    if (!gaps.has(k)) { at(r0, a); at(r1, a + e); const m = Math.max(2, Math.ceil(w / 0.05)); for (let i = 1; i < m; i++) at(r1, a + e + (w - 2 * e) * i / m); at(r1, a + w - e); at(r0, a + w); }
    else at(r0, a);
    const m = Math.max(2, Math.ceil(p / 0.05)); for (let i = 1; i < m; i++) { const t = a + p * i / m; if (gaps.has(k) || t > a + w + 1e-4) at(r0, t); }
  }
  for (const c of holes) { const q = new THREE.Path(); q.absarc(c[0], c[1], c[2], 0, TAU, true); s.holes.push(q); }
  return s;
}
const ring = (k, r, rad0, off = 0) => Array.from({ length: k }, (_, i) => [Math.cos(i / k * TAU + off) * r, Math.sin(i / k * TAU + off) * r, rad0]);
function turned() {   // marcas de torno: círculos finos en la rugosidad
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#777'; g.fillRect(0, 0, 1024, 1024);
  let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 2; i < 720; i += 2.6) { const v = 78 + r() * 80 | 0; g.strokeStyle = `rgba(${v},${v},${v},.75)`; g.lineWidth = 1.6 + r() * 2; g.beginPath(); g.arc(512, 512, i, 0, TAU); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.repeat.set(1 / 5.2, 1 / 5.2); t.offset.set(.5, .5); t.anisotropy = 8; return t;
}

export function startHero() {
  cv = $('#hStrip'); cx = cv.getContext('2d'); sizeStrip();
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const host = $('#hStage');
  let gl = null;
  try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch { host.classList.add('nogl'); }
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 0.1, 60);
  let crank, cams, mat, matCam, group = new THREE.Group(), plate, eq = null;
  if (gl) {
    gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.0; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
    host.append(gl.domElement);
    const pm = new THREE.PMREMGenerator(gl); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.62;
    const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(-4, 6, 7); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 7; key.shadow.bias = -0.0004;
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 }); scene.add(key, key.target); group.key = key;
    const rim = new THREE.DirectionalLight(0xff3a28, 2.4); rim.position.set(6, -5, 2); scene.add(rim);   // el fondo, reflejado
    const tint = () => { rim.color.set(graf() ? 0xbfd0dd : 0xff3a28); rim.intensity = graf() ? 0.9 : 2.4; }; tint(); addEventListener('tema', tint);
    const tex = turned();
    mat = new THREE.MeshStandardMaterial({ color: 0xaab0b5, metalness: 1, roughness: 0.78, roughnessMap: tex, bumpMap: tex, bumpScale: 0.12 });
    matCam = new THREE.MeshStandardMaterial({ color: 0x4a4f55, metalness: 0.9, roughness: 0.42 });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.34 })); wall.position.z = -1.15; wall.receiveShadow = true; scene.add(wall);
    scene.add(group);
    const mk = m => { const o = new THREE.Mesh(new THREE.BufferGeometry(), m); o.castShadow = o.receiveShadow = true; return o; };
    crank = mk(mat); cams = mk(matCam); plate = new THREE.Group(); plate.add(crank); group.add(plate, cams);
    // tornillo central y marca de pintura en el diente 0
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(.27, .27, .3, 6), matCam); bolt.rotation.x = Math.PI / 2; bolt.position.z = .28; bolt.castShadow = true; plate.add(bolt);
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(.3, .05), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8 })); mark.position.set(1.98, .055, .19); plate.add(mark);
    // sensores: cuerpo negro, punta de acero
    const sensor = pts => { const g = new THREE.Group(), blk = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: .5, metalness: .1 }), stl = new THREE.MeshStandardMaterial({ color: 0xdde1e4, metalness: 1, roughness: .3 });
      const a = (r, l, x, m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 40), m); c.rotation.z = Math.PI / 2; c.position.x = x; c.castShadow = true; g.add(c); };
      a(.13, .22, -.11, stl); a(.2, .75, -.58, blk); a(.27, .16, -.62, blk); a(.24, .5, -1.15, blk);
      const cur = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)));
      const c = new THREE.Mesh(new THREE.TubeGeometry(cur, 60, .075, 12), blk); c.castShadow = true; g.add(c); return g; };
    group.sensor = sensor([[-1.4, 0], [-1.85, -.1], [-2.15, -.9], [-1.7, -2.2], [-1.9, -3.6], [-1.6, -7]]); group.sensor2 = sensor([[-1.4, 0], [-2, 0], [-3.4, -.3], [-7, 0]]); group.add(group.sensor, group.sensor2);
  }
  if (gl) { eq = crearEquipo(); scene.add(eq.grupo); }
  const SENS = Math.PI, R = 2.6, CAMPOS = [2.35, 2.35], RC = 1.5;   // sensores a la izquierda de cada rueda
  function rebuild() {
    rebuildSignal();
    if (!gl) return;
    crank.geometry.dispose(); cams.geometry.dispose();
    const r0 = st.n > 30 ? R * .915 : R * .87;
    crank.geometry = new THREE.ExtrudeGeometry(gearShape(st.n, st.gaps, r0, R, .5, [[0, 0, .2], ...ring(6, 1.32, .3, .52), ...ring(6, .72, .1)]), { depth: .3, bevelEnabled: true, bevelThickness: .018, bevelSize: .014, bevelSegments: 2, curveSegments: 40 });
    crank.geometry.translate(0, 0, -.15);
    // leva: el sector ancho ocupa los grados de su pulso
    const s = new THREE.Shape(), N = 720; for (let i = 0; i < N; i++) { const r = camAt(i) ? RC : RC * .8, a = i / N * TAU; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(r, 0); }
    for (const c of [[0, 0, .16], ...ring(3, .72, .24)]) { const q = new THREE.Path(); q.absarc(c[0], c[1], c[2], 0, TAU, true); s.holes.push(q); }
    cams.geometry = new THREE.ExtrudeGeometry(s, { depth: .22, bevelEnabled: true, bevelThickness: .015, bevelSize: .012, bevelSegments: 2, curveSegments: 30 });
    group.sensor.position.set(-R - .07, 0, 0); group.sensor2.position.set(CAMPOS[0] - RC - .07, CAMPOS[1], -.75); group.sensor2.rotation.z = -1.0;
    const q = group.sensor2, a = Math.PI - .95; q.position.set(CAMPOS[0] + Math.cos(a) * (RC + .07), CAMPOS[1] + Math.sin(a) * (RC + .07), -.75); q.rotation.z = -.95;
    cams.position.set(CAMPOS[0], CAMPOS[1], -.86);
  }
  const SENS2 = Math.PI - .95;
  function layout() {
    sizeStrip(); if (!gl) return;
    const w = host.clientWidth, hh = host.clientHeight; if (!w) return;
    gl.setPixelRatio(Math.min(2, devicePixelRatio || 1)); gl.setSize(w, hh, false);
    cam.aspect = w / hh; const wide = w / hh > 1.15;
    cam.position.set(0, 0, wide ? 15.2 : 15.2 * Math.max(1, .82 / cam.aspect)); cam.lookAt(0, 0, 0);
    // en pantallas anchas la rueda se corre a la derecha y sale por abajo; en el teléfono va arriba del texto
    const halfW = Math.tan(rad(13)) * cam.position.z * cam.aspect;
    group.position.set(wide ? Math.min(halfW - 2.9, halfW * .5) : .3, wide ? -.4 : -.1, 0); group.rotation.set(-.2, wide ? -.42 : -.3, .02); group.scale.setScalar(wide ? 1.06 : .93);
    // el equipo va delante de las ruedas, abajo a la derecha
    const zE = 1.9, kE = wide ? .8 : .72, hE = halfW * (cam.position.z - zE) / cam.position.z;   // medio ancho visible a esa profundidad
    eq.grupo.position.set(Math.min(hE - 2.02 * kE - (wide ? .42 : .1), group.position.x + 1.9), wide ? -1.36 : -1.5, zE); eq.grupo.rotation.set(-.2, wide ? -.3 : -.24, .03); eq.grupo.scale.setScalar(kE);
    const L = group.key; L.target.position.copy(group.position); L.position.set(group.position.x - 4, group.position.y + 6, 8);
    cam.updateProjectionMatrix();
  }
  // diente bajo el puntero
  const ray = new THREE.Raycaster(), m2 = new THREE.Vector2();
  function hit(e) {
    if (!gl) return null; const r = gl.domElement.getBoundingClientRect();
    m2.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(m2, cam);
    const pl = new THREE.Plane(), nrm = new THREE.Vector3(0, 0, 1).applyQuaternion(group.getWorldQuaternion(new THREE.Quaternion())); pl.setFromNormalAndCoplanarPoint(nrm, group.getWorldPosition(new THREE.Vector3()));
    const p = ray.ray.intersectPlane(pl, new THREE.Vector3()); if (!p) return null;
    const l = plate.worldToLocal(p.clone()), g = group.worldToLocal(p.clone()), rr = Math.hypot(l.x, l.y);
    return { r: rr, ang: Math.atan2(g.y, g.x), tooth: Math.floor((((Math.atan2(l.y, l.x) / TAU) * st.n % st.n) + st.n) % st.n) };
  }
  const enEquipo = e => { if (!eq) return null; const r = gl.domElement.getBoundingClientRect(); m2.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(m2, cam); const o = ray.intersectObject(eq.grupo, true)[0]; return o ? o.object : null; };
  const orden = a => { const i = PRESETS.findIndex(p => p.id === actual), n = PRESETS.length;
    if (a === 'der' || a === 'ok') pick(PRESETS[(i + 1) % n]); else if (a === 'izq') pick(PRESETS[(i < 0 ? n - 1 : i + n - 1) % n]); else { sl.value = Math.max(0, Math.min(240, +sl.value + (a === 'mas' ? 10 : -10))); show(); } };
  host.addEventListener('pointerdown', e => { const m = enEquipo(e); if (m) { if (m.userData.act) { eq.pulsar(m); orden(m.userData.act); } return; } const q = hit(e); if (!q || q.r > R * 1.12) return; host.setPointerCapture(e.pointerId); st.drag = { last: q.ang, moved: 0, q, v: 0, t: performance.now() }; });
  host.addEventListener('pointermove', e => {
    const m = st.drag ? null : enEquipo(e); if (m) { host.style.cursor = m.userData.act ? 'pointer' : ''; return; }
    const q = hit(e); if (!st.drag) { host.style.cursor = q && q.r < R * 1.06 ? (q.r > R * .86 ? 'pointer' : 'grab') : ''; return; }
    if (!q) return; let da = q.ang - st.drag.last; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
    st.drag.last = q.ang; st.drag.moved += Math.abs(da); const d = -da / TAU * st.rot, now = performance.now(); st.theta += d; st.drag.v = d / Math.max(8, now - st.drag.t) * 1000; st.drag.t = now; host.style.cursor = 'grabbing';
  });
  const up = () => { const d = st.drag; st.drag = null; if (!d) return; if (d.moved < .02 && d.q.r > R * .84) toggle(d.q.tooth); else st.vel = Math.max(-2500, Math.min(2500, d.v)); };
  host.addEventListener('pointerup', up); host.addEventListener('pointercancel', () => (st.drag = null));
  let actual = null;
  function toggle(k) { actual = null; st.gaps.has(k) ? st.gaps.delete(k) : st.gaps.add(k); $$('#hPre button').forEach(b => b.setAttribute('aria-pressed', 'false')); rebuild(); }
  $('#hKnock').onclick = () => { const l = [...Array(st.n).keys()].filter(k => !st.gaps.has(k)); if (l.length > 1) toggle(l[Math.floor(Math.random() * l.length)]); };

  const pick = p => { actual = p.id; Object.assign(st, { n: p.n, gaps: new Set(p.gaps), rot: p.rot || 360, cam: p.cam }); $$('#hPre button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === p.id))); rebuild(); };
  $('#hPre').append(...PRESETS.map(p => h('button', { 'data-id': p.id, onclick: () => pick(p) }, p.id)));
  const sl = $('#hRpm'), show = () => { st.rpm = +sl.value; $('#hRpmV').textContent = sl.value; };
  sl.oninput = show; if (still) sl.value = 0; show(); pick(PRESETS[1]); layout();
  new ResizeObserver(layout).observe(host);

  let on = true, last = 0, vis = true;
  new IntersectionObserver(e => { on = e[0].isIntersecting; if (on && vis) requestAnimationFrame(tick); }).observe($('#inicio .hero'));
  document.addEventListener('visibilitychange', () => { vis = !document.hidden; if (vis && on) requestAnimationFrame(tick); });
  let queued = false, tEq = 0;
  function tick(t) {
    if (queued) return; const dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
    if (!st.drag) { const want = st.rpm * 6; st.vel += (want - st.vel) * (1 - Math.exp(-dt * 1.6)); st.theta += st.vel * dt; } else st.vel = st.drag.v;
    st.theta = ((st.theta % 720) + 720) % 720;
    drawStrip();
    if (gl) { plate.rotation.z = SENS - rad(st.theta * 360 / st.rot); cams.rotation.z = SENS2 - rad(st.theta / 2); if (t - tEq > 45) { tEq = t; eq.dibujar($('#hName').textContent, st.rpm, st.theta, crankAt, camAt, st.n > 30 ? 5400 / st.n : 720); } gl.render(scene, cam); }
    if (on && vis) { queued = true; requestAnimationFrame(x => { queued = false; tick(x); }); }
  }
  requestAnimationFrame(tick);
  window.__hero = { st, hit, toggle, eq, cam, enEquipo };
}
