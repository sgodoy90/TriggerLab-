// SPDX-License-Identifier: GPL-3.0-or-later
import * as T from './trace.js';
import { $, h, api, ready, Srv, toast, human, wheelSVG, stripSVG, wheelName, studioURL, downloadYC } from './common.js';
import { publish } from './community.js';
const COL = { ckp: '#ffffff', cmp1: '#ff4a3d', cmp2: '#ffb3ab' }, ROLE = { ckp: 'Cigüeñal', cmp1: 'Leva', cmp2: 'Leva 2' };
const C = { src: null, sig: [], a: 0, b: 1, cyc: 720, how: '', ia: null, res: null, mode: '', drag: null, k: 1, nombre: '' };
const hint = t => ($('#cHint').textContent = t);

/* ---- entrada ---- */
async function openFile(l) {
  l = l?.name ? [l] : [...(l || [])]; const f = l[0]; if (!f) return;
  try {
    if (f.type.startsWith('image/')) {
      const bmp = await createImageBitmap(f).catch(() => { throw new Error('No se pudo abrir la imagen. Pruebe con JPG o PNG.'); });
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)), c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); await openImage(c, f.name);
    } else { hint('Leyendo el archivo…'); openRec(await T.readFile(l), f.name); }
  } catch (e) { toast(e.message); }
}
function start(name) { Object.assign(C, { ring: null, wheel: null, sig: [], ia: null, res: null, mode: '', how: '', nombre: '' }); C.file = name || ''; $('#drop').hidden = true; $('#cStage').hidden = $('#cTools').hidden = $('#cAdd').hidden = $('#cWheel').hidden = false; }
export async function openImage(c, name) {
  start(name); const px = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
  C.src = { kind: 'img', c, px, w: c.width, h: c.height }; $('#cAI').hidden = false; draw(); render();
  // ¿tiene pinta de osciloscopio? Señales de color que cruzan la imagen
  const found = T.leerImagen(px); if (found.length) { found.forEach(s => (s.sen = T.sensor(s) || 'dos')); C.sig = found; auto(); }
  const junto = found.length && T.finura(found) < (C.res ? 8 : 10);
  // ¿y si no? Puede ser la foto de una rueda: se busca la corona de dientes
  if (!found.length || !C.res) { hint('Buscando los dientes de una rueda…'); await new Promise(r => setTimeout(r, 60)); if (C.src?.px !== px) return; const q = T.buscarRueda(px); if (q && q.puntos > .72) { C.ring = q.e; count(q); await ready; $('#cAI').hidden = !Srv.ia; return; } }
  await ready;
  if (junto) { $('#cAI').hidden = !Srv.ia; return hint('Los dientes se ven muy juntos y el hueco se puede contar mal: haga zoom en el osciloscopio hasta ver dos o tres vueltas, o use el archivo.'); }
  if (Srv.ia) hint(found.length ? 'Se encontraron señales por su color. Si algo no cuadra, pídale a la IA que mire la imagen.' : 'Analice la imagen con la IA, o marque usted la señal con un recuadro.');
  else { $('#cAI').hidden = true; hint(found.length ? 'Se encontraron señales por su color. Si falta alguna, márquela con un recuadro.' : 'Marque la señal: arrastre un recuadro alrededor de ella, desde la parte alta hasta la baja.'); if (!found.length) mode('add'); }
}
// Foto de una rueda: se cuentan los dientes que cruza el círculo
function count(q = T.rueda(C.src.px, C.ring)) {
  if (!q) { hint('El círculo se sale de la imagen o no cruza dientes. Llévelo a la mitad de la altura de los dientes.'); return draw(); }
  const e = C.ring; fromWheel(q.posiciones, q.huecos, C.wheel?.cam || []); C.ring = e; C.dev = q.dev; draw();
  hint(q.dev < .12 ? `Se contaron ${q.posiciones - q.huecos.length} dientes y ${q.huecos.length} faltantes. Compruébelo con la rueda en la mano.` : 'El conteo no es parejo: ajuste el círculo para que pase por la mitad de los dientes en toda la vuelta.');
}
function ringMode() {
  if (C.src?.kind !== 'img') return toast('Hace falta la foto de una rueda.');
  hint('Buscando los dientes…'); setTimeout(() => { const q = T.buscarRueda(C.src.px); C.ring = q ? q.e : { x: C.src.w / 2, y: C.src.h / 2, rx: C.src.h * .35, ry: C.src.h * .35 }; count(q || undefined); }, 60);
}
function openRec(cols, name) {
  start(name); const len = cols[0].vals.length; C.src = { kind: 'rec', cols, dt: cols.dt, w: len, h: cols.length }; $('#cAI').hidden = $('#cAdd').hidden = $('#cWheel').hidden = true;
  const all = cols.map((c, i) => { const s = { col: i, name: c.name, x0: 0, x1: len, sig: T.normalize(c.vals), thr: .5, inv: false }; Object.assign(s, T.binarize(s.sig, s)); s.sen = T.sensor(s) || 'dos'; return s; });
  C.all = all; C.sig = T.assignRoles(all.filter(s => !s.flat).sort((a, b) => T.rises(b.bits).length - T.rises(a.bits).length).slice(0, 3));
  hint(`${cols.length} ${cols.length === 1 ? 'señal' : 'señales'} y ${len.toLocaleString('es')} muestras. ${cols.nota || 'Un archivo es más exacto que una foto: aquí no hace falta la IA.'}`); auto();
}
function make(box, color, role) {
  const s = { box, x0: box.x0, x1: box.x1, role: role || ['ckp', 'cmp1', 'cmp2'].find(r => !C.sig.some(x => x.role === r)) || 'cmp2', thr: .5, inv: false };
  s.color = color || T.lineColor(C.src.px, box); const e = T.extract(C.src.px, box, s.color); s.sig = e.sig; s.seen = e.seen; Object.assign(s, T.binarize(s.sig, s)); s.sen = T.sensor(s) || 'dos'; return s;
}

