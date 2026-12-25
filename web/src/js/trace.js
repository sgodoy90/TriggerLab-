// SPDX-License-Identifier: GPL-3.0-or-later
// Mide señales en una imagen o en una grabación y las convierte en un patrón. Sin DOM: se prueba con Node.
// La IA solo dice QUÉ es cada señal y DÓNDE está; los ángulos siempre salen de aquí.
import coreMod from '../../../src/core.js';
import capMod from '../../../src/captura.js';
export const { Core, LIBRARY } = coreMod;
export const { clamp, pct, binarize, rises, pulsesDeg, mapa, parseMT4, tramo, findCycle, normalize, assignRoles, parseCSV, parseWAV, readFile, rpmOf } = capMod.Captura;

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

/* ---------- pulsos → patrón ---------- */
// signals: [{role:'ckp'|'cmp1'|'cmp2', bits, x0, flat}]
export const CHANNELS = { ckp: [1, 4], cmp1: [2, 5], cmp2: [3, 6] };
export function toPattern(signals, a, b, C, snap = true) {
  const ref = signals.find(s => s.role === 'ckp' && !s.flat), f = ref ? mapa(rises(ref.bits, ref.x0), a, b, C) : null;
  const tr = signals.filter(s => !s.flat).map(s => ({ s, pulses: pulsesDeg(s.bits, s.x0, a, b, C, f) })).filter(x => x.pulses.length);
  if (!tr.length) return null;
  const ck = tr.find(x => x.s.role === 'ckp');
  const wheel = ck && ck.pulses.length >= 6 ? Core.detectWheel(ck.pulses.map(p => p.rise), C) : null;
  const use = snap && wheel && wheel.positions * 2 <= Core.MAX_STEPS;
  let opts = [], ideal = null;
  if (use) {
    ideal = Core.idealWheel(ck.pulses, C, wheel, ck.s.cuad);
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
