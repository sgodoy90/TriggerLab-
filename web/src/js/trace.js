// SPDX-License-Identifier: GPL-3.0-or-later
// Mide señales en una imagen o en una grabación y las convierte en un patrón. Sin DOM: se prueba con Node.
// La IA solo dice QUÉ es cada señal y DÓNDE está; los ángulos siempre salen de aquí.
import coreMod from '../../../src/core.js';
export const { Core, LIBRARY } = coreMod;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
export function pct(arr, q) {
  const step = Math.max(1, Math.floor(arr.length / 40000)), s = [];
  for (let i = 0; i < arr.length; i += step) if (Number.isFinite(arr[i])) s.push(arr[i]);
  s.sort((a, b) => a - b);
  return s.length ? s[clamp(Math.floor(q * s.length), 0, s.length - 1)] : 0;
}

/* ---------- imagen → señal 0..1 por columna ---------- */
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// color de la línea dentro del recuadro: el más presente que contrasta con el fondo, prefiriendo los saturados
export function lineColor(img, b) {
  const P = img.data, W = img.width, hist = new Map();
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
    const o = (y * W + x) * 4, k = ((P[o] >> 4) << 8) | ((P[o + 1] >> 4) << 4) | (P[o + 2] >> 4);
    const e = hist.get(k);
    if (e) { e.n++; e.r += P[o]; e.g += P[o + 1]; e.b += P[o + 2]; } else hist.set(k, { n: 1, r: P[o], g: P[o + 1], b: P[o + 2] });
  }
  const bins = [...hist.values()].map(e => ({ n: e.n, c: [e.r / e.n, e.g / e.n, e.b / e.n] })).sort((a, c) => c.n - a.n);
  const bg = bins[0].c; let best = null, bs = -1;
  for (const c of bins) {
    const dd = dist(c.c, bg); if (dd < 90) continue;
    const sat = (Math.max(...c.c) - Math.min(...c.c)) / 255, sc = c.n * (0.35 + sat) * Math.min(1, dd / 200);
    if (sc > bs) { bs = sc; best = c; }
  }
  return (best || bins[Math.min(1, bins.length - 1)]).c.map(Math.round);
}

export function extract(img, b, color, tol = 70) {
  const P = img.data, W = img.width, w = b.x1 - b.x0, hh = b.y1 - b.y0, t2 = tol * tol, sig = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let sum = 0, cnt = 0, mn = 1e9, mx = -1;
    for (let y = b.y0; y < b.y1; y++) {
      const o = (y * W + x + b.x0) * 4, dr = P[o] - color[0], dg = P[o + 1] - color[1], db = P[o + 2] - color[2];
      if (dr * dr + dg * dg + db * db <= t2) { sum += y; cnt++; if (y < mn) mn = y; if (y > mx) mx = y; }
    }
    sig[x] = !cnt || mx - mn > hh * 0.45 ? NaN : 1 - (sum / cnt - b.y0) / hh;   // columna de flanco o vacía
  }
  const seen = sig.reduce((n, v) => n + (Number.isFinite(v) ? 1 : 0), 0) / w;
  let last = NaN;
  for (let x = 0; x < w; x++) { if (Number.isFinite(sig[x])) last = sig[x]; else sig[x] = last; }
  const first = sig.find(Number.isFinite) ?? 0;
  for (let x = 0; x < w && !Number.isFinite(sig[x]); x++) sig[x] = first;
  return { sig, seen };
}