/* ---- IA: dice qué es y dónde está ---- */
async function analyze() {
  const s = C.src; if (s?.kind !== 'img') return;
  const btn = $('#cAI'); btn.disabled = true; $('#cScan').hidden = false; hint('La IA está mirando la imagen…');
  try {
    const k = Math.min(1, 1568 / Math.max(s.w, s.h)), c = h('canvas', { width: Math.round(s.w * k), height: Math.round(s.h * k) }); c.getContext('2d').drawImage(s.c, 0, 0, c.width, c.height);
    const r = await api('analizar', { method: 'POST', body: JSON.stringify({ imagen: c.toDataURL('image/jpeg', .88).split(',')[1], humano: await human() }) });
    if (C.src !== s) return; applyAI(r.lectura); if (r.quedan != null) $('#cAI').title = `Le quedan ${r.quedan} análisis hoy`;
  } catch (e) { hint(e.message + ' Mientras tanto puede marcar la señal a mano.'); } finally { btn.disabled = false; $('#cScan').hidden = true; }
}
export function applyAI(L) {
  C.ia = L; if (L.nombre) C.nombre = L.nombre;
  if (L.tipo === 'otro') { hint(L.resumen || 'La imagen no parece una señal ni una rueda.'); return render(); }
  if (L.tipo === 'rueda' && L.rueda) { fromWheel(L.rueda.posiciones, L.rueda.huecos, []); hint(L.resumen); return; }
  const s = C.src, q = (v, m) => T.clamp(Math.round(v / 1000 * m), 0, m);
  C.sig = [];
  for (const x of L.senales) {
    const b = { x0: q(x.x0, s.w), x1: q(x.x1, s.w), y0: q(x.y0, s.h), y1: q(x.y1, s.h) }; if (b.x1 - b.x0 < 30 || b.y1 - b.y0 < 8) continue;
    const role = { ckp: 'ckp', cmp: C.sig.some(z => z.role === 'cmp1') ? 'cmp2' : 'cmp1' }[x.rol]; if (!role || C.sig.some(z => z.role === role)) continue;
    C.sig.push(make(b, null, role));
  }
  hint(L.resumen); auto();
}
// Una rueda descrita por sus dientes (foto de la rueda)
function fromWheel(n, gaps, cam) {
  n = T.clamp(n | 0, 2, 120); gaps = [...new Set(gaps)].filter(g => g >= 0 && g < n); C.wheel = { n, gaps, cam }; C.sig = [];
  try {
    const C0 = cam.length ? 720 : 360, g = T.Core.generate({ cycle: C0, crank: { on: true, teeth: n, missing: 0, gaps, rot: 360, duty: 50, phase: 0, channels: [1, 4] }, cam: { on: cam.length > 0, pulses: cam, channels: [2, 5] } });
    C.res = { n: g.n, d: g.d, cycle: C0, err: g.err }; C.res.label = wheelName(C.res);
  } catch (e) { C.res = null; toast(e.message); }
  draw(); render();
}

