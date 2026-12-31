// SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy
// Mide señales en una imagen o en una grabación y las convierte en un patrón. Sin DOM: se prueba con Node.
// La IA solo dice QUÉ es cada señal y DÓNDE está; los ángulos siempre salen de aquí.
import coreMod from '../../../src/core.js';
import capMod from '../../../src/captura.js';
export const { Core, LIBRARY } = coreMod;
export const { lineColor, extract, findSignals, leerImagen, graficos, finura, enderezar, rueda, buscarRueda, clamp, pct, sensor, binarize, rises, flancos, pulsesDeg, mapa, tramo, findCycle, normalize, assignRoles, elige, parseCSV, parseWAV, readFile, rpmOf } = capMod.Captura;

/* ---------- pulsos → patrón ---------- */
// signals: [{role:'ckp'|'cmp1'|'cmp2', bits, x0, flat, sen}]. Cada señal sale por la salida de su sensor; si no se sabe cuál es, por las dos
export const CHANNELS = { ckp: [1, 4], cmp1: [2, 5], cmp2: [3, 6] };
export const canales = s => { const [a, b] = CHANNELS[s.role]; return s.sen === 'hall' ? [a] : s.sen === 'vr' ? [b] : [a, b]; };
export function toPattern(signals, a, b, C, snap = true) {
  const ref = signals.find(s => s.role === 'ckp' && !s.flat), fl = ref && flancos(ref), f = ref ? mapa(fl.r, a, b, C) : null;
  const tr = signals.filter(s => !s.flat).map(s => ({ s, pulses: pulsesDeg(s.bits, s.x0, a, b, C, f) })).filter(x => x.pulses.length);
  if (!tr.length) return null;
  const ck = tr.find(x => x.s.role === 'ckp');
  const wheel = ck && ck.pulses.length >= 6 ? Core.detectWheel(ck.pulses.map(p => (fl.fin ? p.fall % C : p.rise)).sort((x, y) => x - y), C) : null;
  const use = snap && wheel && wheel.positions * 2 <= Core.MAX_STEPS;
  let opts = [], ideal = null;
  if (use) {
    ideal = Core.idealWheel(ck.pulses, C, wheel, ck.s.cuad, fl.fin);
    for (let k = Math.floor(Core.MAX_STEPS / wheel.positions); k >= 2; k--) {
      const N = wheel.positions * k, rest = tr.filter(x => x !== ck || wheel.extra);
      if (rest.every(x => Core.quantOK(x.pulses, N, C))) opts.push({ N, err: Math.max(0, ...rest.map(x => Core.edgeError(x.pulses, N, C))) });
    }
  } else opts = Core.candidates(tr.map(x => ({ pulses: x.pulses })), C);
  if (!opts.length) return null;
  const cost = o => o.err + 0.0015 * o.N * (C / 720), pick = opts.reduce((q, o) => (cost(o) < cost(q) ? o : q));
  const d = Core.rasterize(tr.map(x => ({ channels: canales(x.s), pulses: use && x === ck ? Core.wheelFromIdeal(ideal, wheel.positions, pick.N, C) : x.pulses })), pick.N, C);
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