// Busca señales de color sin ayuda: agrupa por tono y pide que crucen casi todo el ancho.
export function findSignals(img) {
  const { data: P, width: W, height: H } = img, B = 12;
  const g = Array.from({ length: B }, () => ({ n: 0, r: 0, g: 0, b: 0, col: new Uint8Array(W), row: new Uint32Array(H) }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, r = P[o], gg = P[o + 1], b = P[o + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
    if (mx < 90 || (mx - mn) / mx < 0.45) continue;
    const d = mx - mn; let h = mx === r ? ((gg - b) / d + 6) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
    const e = g[Math.round(h / 6 * B) % B]; e.n++; e.r += r; e.g += gg; e.b += b; e.col[x] = 1; e.row[y]++;
  }
  const out = [];
  for (const e of g) {
    let c = 0; for (let x = 0; x < W; x++) c += e.col[x];
    if (c < W * 0.55 || e.n > W * H * 0.3) continue;
    let acc = 0, y0 = 0, y1 = H; for (let y = 0; y < H; y++) { acc += e.row[y]; if (acc < e.n * 0.01) y0 = y; if (acc < e.n * 0.99) y1 = y + 1; }
    let x0 = 0, x1 = W; while (x0 < W && !e.col[x0]) x0++; while (x1 > x0 && !e.col[x1 - 1]) x1--;
    if (y1 - y0 < 8) continue;
    const pad = Math.round((y1 - y0) * 0.08) + 3;
    out.push({ n: e.n, box: { x0, x1, y0: Math.max(0, y0 - pad), y1: Math.min(H, y1 + pad) }, color: [e.r, e.g, e.b].map(v => Math.round(v / e.n)) });
  }
  return out.sort((a, b) => b.n - a.n).slice(0, 3).sort((a, b) => a.box.y0 - b.box.y0);
}

/* ---------- señal → pulsos ---------- */
export function binarize(sig, { thr = 0.5, inv = false } = {}) {
  const lo = pct(sig, 0.03), hi = pct(sig, 0.97);
  // un pulso de leva angosto puede ocupar menos del 3 % del ciclo: si no hay excursión, mirar los extremos
  const a = hi - lo < 0.08 ? pct(sig, 0.002) : lo, z = hi - lo < 0.08 ? pct(sig, 0.998) : hi, span = z - a;
  const flat = span < 0.08, t = a + span * thr, hy = span * 0.08, bits = new Uint8Array(sig.length);
  let st = sig[0] > t ? 1 : 0;
  for (let i = 0; i < sig.length; i++) {
    if (st && sig[i] < t - hy) st = 0; else if (!st && sig[i] > t + hy) st = 1;
    bits[i] = flat ? 0 : st ^ (inv ? 1 : 0);
  }
  return { bits, flat };
}
export const rises = (bits, x0 = 0) => { const o = []; for (let i = 1; i < bits.length; i++) if (bits[i] && !bits[i - 1]) o.push(x0 + i); return o; };

export function pulsesDeg(bits, x0, a, b, C) {
  const lvl = x => bits[clamp(Math.floor(x - x0), 0, bits.length - 1)], res = [];
  let rise = null, firstFall = null; const L0 = lvl(a);
  const i0 = clamp(Math.floor(a - x0) + 1, 1, bits.length), i1 = clamp(Math.ceil(b - x0), 1, bits.length);
  for (let i = i0; i < i1; i++) {
    if (bits[i] === bits[i - 1]) continue;
    const deg = (x0 + i - a) / (b - a) * C; if (deg <= 0 || deg >= C) continue;
    if (bits[i]) rise = deg;
    else if (rise !== null) { res.push({ rise, fall: deg }); rise = null; }
    else if (firstFall === null) firstFall = deg;
  }
  if (rise !== null) res.push({ rise, fall: firstFall !== null ? firstFall + C : C });
  else if (L0 && firstFall !== null) res.unshift({ rise: 0, fall: firstFall });
  return res;
}

/* ---------- ¿dónde empieza y termina un ciclo? ---------- */
// Período de una secuencia de intervalos: el menor p con el que se repite todo lo visible.
function period(iv, tol) {
  for (let p = 1; p <= iv.length - 1; p++) {
    let ok = true, cmp = 0;
    for (let i = 0; i + p < iv.length; i++) { cmp++; if (Math.abs(iv[i] - iv[i + p]) > tol * Math.max(iv[i], iv[i + p])) { ok = false; break; } }
    if (ok && cmp >= Math.min(p, 3)) return p;
  }
  return 0;
}
export function findCycle(crank, cams, teethHint = 0) {
  const r = crank ? rises(crank.bits, crank.x0) : [], camR = cams.map(c => rises(c.bits, c.x0)).filter(x => x.length >= 2);
  if (r.length >= 4) {
    const iv = r.slice(1).map((x, i) => x - r[i]), m = median(iv.filter(v => v < 1.5 * [...iv].sort((a, b) => a - b)[Math.floor(iv.length * 0.35)]));
    const k = iv.map(v => Math.max(1, Math.round(v / m))), big = Math.max(...k);
    if (big >= 2) {
      // rueda con huecos: una vuelta = lo que tarda en repetirse la secuencia
      for (let p = 2; p < k.length; p++) {
        let ok = true; for (let i = 0; i + p < k.length; i++) if (k[i] !== k[i + p]) { ok = false; break; }
        if (!ok || !k.slice(0, p).some(v => v > 1)) continue;
        const g = k.slice(0, p).indexOf(Math.max(...k.slice(0, p))) + 1;      // primer diente después del hueco mayor
        const fit = q => (g + q < r.length ? g : q < r.length ? 0 : -1);      // si no alcanza desde ahí, desde el primer diente visible
        const two = cams.length ? fit(2 * p) : -1, one = fit(p);
        if (two >= 0) return { a: r[two] - 0.5, b: r[two + 2 * p] - 0.5, C: 720, how: 'Dos vueltas del cigüeñal: la secuencia de dientes se repite.' };
        if (one >= 0) return { a: r[one] - 0.5, b: r[one + p] - 0.5, C: 360, how: cams.length ? 'Solo se ve una vuelta completa: la leva puede quedar incompleta. Capture más tiempo.' : 'Una vuelta del cigüeñal: la secuencia de dientes se repite.' };
      }
      return { a: r[0] - 0.5, b: r.at(-1) - 0.5, C: 360, sure: false, how: 'No se ve una vuelta completa entre dos huecos. Ajuste las marcas a mano.' };
    }
  }
  if (camR.length) {
    const c = camR.sort((a, b) => a.length - b.length)[0], iv = c.slice(1).map((x, i) => x - c[i]), p = period(iv, 0.12) || (c.length === 2 ? 1 : 0);
    if (p && p < c.length) {
      let a = c[0], b = c[p];
      if (r.length) {   // dientes iguales: empezar justo en un diente para que la rueda caiga en la rejilla
        const near = x => r.reduce((q, v) => (Math.abs(v - x) < Math.abs(q - x) ? v : q), r[0]);
        const s = near(a), e = near(b); if (e > s && Math.abs((e - s) / (b - a) - 1) < 0.06) { a = s; b = e; }
      }
      return { a: a - 0.5, b: b - 0.5, C: 720, how: 'Un ciclo completo, medido entre dos repeticiones de la leva.' };
    }
  }
  if (r.length >= 3 && teethHint >= 2 && r.length > teethHint) return { a: r[0] - 0.5, b: r[teethHint] - 0.5, C: 360, sure: false, how: `Dientes iguales: se tomaron ${teethHint} por vuelta.` };
  return null;
}

/* ---------- pulsos → patrón ---------- */
// signals: [{role:'ckp'|'cmp1'|'cmp2', bits, x0, flat}]
export const CHANNELS = { ckp: [1, 4], cmp1: [2, 5], cmp2: [3, 6] };
export function toPattern(signals, a, b, C, snap = true) {
  const tr = signals.filter(s => !s.flat).map(s => ({ s, pulses: pulsesDeg(s.bits, s.x0, a, b, C) })).filter(x => x.pulses.length);
  if (!tr.length) return null;
  const ck = tr.find(x => x.s.role === 'ckp');
  const wheel = ck && ck.pulses.length >= 6 ? Core.detectWheel(ck.pulses.map(p => p.rise), C) : null;
  const use = snap && wheel && wheel.positions * 2 <= Core.MAX_STEPS;
  let opts = [], ideal = null;
  if (use) {
    ideal = Core.idealWheel(ck.pulses, C, wheel);
    for (let k = Math.floor(Core.MAX_STEPS / wheel.positions); k >= 2; k--) {
      const N = wheel.positions * k, rest = tr.filter(x => x !== ck);
      if (rest.every(x => Core.quantOK(x.pulses, N, C))) opts.push({ N, err: Math.max(0, ...rest.map(x => Core.edgeError(x.pulses, N, C))) });
    }
  } else opts = Core.candidates(tr.map(x => ({ pulses: x.pulses })), C);
  if (!opts.length) return null;
  const cost = o => o.err + 0.0015 * o.N * (C / 720), pick = opts.reduce((q, o) => (cost(o) < cost(q) ? o : q));
  const d = Core.rasterize(tr.map(x => ({ channels: CHANNELS[x.s.role], pulses: use && x === ck ? Core.wheelFromIdeal(ideal, wheel.positions, pick.N, C) : x.pulses })), pick.N, C);
  const p = { n: pick.N, d, cycle: C, err: pick.err };
  return { ...p, label: Core.wheelLabel(p).label };
}

/* ---------- grabaciones ---------- */
export function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sample = lines.slice(Math.min(lines.length - 1, 30), Math.min(lines.length, 60)).map(l => l.trim());
  let delim = ',';
  for (const d of ['\t', ';', ',', ' ']) { const c = sample.map(l => l.split(d).length); if (Math.min(...c) > 1 && Math.min(...c) === Math.max(...c)) { delim = d; break; } }
  const num = s => { s = s.trim(); if (delim === ';' || delim === '\t') s = s.replace(/,/g, '.'); return s === '' ? NaN : Number(s); };
  const rows = [], counts = {}; let header = null;
  const parsed = lines.map(l => { const f = l.split(delim), v = f.map(num); return { f, v, k: v.filter(Number.isFinite).length }; });
  parsed.forEach(r => { if (r.k) { const k = r.f.length; counts[k] = (counts[k] || 0) + 1; } });
  const nf = +(Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 0);
  if (!nf) throw new Error('El archivo no tiene columnas de números.');
  for (const r of parsed) {
    if (r.f.length === nf && r.k) rows.push(r.v);
    else if (!rows.length && r.f.length === nf) header = r.f.map(s => s.trim().replace(/^"|"$/g, ''));
  }
  const cols = [];
  for (let c = 0; c < nf; c++) {
    const vals = Float32Array.from(rows, r => r[c]); let ok = 0;
    for (const v of vals) if (Number.isFinite(v)) ok++;
    if (ok < rows.length * 0.9) continue;
    for (let i = 1; i < vals.length; i++) if (!Number.isFinite(vals[i])) vals[i] = vals[i - 1];
    cols.push({ name: header?.[c] || `Columna ${c + 1}`, vals });
  }
  if (cols.length > 1) { const v = cols[0].vals; let inc = true; for (let i = 1; i < Math.min(v.length, 5000); i++) if (v[i] < v[i - 1]) { inc = false; break; } if (inc && v[0] < v[v.length - 1]) cols.shift(); }
  if (!cols.length || rows.length < 20) throw new Error('No se encontraron columnas de señal.');
  return cols;
}
export function parseWAV(buf) {
  const dv = new DataView(buf), tag = o => String.fromCharCode(...[0, 1, 2, 3].map(i => dv.getUint8(o + i)));
  if (buf.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('No es un archivo WAV.');
  let o = 12, f = null, data = null;
  while (o + 8 <= dv.byteLength) {
    const id = tag(o), sz = dv.getUint32(o + 4, true);
    if (id === 'fmt ') f = { af: dv.getUint16(o + 8, true), ch: dv.getUint16(o + 10, true), bps: dv.getUint16(o + 22, true) };
    if (id === 'data') data = { o: o + 8, sz: Math.min(sz, dv.byteLength - o - 8) };
    o += 8 + sz + (sz & 1);
  }
  if (!f || !data) throw new Error('El WAV está incompleto.');
  const B = f.bps / 8, n = Math.floor(data.sz / (B * f.ch));
  return Array.from({ length: f.ch }, (_, c) => ({ name: `Canal ${c + 1}`, vals: Float32Array.from({ length: n }, (_, i) => {
    const p = data.o + (i * f.ch + c) * B;
    if (f.af === 3) return B === 4 ? dv.getFloat32(p, true) : dv.getFloat64(p, true);
    return B === 1 ? (dv.getUint8(p) - 128) / 128 : B === 2 ? dv.getInt16(p, true) / 32768 : B === 3 ? (dv.getUint8(p) | dv.getUint8(p + 1) << 8 | dv.getInt8(p + 2) << 16) / 8388608 : dv.getInt32(p, true) / 2147483648;
  }) }));
}
export function normalize(vals) { const lo = pct(vals, 0.01), hi = pct(vals, 0.99), s = hi - lo || 1; return Float32Array.from(vals, v => (v - lo) / s); }
// en una grabación, el cigüeñal es la columna con más flancos
export function assignRoles(list) {
  const n = list.map(s => rises(s.bits).length), order = list.map((_, i) => i).sort((a, b) => n[b] - n[a]);
  order.forEach((i, k) => (list[i].role = ['ckp', 'cmp1', 'cmp2'][k] || 'cmp2'));
  return list;
}

/* ---------- imagen de ejemplo (y de prueba): una pantalla de osciloscopio inventada ---------- */
export function sampleScope(W = 1200, H = 620) {
  const data = new Uint8ClampedArray(W * H * 4);
  const px = (x, y, c, a = 1) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const o = (y * W + x) * 4; for (let i = 0; i < 3; i++) data[o + i] = data[o + i] * (1 - a) + c[i] * a; };
  for (let i = 0; i < W * H; i++) data.set([9, 14, 20, 255], i * 4);
  for (let x = 0; x < W; x += 1) for (let y = 0; y < H; y++) if ((x % 100 === 50 && y % 6 < 2) || (y % 78 === 40 && x % 6 < 2)) px(x, y, [62, 74, 88]);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  const pitch = W / (2.55 * 36), off = 11;
  const ckp = x => { const t = (x + off) / pitch, i = Math.floor(t) % 36; return i >= 34 ? 0 : t % 1 < 0.5 ? 1 : 0; };
  const cam = x => { const t = ((x + off) / pitch) % 72; return t > 9 && t < 19 ? 1 : 0; };
  const plot = (f, yh, yl, c) => {
    let prev = null;
    for (let x = 0; x < W; x++) {
      const y = (f(x) ? yh : yl) + rnd() * 3;
      const [p, q] = prev === null ? [y, y] : [Math.min(prev, y), Math.max(prev, y)];
      for (let yy = p - 1.5; yy <= q + 1.5; yy++) px(x, yy, c);
      prev = y;
    }
  };
  plot(ckp, 96, 262, [255, 214, 30]); plot(cam, 372, 520, [40, 214, 232]);
  return { data, width: W, height: H };
}