// La misma rueda vista del otro lado. El último hueco sigue siendo el más grande.
function voltear(n, gaps) {
  const s = new Set(gaps.map(g => n - 1 - g)); let best = [0, 0]; for (let i = 0; i < n; i++) if (s.has(i) && !s.has((i + n - 1) % n)) { let k = 0; while (s.has((i + k) % n) && k < n) k++; if (k > best[1]) best = [i, k]; }
  const r = best[0] + best[1]; return [...s].map(g => (g - r + 2 * n) % n).sort((a, b) => a - b);
}

/* ---- medir ---- */
function auto() {
  C.wheel = C.ring = null; const ck = C.sig.find(s => s.role === 'ckp'), ri = C.ia?.senales?.find(s => s.rol === 'ckp');
  const c = T.findCycle(ck, C.sig.filter(s => s.role !== 'ckp'), ri ? ri.dientes : 0);
  if (c) { C.a = c.a; C.b = c.b; C.cyc = c.C; C.how = c.how; } else if (C.sig[0]) { C.a = C.sig[0].x0; C.b = C.sig[0].x1; C.how = 'No se reconoció dónde empieza y termina un ciclo. Arrastre las dos marcas blancas.'; }
  measure();
}
function measure(live) { C.res = C.sig.length ? T.toPattern(C.sig, C.a, C.b, C.cyc) : null; draw(); if (!live) render(); else quick(); }

/* ---- dibujo ---- */
const LANE = 130;
function draw() {
  const cv = $('#cCanvas'), s = C.src; if (!s) return; const W = Math.max(300, cv.parentElement.clientWidth - 44), dpr = Math.min(2, devicePixelRatio || 1);
  const H = s.kind === 'img' ? W * s.h / s.w : s.h * LANE; C.k = W / s.w; cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const x = cv.getContext('2d'); x.scale(dpr, dpr); const X = v => v * C.k;
  if (s.kind === 'img') x.drawImage(s.c, 0, 0, W, H);
  else s.cols.forEach((c, i) => {
    const sg = C.all[i].sig, y = v => i * LANE + LANE - 22 - T.clamp(v, -.1, 1.1) * (LANE - 50); x.strokeStyle = '#8c9197'; x.lineWidth = 1; x.beginPath();
    for (let px = 0; px < W; px++) { let mn = 9, mx = -9; for (let k = Math.floor(px / C.k), e = Math.max(k + 1, Math.floor((px + 1) / C.k)); k < e && k < sg.length; k += Math.max(1, (e - Math.floor(px / C.k)) >> 6)) { mn = Math.min(mn, sg[k]); mx = Math.max(mx, sg[k]); } x.moveTo(px + .5, y(mn) + .5); x.lineTo(px + .5, y(mx) - .5); }
    x.stroke(); x.fillStyle = '#c9ccd0'; x.font = '14px Archivo,sans-serif'; x.fillText(c.name, 8, i * LANE + 16);
  });
  if (C.sig.length) { x.fillStyle = 'rgba(12,13,15,.58)'; x.fillRect(0, 0, X(C.a), H); x.fillRect(X(C.b), 0, W - X(C.b), H); }
  for (const g of C.sig) {
    const [y0, y1] = lane(g); x.strokeStyle = COL[g.role]; x.lineWidth = 2; x.setLineDash([2, 5]); x.strokeRect(X(g.x0), y0, X(g.x1) - X(g.x0), y1 - y0); x.setLineDash([]);
    x.lineWidth = T.clamp((g.x1 - g.x0) * C.k / (T.rises(g.bits).length + 1) / 6, .5, 2.5); x.beginPath(); let p = null; const st = Math.max(1, Math.floor(1 / C.k / 2)), hi = y0 + 4, lo = y1 - 4;
    for (let i = 0; i < g.bits.length; i += st) { const y = g.bits[i] ? hi : lo, px = X(g.x0 + i); if (p === null) x.moveTo(px, y); else if (y !== p) { x.lineTo(px, p); x.lineTo(px, y); } p = y; } x.lineTo(X(g.x1), p); x.stroke();
    x.font = '700 14px Archivo,sans-serif'; const t = ROLE[g.role], w = x.measureText(t).width + 14; x.fillStyle = COL[g.role]; x.fillRect(X(g.x0), Math.max(0, y0 - 20), w, 20); x.fillStyle = '#121315'; x.fillText(t, X(g.x0) + 7, Math.max(0, y0 - 20) + 15);
  }
  if (C.sig.length) [[C.a, '0°'], [C.b, C.cyc + '°']].forEach(([v, t]) => { x.fillStyle = '#fff'; x.fillRect(X(v) - 1.5, 0, 3, H); x.font = '700 14px Archivo,sans-serif'; const w = x.measureText(t).width + 16, l = T.clamp(X(v) - w / 2, 0, W - w); x.fillRect(l, H - 24, w, 24); x.fillStyle = '#121315'; x.fillText(t, l + 8, H - 7); });
  if (C.ring) { const e = C.ring; x.strokeStyle = '#ff3b30'; x.lineWidth = 3; x.beginPath(); x.ellipse(X(e.x), X(e.y), X(e.rx), X(e.ry), 0, 0, 7); x.stroke(); x.fillStyle = '#fff'; for (const [a, b] of [[e.x, e.y], [e.x + e.rx, e.y], [e.x, e.y + e.ry]]) { x.beginPath(); x.arc(X(a), X(b), 8, 0, 7); x.fill(); x.stroke(); } }
  if (C.drag?.kind === 'box') { const d = C.drag; x.strokeStyle = '#fff'; x.lineWidth = 2; x.strokeRect(d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0); }
}
const lane = g => (C.src.kind === 'img' ? [g.box.y0 * C.k, g.box.y1 * C.k] : [g.col * LANE + 24, (g.col + 1) * LANE - 18]);
const mode = m => { C.mode = m; $('#cAdd').classList.toggle('on', m === 'add'); $('#cCanvas').style.cursor = m === 'add' ? 'crosshair' : ''; };
function pointer() {
  const cv = $('#cCanvas'), at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const near = x => (C.sig.length ? (Math.abs(x - C.a * C.k) < 14 ? 'a' : Math.abs(x - C.b * C.k) < 14 ? 'b' : '') : '');
  const asa = (x, y) => { const e = C.ring, k = C.k; return !e ? '' : Math.hypot(x - e.x * k, y - e.y * k) < 26 ? 'ring' : Math.hypot(x - (e.x + e.rx) * k, y - e.y * k) < 26 ? 'rx' : Math.hypot(x - e.x * k, y - (e.y + e.ry) * k) < 26 ? 'ry' : ''; };
  cv.onpointerdown = e => { const [x, y] = at(e); if (asa(x, y)) C.drag = { kind: asa(x, y), w: C.ring.rx === C.ring.ry }; else if (C.mode === 'add' && C.src.kind === 'img') C.drag = { kind: 'box', x0: x, y0: y, x1: x, y1: y }; else if (near(x)) C.drag = { kind: near(x) }; if (C.drag) { cv.setPointerCapture(e.pointerId); e.preventDefault(); } };
  cv.onpointermove = e => { const [x, y] = at(e), d = C.drag; if (d && C.ring && /^r/.test(d.kind)) { const r = C.ring; if (d.kind === 'ring') { r.x = x / C.k; r.y = y / C.k; } else { const v = Math.max(20, d.kind === 'rx' ? x / C.k - r.x : y / C.k - r.y); if (d.w) r.rx = r.ry = v; else r[d.kind] = v; } return draw(); } if (!d) { if (C.ring) return void (cv.style.cursor = asa(x, y) ? 'move' : ''); if (C.mode !== 'add') cv.style.cursor = near(x) ? 'ew-resize' : ''; return; } if (d.kind === 'box') { d.x1 = x; d.y1 = y; return draw(); } const v = T.clamp(x / C.k, 0, C.src.w); if (d.kind === 'a') C.a = Math.min(v, C.b - 4); else C.b = Math.max(v, C.a + 4); C.how = 'Ciclo marcado a mano.'; measure(true); };
  cv.onpointerup = () => { const d = C.drag; C.drag = null; if (!d) return; if (/^r/.test(d.kind)) return count(); if (d.kind !== 'box') return measure(); const s = C.src, f = (v, m) => T.clamp(Math.round(v / C.k), 0, m), b = { x0: f(Math.min(d.x0, d.x1), s.w), x1: f(Math.max(d.x0, d.x1), s.w), y0: f(Math.min(d.y0, d.y1), s.h), y1: f(Math.max(d.y0, d.y1), s.h) }; if (b.x1 - b.x0 < 30 || b.y1 - b.y0 < 8) { draw(); return hint('El recuadro quedó muy pequeño. Encierre la señal completa.'); } mode(''); C.sig.push(make(b)); hint(''); auto(); };
}

/* ---- resultado ---- */
function quick() { const r = C.res, n = $('#rName'); if (!n) return render(); n.textContent = r ? r.label : 'Sin resultado'; $('#rW').replaceChildren(...(r ? [wheelSVG(r, 230), stripSVG(r, 28)] : [])); }
function wheelText(L) { return L.tipo === 'rueda' ? (L.rueda ? T.Core.wheelLabel({ ...C.res, cycle: 360 }).label : '') : (() => { const s = L.senales?.find(x => x.rol === 'ckp'); return s && s.dientes ? (s.faltantes ? `${s.dientes}-${s.faltantes}` : `${s.dientes} dientes iguales`) : ''; })(); }
function render() {
  const box = $('#cRes'), r = C.res, out = [];
  if (!C.src && !C.wheel) { box.replaceChildren(h('h2', {}, 'Cómo se mide'), h('ol', {}, h('li', {}, 'Se ubica cada señal en la imagen o en el archivo.'), h('li', {}, 'Se miden los flancos y se busca dónde se repite el ciclo.'), h('li', {}, 'Usted revisa la rueda, le pone nombre y la usa o la comparte.')), h('p', { class: 'small' }, 'Para que salga bien: que se vean dos vueltas completas del cigüeñal, y la pantalla de frente y sin reflejos.'), h('a', { class: 'lk', href: 'studio/index.html#rueda' }, 'No tengo captura: escribir la rueda')); return; }
  out.push(h('h2', { id: 'rName' }, r ? r.label : 'Sin resultado'));
  if (r) out.push(h('div', { id: 'rW', style: 'display:grid;justify-items:center;gap:14px' }, wheelSVG(r, 230), stripSVG(r, 28)));
  else out.push(h('p', { class: 'empty' }, C.sig.length ? 'No se distinguen altos y bajos. Marque la señal de nuevo o mueva las dos marcas blancas.' : 'Falta ubicar la señal en la imagen.'));
  if (C.ia && r && !C.wheel) { const w = wheelText(C.ia); if (w) { const same = r.label.startsWith(w.replace(' dientes iguales', '')); out.push(h('p', { class: 'agree' + (same ? '' : ' no') }, same ? `La IA leyó ${w} y la medición coincide.` : `La IA leyó ${w}, pero se midió ${r.label}. Revise los recuadros antes de usarlo.`)); } }
  if (C.wheel) {
    const w = C.wheel, re = () => fromWheel(+$('#wN').value, $('#wG').value.split(/[^\d]+/).filter(Boolean).map(x => x - 1), $('#wC').value.split(';').map(x => x.split(/[\s,]+/).filter(Boolean).map(Number)).filter(x => x.length === 2 && x.every(Number.isFinite) && x[1] > 0).map(([start, width]) => ({ start, width })));
    out.push(C.ia || C.ring ? h('p', { class: 'agree no' }, 'Una foto no dice hacia dónde gira la rueda ni dónde cae la leva. Cuente los dientes antes de usarla.') : null, C.ring && w.gaps.length > 1 ? h('button', { class: 'lk', onclick: () => { const e = C.ring; fromWheel(w.n, voltear(w.n, w.gaps), w.cam); C.ring = e; draw(); } }, 'Contar en el otro sentido de giro') : null, h('div', { class: 'two' }, h('label', { class: 'fld' }, 'Posiciones', h('input', { type: 'number', id: 'wN', min: 2, max: 120, value: w.n, onchange: re })), h('label', { class: 'fld' }, 'Dientes que faltan', h('input', { type: 'text', id: 'wG', value: w.gaps.map(g => g + 1).join(', '), onchange: re }))), h('label', { class: 'fld' }, 'Pulsos de leva', h('input', { type: 'text', id: 'wC', value: w.cam.map(c => `${c.start} ${c.width}`).join('; '), placeholder: '60 180', onchange: re }), h('small', {}, 'Inicio y ancho en grados de 720. Varios, separados por punto y coma.')));
  } else {
    if (C.how) out.push(h('p', { class: 'small' }, C.how + (r ? ` Error máximo de ${r.err.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}°.` : '') + (T.rpmOf(C.a, C.b, C.cyc, C.src.dt) > 20 ? ` Se grabó a unas ${Math.round(T.rpmOf(C.a, C.b, C.cyc, C.src.dt) / 10) * 10} rpm.` : '')));
    if (C.sig.length) out.push(h('div', {}, C.sig.map(s => h('div', { class: 'sig' }, h('i', { style: `background:${s.color ? `rgb(${s.color})` : '#8c9197'}` }), h('select', { 'aria-label': 'Qué señal es', onchange: e => { const o = C.sig.find(x => x.role === e.target.value); if (o) o.role = s.role; s.role = e.target.value; auto(); } }, Object.entries(ROLE).map(([v, t]) => h('option', { value: v, selected: s.role === v }, t))), h('select', { 'aria-label': 'Qué sensor es', title: 'Por qué salidas del YC600 sale esta señal', onchange: e => { s.sen = e.target.value; measure(); } }, [['hall', 'Hall'], ['vr', 'Inductivo'], ['dos', 'No sé: las dos salidas']].map(([v, t]) => h('option', { value: v, selected: s.sen === v }, t))), h('label', {}, h('input', { type: 'checkbox', checked: s.inv, onchange: e => { s.inv = e.target.checked; Object.assign(s, T.binarize(s.sig, s)); auto(); } }), 'Invertir'), h('button', { class: 'x', 'aria-label': 'Quitar señal', onclick: () => { C.sig = C.sig.filter(x => x !== s); auto(); } }, '✕')))),
      h('label', { class: 'fld' }, 'Entre las dos marcas hay', h('select', { id: 'cCyc', onchange: e => { C.cyc = +e.target.value; measure(); } }, [[360, '360°, una vuelta del cigüeñal'], [720, '720°, dos vueltas']].map(([v, t]) => h('option', { value: v, selected: C.cyc === v }, t)))));
  }
  if (r) {
    const P = () => ({ ...r, nombre: ($('#cName').value.trim() || r.label).slice(0, 40), ...(C.ia?.vehiculo ? { nota: '' } : {}) });
    out.push(h('label', { class: 'fld' }, 'Nombre', h('input', { type: 'text', id: 'cName', maxLength: 40, value: C.nombre, placeholder: r.label, oninput: e => { C.nombre = e.target.value; op.href = studioURL(P()); } })));
    const op = h('a', { class: 'btn big ink', href: studioURL({ ...r, nombre: C.nombre || r.label }) }, 'Abrir en el Studio');
    if (Srv.on) out.push(h('div', { class: 'acts' }, h('button', { class: 'btn big ink', onclick: () => publish(P(), photo()) }, 'Publicar y usar')), h('p', { class: 'small' }, 'Queda en la biblioteca con su nombre, y ahí mismo la abre en el Studio o la baja. Si le falta algo, ', h('a', { class: 'lk', href: op.href, onclick: e => { e.target.href = op.href; } }, 'corríjala antes en el Studio'), '.'));
    else out.push(h('div', { class: 'acts' }, op, h('button', { class: 'btn big', onclick: () => publish(P(), photo()) }, 'Publicar')), h('div', { class: 'acts', style: 'gap:4px 22px' }, h('button', { class: 'lk', onclick: () => downloadYC(P()) }, 'Descargar .yc')));
  }
  box.replaceChildren(...out.filter(Boolean));
}
// evidencia opcional: chica y vuelta a codificar, así no viajan los datos ocultos de la foto (ubicación, teléfono)
function photo() { const s = C.src; if (s?.kind !== 'img') return null; const k = Math.min(1, 900 / Math.max(s.w, s.h)), c = h('canvas', { width: Math.round(s.w * k), height: Math.round(s.h * k) }); c.getContext('2d').drawImage(s.c, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .72).split(',')[1]; }

export function sampleCanvas() { const s = T.sampleScope(), c = h('canvas', { width: s.width, height: s.height }); c.getContext('2d').putImageData(new ImageData(s.data, s.width, s.height), 0, 0); return c; }
export function initConvert() {
  $('#cFile').onchange = e => { openFile(e.target.files); e.target.value = ''; };
  $('#cSample').onclick = () => openImage(sampleCanvas(), 'ejemplo');
  $('#cAI').onclick = analyze; $('#cWheel').onclick = ringMode; $('#cAdd').onclick = () => { if (C.src?.kind !== 'img') return toast('En un archivo las señales ya vienen separadas.'); mode(C.mode ? '' : 'add'); hint(C.mode ? 'Arrastre un recuadro alrededor de una sola señal.' : ''); };
  $('#cNew').onclick = () => { Object.assign(C, { src: null, sig: [], res: null, ia: null, wheel: null, nombre: '' }); $('#drop').hidden = false; $('#cStage').hidden = $('#cTools').hidden = true; render(); };
  const b = $('#bench'); b.ondragover = e => { e.preventDefault(); b.classList.add('over'); }; b.ondragleave = () => b.classList.remove('over'); b.ondrop = e => { e.preventDefault(); b.classList.remove('over'); openFile(e.dataTransfer.files); };
  document.addEventListener('paste', e => { if ($('#convertir').hidden || $('#dlg').open) return; const f = [...(e.clipboardData?.files || [])][0]; if (f) { e.preventDefault(); openFile(f); } });
  pointer(); render(); new ResizeObserver(() => C.src && draw()).observe($('#cStage'));
  window.__conv = { C, applyAI, openFile };
}

/* ---- comparador de la portada: la misma captura de ejemplo y lo que se mide de ella ---- */
export function initCompare() {
  const s = T.sampleScope(), src = h('canvas', { width: s.width, height: s.height }); src.getContext('2d').putImageData(new ImageData(s.data, s.width, s.height), 0, 0);
  const sg = T.assignRoles(T.findSignals(s).map(f => { const { sig } = T.extract(s, f.box, f.color); return { box: f.box, x0: f.box.x0, ...T.binarize(sig) }; }));
  const cv = $('#cmpC'), r = $('#cmpR'); cv.width = innerWidth < 860 ? 640 : s.width; cv.height = s.height; const x = cv.getContext('2d');
  const paint = () => {
    const X = cv.width * r.value / 100; $('#cmpL').style.left = r.value + '%'; x.drawImage(src, 0, 0); x.save(); x.beginPath(); x.rect(X, 0, s.width, s.height); x.clip(); x.fillStyle = '#fff'; x.fillRect(0, 0, s.width, s.height);
    for (const g of sg) { const y0 = g.box.y0 + 6, y1 = g.box.y1 - 6; x.fillStyle = g.role === 'ckp' ? '#121315' : '#d9140f'; let a = -1; for (let i = 0; i <= g.bits.length; i++) { const b = i < g.bits.length && g.bits[i]; if (b && a < 0) a = i; if (!b && a >= 0) { x.fillRect(g.x0 + a, y0, i - a, y1 - y0); a = -1; } } x.fillRect(0, y1, s.width, 3); }
    x.restore();
  };
  r.oninput = paint; paint();
}
