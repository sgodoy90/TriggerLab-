// SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy
// Señales medidas → pulsos, ciclo y columnas. Lo usan igual el Studio y la web, para que un mismo archivo dé lo mismo en los dos.
const Captura = (() => {
const F = typeof Formatos !== 'undefined' ? Formatos : require('./formatos.js').Formatos;
const { anadidos } = typeof Core !== 'undefined' ? Core : require('./core.js').Core;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
function pct(arr, q) {
  const step = Math.max(1, Math.floor(arr.length / 40000)), s = [];
  for (let i = 0; i < arr.length; i += step) if (Number.isFinite(arr[i])) s.push(arr[i]);
  s.sort((a, b) => a - b);
  return s.length ? s[clamp(Math.floor(q * s.length), 0, s.length - 1)] : 0;
}

/* ---------- imagen → señales, sin IA ---------- */
const tono = (r, g, b) => { const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); return !d ? 0 : (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// Fondo de cada zona (en una foto la luz no es pareja): el color del medio de cuadros de 40 px, donde una línea fina no pesa.
function fondo(img) {
  const { data: P, width: W, height: H } = img, S = 40, nx = Math.ceil(W / S), ny = Math.ceil(H / S), f = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const h = new Uint16Array(64); let n = 0;
    for (let y = j * S; y < Math.min(H, (j + 1) * S); y += 2) for (let x = i * S; x < Math.min(W, (i + 1) * S); x += 2) { const o = (y * W + x) * 4; h[(P[o] * 0.3 + P[o + 1] * 0.59 + P[o + 2] * 0.11) >> 2]++; n++; }
    let a = 0, k = 0; while (k < 63 && (a += h[k]) < n / 2) k++; f[j * nx + i] = k * 4 + 2;
  }
  return (x, y) => f[Math.min(ny - 1, (y / S) | 0) * nx + Math.min(nx - 1, (x / S) | 0)];
}
const luz = (P, o) => P[o] * 0.3 + P[o + 1] * 0.59 + P[o + 2] * 0.11;
// ¿Este punto es de la línea? Una línea de color se reconoce por su tono, aunque la foto la oscurezca hacia un lado;
// una blanca o negra, por cuánto se separa del fondo de su zona.
function esLinea(img, color, tol) {
  const P = img.data, W = img.width, [r, g, b] = color, mx = Math.max(r, g, b), sat = mx ? (mx - Math.min(r, g, b)) / mx : 0;
  if (sat > 0.4 && mx > 80) {
    const h = tono(r, g, b), dh = 12 + tol * 0.2;
    return (x, y) => { const o = (y * W + x) * 4, R = P[o], G = P[o + 1], B = P[o + 2], m = Math.max(R, G, B); if (m < mx * 0.42 || (m - Math.min(R, G, B)) / m < sat * 0.5) return false; const d = Math.abs(tono(R, G, B) - h); return Math.min(d, 360 - d) < dh; };
  }
  const f = img._fondo || (img._fondo = fondo(img)), l = r * 0.3 + g * 0.59 + b * 0.11, k = color.c || 0;
  return (x, y) => { const o = (y * W + x) * 4, v = luz(P, o), q = f(x, y); if (Math.max(P[o], P[o + 1], P[o + 2]) - Math.min(P[o], P[o + 1], P[o + 2]) > 90) return false; return k ? (l > q ? v - q : q - v) > k : Math.abs(v - l) < tol && Math.abs(v - q) > 35; };
}
// color de la línea dentro del recuadro: el más presente que contrasta con el fondo, prefiriendo los saturados
function lineColor(img, b) {
  const P = img.data, W = img.width, hist = new Map();
  for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
    const o = (y * W + x) * 4, k = ((P[o] >> 4) << 8) | ((P[o + 1] >> 4) << 4) | (P[o + 2] >> 4), e = hist.get(k);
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
function apretada(img, b, on) {
  const f = img._fondo || (img._fondo = fondo(img)), P = img.data, W = img.width, q = []; for (let y = 5; y < img.height; y += 40) for (let x = 5; x < W; x += 40) q.push(f(x, y)); const bg = median(q), v0 = (x, y) => (y < 0 || y >= img.height ? 0 : Math.max(0, Math.abs(luz(P, (y * W + x) * 4) - bg) - 12));
  const w = b.x1 - b.x0, top = new Float32Array(w).fill(NaN), bot = new Float32Array(w).fill(NaN);
  for (let x = 0; x < w; x++) for (let y = b.y0; y < b.y1; y++) if (on(x + b.x0, y)) { if (!(top[x] <= y)) top[x] = y; bot[x] = y; }
  // borde de arriba y de abajo en los alrededores: sigue la inclinación de una foto torcida
  const v = Math.max(12, Math.round(w * 0.04)), env = (a, f) => Array.from({ length: Math.ceil(w / 8) }, (_, i) => { const q = []; for (let x = Math.max(0, i * 8 - v); x < Math.min(w, i * 8 + v); x++) if (a[x] === a[x]) q.push(a[x]); q.sort((m, n) => m - n); return q.length ? q[Math.floor((q.length - 1) * f)] : NaN; });
  const T = env(top, 0.1), B = env(bot, 0.9), alto = median(T.map((t, i) => B[i] - t).filter(x => x === x)); if (!(alto > 10)) return null;
  // Un solo borde a la vez: en una foto torcida los flancos se inclinan, y arriba y abajo ya no caen en la misma columna.
  const h = Math.max(3, Math.round(alto * 0.03));
  return [[T, 1], [B, -1]].map(([E, s]) => {
    const t = new Float32Array(w);
    for (let x = 0; x < w; x++) { const u = Math.min(E.length - 1, x / 8), i = Math.floor(u), y = E[i] + ((E[i + 1] ?? E[i]) - E[i]) * (u - i); for (let k = -2; k < h; k++) t[x] += v0(x + b.x0, Math.round(y) + s * k); }
    const hi = env(t, 0.92), lo = env(t, 0.05), g = Math.max(...hi) * 0.15;
    return t.map((v, x) => { const i = Math.min(hi.length - 1, Math.round(x / 8)), q = hi[i] - lo[i] < g ? 0 : clamp((v - lo[i]) / (hi[i] - lo[i]), 0, 1); return s > 0 ? q : 1 - q; });
  });
}
// ¿Qué tan parejos salen los dientes? 0 a 1
function parejo(sig) {
  const r = rises(binarize(sig).bits); if (r.length < 8) return 0;
  const { iv, m, k } = dientes(r); return iv.filter((v, i) => Math.abs(v / m[i] - k[i]) < 0.25).length / iv.length * (1 - k.filter(v => v > 1).length / k.length);
}
function extract(img, b, color, tol = 70) {
  const w = b.x1 - b.x0, hh = b.y1 - b.y0, on = esLinea(img, color, tol), sig = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let sum = 0, cnt = 0, mn = 1e9, mx = -1;
    for (let y = b.y0; y < b.y1; y++) if (on(x + b.x0, y)) { sum += y; cnt++; if (y < mn) mn = y; if (y > mx) mx = y; }
    sig[x] = !cnt || mx - mn > hh * 0.45 ? NaN : 1 - (sum / cnt - b.y0) / hh;   // columna de flanco o vacía
  }
  const seen = sig.reduce((n, v) => n + (Number.isFinite(v) ? 1 : 0), 0) / w;
  let last = NaN;
  for (let x = 0; x < w; x++) { if (Number.isFinite(sig[x])) last = sig[x]; else sig[x] = last; }
  const first = sig.find(Number.isFinite) ?? 0;
  for (let x = 0; x < w && !Number.isFinite(sig[x]); x++) sig[x] = first;
  if (seen < 0.75) {   // dientes tan juntos que casi todo son flancos: probar también por el borde de la señal
    let best = parejo(sig), mejor = null; for (const q of apretada(img, b, on) || []) { const p = parejo(q); if (p > best + 0.03) { best = p; mejor = q; } }
    if (mejor) return { sig: mejor, seen: 1 };
  }
  return { sig, seen };
}
// Busca las señales sin ayuda: agrupa los puntos por tono (y los blancos o negros por contraste), separa las franjas
// que no se tocan y se queda con las que cruzan casi todo el ancho. Así salen dos señales del mismo color.
function findSignals(img) {
  const { data: P, width: W, height: H } = img, B = 12, f = img._fondo = fondo(img), clase = new Uint8Array(W * H), out = [];
  const hc = [new Uint32Array(256), new Uint32Array(256)];   // contraste de los puntos sin color: [más claros, más oscuros]
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, r = P[o], g = P[o + 1], b = P[o + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx >= 80 && ((mx - mn) / mx >= 0.45 || (mx - mn >= 45 && (mx - mn) / mx >= 0.25 && luz(P, o) - f(x, y) > 22))) clase[y * W + x] = 1 + Math.round(tono(r, g, b) / 360 * B) % B;
    else if (mx - mn < 60) { const d = luz(P, o) - f(x, y); if (Math.abs(d) > 40) hc[d > 0 ? 0 : 1][Math.min(255, Math.abs(d) | 0)]++; }
  }
  const clases = Array.from({ length: B }, (_, i) => ({ id: i + 1 }));
  hc.forEach((h, s) => {   // la grilla contrasta menos que la señal: corte al 60 % del contraste de la señal
    let t = 0; for (const v of h) t += v; if (t < W) return;
    let a = 0, k = 255; while (k > 40 && (a += h[k]) < W * 0.5) k--; const c = Math.max(45, k * 0.6), id = B + 1 + s;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!clase[y * W + x]) { const o = (y * W + x) * 4, d = luz(P, o) - f(x, y); if ((s ? -d : d) > c && Math.max(P[o], P[o + 1], P[o + 2]) - Math.min(P[o], P[o + 1], P[o + 2]) < 60) clase[y * W + x] = id; }
    clases.push({ id, c });
  });
  // un mismo trazo puede quedar repartido entre dos tonos vecinos
  const cuenta = new Uint32Array(B + 3); for (const v of clase) cuenta[v]++;
  // un color justo entre dos tonos se reparte por igual: si los dos ocupan las mismas filas, es una sola señal
  const filas = {}, fila = v => filas[v] ||= (() => { const n = new Uint32Array(H); for (let i = 0; i < W * H; i++) if (clase[i] === v) n[(i / W) | 0]++; const q = []; n.forEach((c, y) => { if (c > 3) q.push(y); }); return new Set(q); })();
  const misma = (a, b) => { const A = fila(a), Z = fila(b); let n = 0; for (const y of A) if (Z.has(y)) n++; return n > 0.75 * Math.min(A.size, Z.size) && n > 0.5 * Math.max(A.size, Z.size); };
  const usada = new Set();
  for (const { id, c } of clases.sort((a, b) => cuenta[b.id] - cuenta[a.id])) {
    if (usada.has(id) || cuenta[id] < W * 0.5) continue;
    const ids = new Set([id]); if (id <= B) for (const v of [(id % B) + 1, ((id - 2 + B) % B) + 1]) if (cuenta[v] < cuenta[id] * 0.6 || misma(id, v)) ids.add(v);
    ids.forEach(v => usada.add(v));
    const row = new Uint32Array(H); let tot = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ids.has(clase[y * W + x])) { row[y]++; tot++; }
    if (tot > W * H * 0.45) continue;
    const fr = []; let y0 = -1, vac = 0;   // franjas separadas por filas vacías
    for (let y = 0; y <= H; y++) { if (y < H && row[y] > 1) { if (y0 < 0) y0 = y; vac = 0; } else if (y0 >= 0 && (++vac > 4 || y === H)) { fr.push([y0, y - vac + 1]); y0 = -1; } }
    for (const [a, z] of fr) {
      if (z - a < 8) continue;
      const col = new Uint8Array(W); let n = 0, R = 0, G = 0, U = 0;
      for (let y = a; y < z; y++) for (let x = 0; x < W; x++) if (ids.has(clase[y * W + x])) { col[x] = 1; n++; const o = (y * W + x) * 4; R += P[o]; G += P[o + 1]; U += P[o + 2]; }
      // el tramo más largo sin cortes: deja afuera rótulos y marcas de los costados
      let best = [0, 0], x0 = -1, h = 0; const lim = Math.max(6, W * 0.012);
      for (let x = 0; x <= W; x++) { if (x < W && col[x]) { if (x0 < 0) x0 = x; h = 0; } else if (x0 >= 0 && (++h > lim || x === W)) { if (x - h + 1 - x0 > best[1] - best[0]) best = [x0, x - h + 1]; x0 = -1; } }
      let cub = 0; for (let x = best[0]; x < best[1]; x++) cub += col[x];
      if (best[1] - best[0] < W * 0.55 || cub < (best[1] - best[0]) * 0.7) continue;
      // una grilla tiene varias líneas que cruzan todo; una señal, a lo sumo la de arriba y la de abajo
      let ll = 0; for (let y = a, en = false; y < z; y++) { const f = row[y] > (best[1] - best[0]) * 0.88; if (f && !en) ll++; en = f; } const llena = n / ((best[1] - best[0]) * (z - a)); if (ll > 2 && llena < 0.5) continue;
      const pad = Math.round((z - a) * 0.08) + 3, color = [R, G, U].map(v => Math.round(v / n)); if (c) color.c = c;
      const box = { x0: best[0], x1: best[1], y0: Math.max(0, a - pad), y1: Math.min(H, z + pad) };
      // un borde o una línea de base no es una señal; tampoco un marco macizo
      const e = extract(img, box, color), q = binarize(e.sig); if (ll > 2 && parejo(e.sig) < 0.85) continue;   // dientes muy juntos y borrosos también llenan las filas, pero parejos
      if (e.seen < 0.3 || q.flat || rises(q.bits).length < 1 || (n > (best[1] - best[0]) * (z - a) * 0.75 && parejo(e.sig) < 0.7)) continue;
      // la sombra borrosa de otra señal: misma altura y casi el mismo tono
      if (c && Math.max(...color) - Math.min(...color) > 0.4 * Math.max(...color)) continue;
      const tn = tono(...color); if (!c && out.some(o => { const d = Math.abs(tono(...o.color) - tn); return !o.color.c && Math.min(d, 360 - d) < 45 && Math.min(o.box.y1, box.y1) - Math.max(o.box.y0, box.y0) > 0.7 * (box.y1 - box.y0); })) continue;
      out.push({ n, box, color, e: rises(q.bits).length });
    }
  }
  // el ruido y la grilla de una foto forman un trazo gris encima de las señales de color: si se cruza con una, no es señal
  const alto = o => o.box.y1 - o.box.y0, deColor = out.filter(o => !o.color.c && o.e >= 2);
  for (let i = out.length - 1; i >= 0; i--) if (out[i].color.c && deColor.some(o => Math.min(o.box.y1, out[i].box.y1) - Math.max(o.box.y0, out[i].box.y0) > 0.5 * Math.min(alto(o), alto(out[i])))) out.splice(i, 1);
  // y lo oscuro entre dientes blancos muy juntos no es otra señal: vale la de más contraste
  for (let i = out.length - 1; i >= 0; i--) if (out[i].color.c && out.some(o => o !== out[i] && o.color.c > out[i].color.c && Math.min(o.box.y1, out[i].box.y1) - Math.max(o.box.y0, out[i].box.y0) > 0.5 * Math.min(alto(o), alto(out[i])))) out.splice(i, 1);
  const mayor = Math.max(0, ...out.map(alto)); for (let i = out.length - 1; i >= 0; i--) if (alto(out[i]) < mayor * 0.12) out.splice(i, 1);   // el borde de la pantalla o un renglón de texto
  return out.sort((a, b) => (b.box.y1 - b.box.y0) * Math.min(b.e, 12) - (a.box.y1 - a.box.y0) * Math.min(a.e, 12)).slice(0, 3).sort((a, b) => a.box.y0 - b.box.y0);
}
// Foto torcida: la inclinación se mide en la señal con más dientes y se le quita a todas.
function enderezar(list) {
  const s = [...list].sort((a, b) => rises(binarize(b.sig).bits).length - rises(binarize(a.sig).bits).length)[0]; if (!s || s.sig.length < 200) return list;
  const N = 10, w = s.sig.length / N, xs = [], ys = [], sp = []; const H = s.box.y1 - s.box.y0;
  for (let i = 0; i < N; i++) { const q = s.sig.slice(Math.floor(i * w), Math.floor((i + 1) * w)), lo = pct(q, 0.08), hi = pct(q, 0.92); xs.push((i + 0.5) * w); ys.push((lo + hi) / 2); sp.push(hi - lo); }
  if (Math.min(...sp) < 0.6 * Math.max(...sp)) return list;
  const mx = xs.reduce((a, b) => a + b) / N, my = ys.reduce((a, b) => a + b) / N, m = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (Math.abs(m) * s.sig.length < 0.03) return list;
  for (const q of list) { const k = m * H / (q.box.y1 - q.box.y0), c = q.sig.length / 2; q.sig = q.sig.map((v, x) => v - k * (x - c)); }
  return list;
}
// En una foto con ruido un diente puede salir partido en dos: si dos pasos cortos seguidos suman uno normal, son el mismo diente.
function sinMotas(b) {
  let r = rises(b); if (r.length < 12) return; let { iv, m } = dientes(r);
  // un pedazo de diente cortado por el borde de la pantalla
  let i0 = 0, i1 = iv.length - 1; while (i0 < 3 && iv[i0] < 0.7 * m[i0]) i0++; while (i1 > iv.length - 3 && iv[i1] < 0.7 * m[i1]) i1--;
  if (i0) b.fill(b[r[i0]], 0, r[i0] + 1); if (i1 < iv.length - 1) b.fill(0, r[i1 + 2]); r = r.slice(i0, i1 + 2); ({ iv, m } = dientes(r));
  for (let i = 0; i + 1 < iv.length; i++) if (iv[i] < 0.75 * m[i] && iv[i + 1] < 0.8 * m[i] && Math.abs((iv[i] + iv[i + 1]) / m[i] - 1) < 0.25) { b.fill(1, r[i], r[i + 1] + 1); i++; }
}
// En una inductiva con los dientes muy juntos, el primero después del hueco sale corrido. Si el hueco y el diente que sigue suman
// pasos enteros, el diente vuelve a su lugar.
function alinea(b) {
  const r = rises(b); if (r.length < 16) return; const { iv, m, k } = dientes(r);
  for (let i = 0; i + 1 < iv.length; i++) {
    const e = iv[i] / m[i] - k[i], g = iv[i + 1] / m[i] - 1; if (k[i] < 2 || k[i + 1] !== 1 || Math.abs(g) < 0.2 || Math.abs(g) > 0.5) continue;
    const t = (iv[i] + iv[i + 1]) / m[i]; if (Math.abs(t - Math.round(t)) > 0.15 || e * g > 0) continue;
    const x = Math.round(r[i + 2] - m[i]); if (x < r[i + 1]) b.fill(1, x, r[i + 1]); else b.fill(0, r[i + 1], x);
  }
}
// Un diente que se perdió por el desenfoque se nota porque falta en una vuelta y en las otras no. Se vuelve a poner solo si el
// resto de los huecos se repite exacto; si la rueda ya se repite tal cual, o no se ven vueltas para comparar, no se toca nada.
function completa(b) {
  const r = rises(b); if (r.length < 16) return; const { iv, m, k } = dientes(r), c = [0]; iv.forEach((_, i) => c.push(c[i] + k[i])); const L = c.at(-1), falta = new Map();
  if (iv.filter((v, i) => Math.abs(v / m[i] - k[i]) > 0.35).length > iv.length * 0.05) return;
  k.forEach((v, i) => { for (let j = 1; j < v; j++) falta.set(c[i] + j, r[i] + iv[i] * j / v); }); if (falta.size < 3) return;
  let best = null;
  for (let P = 8; P <= L - 4; P++) {
    let ok = 0; const mal = []; for (const x of falta.keys()) { const q = [x - P, x + P].filter(v => v > 0 && v < L); if (!q.length) continue; if (q.every(v => falta.has(v))) ok++; else mal.push(x); }
    if (!mal.length && ok >= 2) return;
    if (ok >= (mal.length > 1 ? 4 : 3) && mal.length <= Math.max(1, r.length * 0.03) && (!best || ok > best.ok || (ok === best.ok && mal.length < best.mal.length))) best = { ok, mal, P };
  }
  if (!best) return;
  // de los que no coinciden, se rellenan los que en otra vuelta sí tienen diente en el mismo lugar y no son parte de un hueco que se repite
  for (const x of best.mal) { const v = [x - best.P, x + best.P, x - 2 * best.P, x + 2 * best.P].filter(q => q > 0 && q < L); if (v.filter(q => falta.has(q)).length * 2 >= v.length && v.length > 1) continue; const a = Math.round(falta.get(x)), w = Math.max(2, Math.round(m[0] / 2)); b.fill(0, Math.max(0, a - 2), a); b.fill(1, a, Math.min(b.length, a + w)); }
}
// ¿Dónde está el gráfico? En una captura de pantalla entera hay menús, textos y barras alrededor. El gráfico es un rectángulo
// grande de un mismo fondo: para cada color de fondo frecuente se recortan las filas y columnas donde casi no aparece.
function graficos(img) {
  const { data: P, width: W, height: H } = img, h = new Map(), key = o => ((P[o] >> 4) << 8) | ((P[o + 1] >> 4) << 4) | (P[o + 2] >> 4), res = [];
  let n = 0; for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const k = key((y * W + x) * 4); h.set(k, (h.get(k) || 0) + 1); n++; }
  const top = [...h].filter(([, v]) => v > n * 0.06).sort((a, b) => b[1] - a[1]).slice(0, 4);
  for (const [k] of top) {
    const c = [(k >> 8) * 17, ((k >> 4) & 15) * 17, (k & 15) * 17], m = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) if (Math.abs(P[i * 4] - c[0]) + Math.abs(P[i * 4 + 1] - c[1]) + Math.abs(P[i * 4 + 2] - c[2]) < 60) m[i] = 1;
    let r = { x0: 0, x1: W, y0: 0, y1: H };
    const tramoMayor = (v, max, corte) => {   // el tramo más largo con bastante fondo; una señal densa puede tapar una franja
      const lim = max * 0.35, hue = Math.max(4, v.length * corte); let best = [0, 0], a = -1, g = 0;
      for (let i = 0; i <= v.length; i++) { if (i < v.length && v[i] >= lim) { if (a < 0) a = i; g = 0; } else if (a >= 0 && (++g > hue || i === v.length)) { if (i - g + 1 - a > best[1] - best[0]) best = [a, i - g + 1]; a = -1; } }
      return best;
    };
    for (let q = 0; q < 4; q++) {
      const col = new Uint32Array(r.x1 - r.x0), row = new Uint32Array(r.y1 - r.y0);
      for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) if (m[y * W + x]) { col[x - r.x0]++; row[y - r.y0]++; }
      const [a, b] = tramoMayor(col, Math.max(...col), 0.012), [d, e] = tramoMayor(row, Math.max(...row), 0.35); r = { x0: r.x0 + a, x1: r.x0 + b, y0: r.y0 + d, y1: r.y0 + e };
    }
    const w = r.x1 - r.x0, a = r.y1 - r.y0; if (w < 200 || a < 80 || w * a < W * H * 0.06 || w * a > W * H * 0.97) continue;
    if (!res.some(o => Math.abs(o.x0 - r.x0) + Math.abs(o.x1 - r.x1) + Math.abs(o.y0 - r.y0) + Math.abs(o.y1 - r.y1) < 24)) res.push(r);
  }
  return res;
}
const recorte = (img, r) => { const w = r.x1 - r.x0, h = r.y1 - r.y0, data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + r.y0) * img.width + r.x0) * 4, ((y + r.y0) * img.width + r.x1) * 4), y * w * 4); return { data, width: w, height: h }; };
function leerZona(img) {
  const l = findSignals(img).map(s => ({ box: s.box, x0: s.box.x0, x1: s.box.x1, color: s.color, thr: 0.5, inv: false, ...extract(img, s.box, s.color) }));
  enderezar(l).forEach(s => { Object.assign(s, binarize(s.sig)); sinMotas(s.bits); completa(s.bits); alinea(s.bits); }); assignRoles(l);
  const ck = l.find(s => s.role === 'ckp'), c = l.length ? findCycle(ck, l.filter(s => s !== ck)) : null;
  return { l, puntos: l.length ? (c && c.sure !== false ? 2 + (c.C === 720 ? 1 : 0) : 0) + parejo(ck.sig) + 0.3 * Math.min(2, l.length) : 0 };
}
// Una foto con poca luz tiene grano: se mide cuánto cambian los puntos vecinos y, si es mucho, se suaviza antes de buscar.
function sinGrano(img) {
  const { data: P, width: W, height: H } = img, d = []; for (let y = 1; y < H; y += 7) for (let x = 1 + (y % 5); x < W - 1; x += 11) { const o = (y * W + x) * 4; d.push(Math.abs(P[o + 1] - P[o + 5]) + Math.abs(P[o + 1] - P[o - 3])); }
  const g = median(d) / 2, n = g > 10 ? 2 : g > 3.5 ? 1 : 0; if (!n) return img;
  let a = P; for (let v = 0; v < n; v++) {
    const t = new Float32Array(a.length), z = new Uint8ClampedArray(a.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, i = (y * W + Math.max(0, x - 1)) * 4, j = (y * W + Math.min(W - 1, x + 1)) * 4; for (let c = 0; c < 3; c++) t[o + c] = (a[i + c] + 2 * a[o + c] + a[j + c]) / 4; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, i = (Math.max(0, y - 1) * W + x) * 4, j = (Math.min(H - 1, y + 1) * W + x) * 4; for (let c = 0; c < 3; c++) z[o + c] = (t[i + c] + 2 * t[o + c] + t[j + c]) / 4; z[o + 3] = 255; }
    a = z;
  }
  return { data: a, width: W, height: H };
}
// Todo junto: señales encontradas, enderezadas, con su papel asignado. Se prueba la imagen entera y cada gráfico que haya adentro.
function leerImagen(img) {
  img = sinGrano(img);
  let best = leerZona(img); const ancho = l => { const c = l.find(s => s.role === 'ckp'); return c ? c.x1 - c.x0 : 0; }, w0 = best.puntos > 3 ? ancho(best.l) * 0.85 : 0;
  for (const r of graficos(img)) {
    const q = leerZona(recorte(img, r)); if (q.puntos <= best.puntos - (best.zona ? 0 : 0.1) || ancho(q.l) < w0) continue;   // un recorte que corta la señal no vale
    q.l.forEach(s => { s.box = { x0: s.box.x0 + r.x0, x1: s.box.x1 + r.x0, y0: s.box.y0 + r.y0, y1: s.box.y1 + r.y0 }; s.x0 += r.x0; s.x1 += r.x0; }); best = { ...q, zona: true };
  }
  // una sola «señal» con dientes disparejos es otra cosa: el contorno de una rueda, un cable, un teclado
  if (best.l.length === 1 && rises(best.l[0].bits).length >= 8 && parejo(best.l[0].sig) < 0.7) return [];
  return best.l;
}

// Puntos de imagen por diente. Con menos de 8 el conteo del hueco puede fallar por uno.
function finura(l) { const c = l.find(s => s.role === 'ckp'), r = c ? rises(c.bits) : []; return r.length > 8 ? median(dientes(r).m) : 99; }

/* ---------- foto de una rueda fónica, sin IA ---------- */
// Se recorre una elipse que pasa por la mitad de los dientes: diente y hueco se ven como claro y oscuro. e = {x, y, rx, ry}
function rueda(img, e, N = 2880) {
  const { data: P, width: W, height: H } = img, s = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / N * 2 * Math.PI, c = Math.cos(t), z = Math.sin(t); let v = 0;
    for (const k of [0.985, 1, 1.015]) { const x = Math.round(e.x + e.rx * k * c), y = Math.round(e.y + e.ry * k * z); if (x < 0 || y < 0 || x >= W || y >= H) return null; v += luz(P, (y * W + x) * 4); }
    s[i] = v / 3;
  }
  // umbral local: la luz cambia alrededor de la rueda
  const w = N >> 4, bits = new Uint8Array(N); let amp = 0;
  const lo = [], hi = []; for (let j = 0; j < 32; j++) { const q = []; for (let i = -w; i <= w; i += 3) q.push(s[(j * (N >> 5) + i + N) % N]); q.sort((a, b) => a - b); lo.push(q[Math.floor(q.length * 0.08)]); hi.push(q[Math.floor(q.length * 0.92)]); amp += (hi[j] - lo[j]) / 32; }
  let st = 0; for (let v = 0; v < 2; v++) for (let i = 0; i < N; i++) { const j = Math.round(i / (N >> 5)) % 32, m = (lo[j] + hi[j]) / 2, h = Math.max(4, (hi[j] - lo[j]) * 0.12); if (s[i] > m + h) st = 1; else if (s[i] < m - h) st = 0; bits[i] = st; }
  const mide = inv => {
    const r = []; for (let i = 0; i < N; i++) if ((bits[i] ^ inv) && !(bits[(i + N - 1) % N] ^ inv)) r.push(i);
    if (r.length < 8 || r.length > 130) return null;
    const two = [...r, ...r.map(x => x + N), 2 * N + r[0]], { iv, m, k } = dientes(two), n = r.length, K = k.slice(0, n).map((_, i) => (i < 6 ? k[i + n] : k[i])), n0 = K.reduce((a, b) => a + b, 0);
    let ok = 0, dev = 0; for (let i = 0; i < n; i++) { const q = i < 6 ? i + n : i, d = Math.abs(iv[q] / m[q] - k[q]); dev += Math.min(0.5, d) / n; if (d < 0.22) ok++; }
    // empezar en el diente que sigue al hueco más grande; los huecos quedan numerados desde ahí
    let g = 0; K.forEach((v, i) => { if (v > K[g]) g = i; }); const huecos = []; let p = 0;
    for (let i = 1; i <= n; i++) { const v = K[(g + i) % n]; for (let j = 1; j < v; j++) huecos.push(p + j); p += v; }
    return { posiciones: n0, huecos, ok: ok / n, dev, amp, inicio: r[(g + 1) % n] / N * 360 };
  };
  const a = mide(0), b = mide(1), pts = q => (!q || q.posiciones > 130 ? 0 : q.ok * (1 - q.dev) * Math.min(1, amp / 60) * (q.huecos.length > q.posiciones * 0.3 ? 0.3 : 1) * Math.min(1, q.posiciones / 16));
  const q = pts(b) > pts(a) + 0.02 ? b : a; return q && { ...q, puntos: pts(q) };
}
// Prueba centros y tamaños hasta dar con la corona de dientes más pareja.
function buscarRueda(img, desde) {
  const { width: W, height: H } = img, m = Math.min(W, H); let best = null;
  let N = desde ? 1440 : 720; const prueba = e => { const q = rueda(img, e, N); if (q && q.puntos > (best ? best.q.puntos : 0)) best = { e, q }; };
  if (desde) prueba(desde); else for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) for (let r = 0.2; r < 0.5; r += 0.015) for (const k of [1, 0.92, 0.84]) for (const v of k === 1 ? [0] : [0, 1]) prueba({ x: W / 2 + i * m * 0.04, y: H / 2 + j * m * 0.04, rx: r * m * (v ? k : 1), ry: r * m * (v ? 1 : k) });
  N = 1440; if (best) { const q = rueda(img, best.e, N); best.q = q || { puntos: 0 }; }
  let b = best ? best.e : desde || { x: W / 2, y: H / 2, rx: m * 0.4, ry: m * 0.4 };
  for (const d of [0.02, 0.01, 0.005, 0.0025]) for (let v = 0; v < 2; v++) for (const k of ['x', 'y', 'rx', 'ry', 'r']) for (const s of [-1, 1]) { const e = { ...b }; if (k === 'r') { e.rx += s * d * m; e.ry += s * d * m; } else e[k] += s * d * m; prueba(e); if (best) b = best.e; }
  const q = rueda(img, b); return q ? { ...q, e: b } : null;
}

// ¿Hall o inductivo? Donde no hay dientes, un Hall se queda arriba o abajo del todo y un inductivo vuelve al medio.
// Devuelve 'hall', 'vr' o null cuando la forma no alcanza para saberlo.
function sensor(s) {
  const q = Math.max(1, Math.floor(s.sig.length / 60000)), g = q > 1 ? Float32Array.from({ length: Math.floor(s.sig.length / q) }, (_, i) => s.sig[i * q]) : s.sig, n = g.length;
  if (s.flat || n < 40) return null;
  const a = pct(g, 0.03), z = pct(g, 0.97), a2 = z - a < 0.08 ? pct(g, 0.002) : a, sp = (z - a < 0.08 ? pct(g, 0.998) : z) - a2; if (sp < 0.05) return null;
  const v = i => (g[i] - a2) / sp, r = rises(s.bits), T = r.length > 2 ? r.slice(1).map((x, i) => (x - r[i]) / q).sort((x, y) => x - y)[Math.floor((r.length - 1) / 2)] : n;
  // tramos quietos: el más largo pegado a un extremo y el más largo en el medio
  let ext = 0, med = 0, i = 0;
  while (i < n) {
    let lo = v(i), hi = lo, j = i + 1; for (; j < n; j++) { const x = v(j); if (Math.max(hi, x) - Math.min(lo, x) > 0.24) break; if (x < lo) lo = x; if (x > hi) hi = x; }
    const m = (lo + hi) / 2, l = j - i; if (m > 0.27 && m < 0.73) med = Math.max(med, l); else if (m < 0.2 || m > 0.8) ext = Math.max(ext, l);
    i = j;
  }
  const U = Math.min(T, n / 3); if (U >= 10 && med > U * 0.9 && med > ext) return 'vr';
  // un Hall tiene mesetas arriba y abajo; una inductiva, puntas (en una foto a veces se ve solo su mitad de arriba). Sin contar los bordes
  const F = [[0, 0], [0, 0]];
  for (let k = 0; k < n;) { const alto = v(k) > 0.5; let j = k + 1; while (j < n && v(j) > 0.5 === alto) j++; for (let w = k + 1; w < j - 1; w++) if (j - k > 7) { F[+alto][1]++; if (alto ? v(w) > 0.8 : v(w) < 0.2) F[+alto][0]++; } k = j; }
  const [lo, hi] = F.map(([x, y]) => (y >= 8 ? x / y : -1));
  if (lo > 0.94 && hi > 0.94 && med < U * 0.3) return 'hall';
  return U >= 24 && lo >= 0 && hi >= 0 && lo < 0.8 && hi < 0.8 && ext < U * 0.6 ? 'vr' : null;
}

/* ---------- señal → pulsos ---------- */
// La chispa mete picos de microsegundos en las otras señales: un tramo cien veces más corto que los de su mismo nivel no es un diente.
function sinPicos(bits) {
  const n = bits.length, t = []; for (let i = 1, a = 0; i <= n; i++) if (i === n || bits[i] !== bits[i - 1]) { t.push([a, i]); a = i; }
  if (t.length < 6) return;
  const l = [0, 1].map(v => t.filter(([a]) => bits[a] === v).map(([a, b]) => b - a)), m = l.map(q => (q.length >= 3 ? median(q) * 0.015 : 0)), M = l.map(q => q.reduce((x, y) => Math.max(x, y), 0) / 60), L = i => t[i][1] - t[i][0];
  // o, si los picos son más que los pulsos (una leva): mucho más corto que sus dos vecinos y que algún otro de su nivel
  const q = t.filter((_, i) => i && i < t.length - 1 && (L(i) < m[bits[t[i][0]]] || (L(i) < M[bits[t[i][0]]] && L(i) < 0.015 * Math.min(L(i - 1), L(i + 1)))));
  for (const [a, b] of q) bits.fill(1 - bits[a], a, b);
}
function binarize(sig, { thr = 0.5, inv = false } = {}) {
  const lo = pct(sig, 0.03), hi = pct(sig, 0.97);
  // un pulso de leva angosto puede ocupar menos del 3 % del ciclo: si no hay excursión, mirar los extremos
  const a = hi - lo < 0.08 ? pct(sig, 0.002) : lo, z = hi - lo < 0.08 ? pct(sig, 0.998) : hi, span = z - a;
  const flat = span < 0.08, t = a + span * thr, hy = span * 0.08, bits = new Uint8Array(sig.length);
  let st = sig[0] > t ? 1 : 0;
  for (let i = 0; i < sig.length; i++) {
    if (st && sig[i] < t - hy) st = 0; else if (!st && sig[i] > t + hy) st = 1;
    bits[i] = flat ? 0 : st ^ (inv ? 1 : 0);
  }
  if (!flat) sinPicos(bits);
  // cuadrada (Hall): casi todas las muestras están arriba o abajo. En una inductiva el hueco queda a media altura y su ancho no significa nada.
  let c = 0, m = 0; for (let i = 0; i < sig.length; i += Math.max(1, sig.length >> 15)) { m++; if (Math.abs(sig[i] - a - span / 2) > span * 0.35) c++; }
  return { bits, flat, cuad: c > m * 0.8, base: a, alto: span };
}
const rises = (bits, x0 = 0) => { const o = []; for (let i = 1; i < bits.length; i++) if (bits[i] && !bits[i - 1]) o.push(x0 + i); return o; };

function pulsesDeg(bits, x0, a, b, C, grados) {
  const lvl = x => bits[clamp(Math.floor(x - x0), 0, bits.length - 1)], res = [];
  let rise = null, firstFall = null; const L0 = lvl(a);
  const i0 = clamp(Math.floor(a - x0) + 1, 1, bits.length), i1 = clamp(Math.ceil(b - x0), 1, bits.length);
  for (let i = i0; i < i1; i++) {
    if (bits[i] === bits[i - 1]) continue;
    const deg = grados ? grados(x0 + i) : (x0 + i - a) / (b - a) * C; if (deg <= 0 || deg >= C) continue;
    if (bits[i]) rise = deg;
    else if (rise !== null) { res.push({ rise, fall: deg }); rise = null; }
    else if (firstFall === null) firstFall = deg;
  }
  if (rise !== null) res.push({ rise, fall: firstFall !== null ? firstFall + C : C });
  else if (L0 && firstFall !== null) res.unshift({ rise: 0, fall: firstFall });
  if (res.length > 1 && res[0].rise === 0 && res[0].fall < C * 0.002 && res.at(-1).fall > C * 0.99) res.shift();   // la cola del último pulso, cortada por el borde del ciclo
  return res;
}

/* ---------- dientes: cada intervalo medido en pasos de la rueda ---------- */
// El paso se toma de los dientes vecinos y no de toda la captura: en el arranque la velocidad cambia dentro de una misma vuelta.
function dientes(r) {
  const iv = r.slice(1).map((x, i) => x - r[i]), paso = l => { const o = [...l].sort((a, b) => a - b), q = o[Math.floor(o.length * 0.35)]; return median(o.filter(v => v < 1.5 * q)); };
  const m = iv.length < 12 ? iv.fill.call(Array(iv.length), paso(iv)) : iv.map((_, i) => paso(iv.slice(Math.max(0, i - 5), i + 6)));
  return { iv, m, k: iv.map((v, i) => Math.max(1, Math.round(v / m[i]))) };
}
// Posición → grados usando los dientes como regla. Así la leva se mide contra el cigüeñal y no contra el reloj.
// Devuelve null si los dientes no son parejos (ahí se mide por tiempo).
function mapa(rs, a, b, C) {
  const mas = new Set(anadidos(rs).map(i => rs[i])), r = rs.filter(x => x >= a && x < b && !mas.has(x)); if (r.length < 10) return null;   // los dientes añadidos no son parte de la regla
  const { iv, m, k } = dientes(r), c = [0];
  for (let i = 0; i < iv.length; i++) c.push(c[i] + k[i]);
  // un diente suelto dentro del hueco (Honda 60-2) no cae en la rejilla: se ubica entre sus vecinos
  const suelto = i => i > 0 && i < iv.length && k[i - 1] > 1 && k[i] > 1;
  for (let i = 0; i < iv.length; i++) if (!suelto(i) && !suelto(i + 1) && Math.abs(iv[i] / m[i] - k[i]) > 0.3) return null;
  for (let i = 1; i < iv.length; i++) if (suelto(i)) c[i] = c[i - 1] + (k[i - 1] + k[i]) * (r[i] - r[i - 1]) / (r[i + 1] - r[i - 1]);
  const f0 = (r[0] - a) / m[0], tot = f0 + c.at(-1) + (b - r.at(-1)) / m.at(-1), P = Math.round(tot);
  if (P < 12 || Math.abs(tot - P) > 0.3 || P % (C / 360)) return null;
  const xs = [a, ...r, b], ds = [0, ...c.map(v => (f0 + v) * C / P), C];
  if (f0 < 0.1) ds.forEach((_, i) => { if (i && i < ds.length - 1) ds[i] = Math.max(1e-6, c[i - 1] * C / P); });   // el ciclo empieza justo en un diente
  return x => { let l = 0, h = xs.length - 1; while (h - l > 1) { const q = (l + h) >> 1; if (xs[q] <= x) l = q; else h = q; } return ds[l] + (ds[h] - ds[l]) * (x - xs[l]) / (xs[h] - xs[l] || 1); };
}

// Flancos que marcan los dientes. En un inductivo, un flanco cruza el centro del diente y es exacto; el otro se corre junto al
// hueco. Se usa el que da los dientes más parejos, sin tocar la polaridad. fin = se usan las bajadas.
function flancos(s) {
  const x0 = s.x0 || 0; if (s._fl && s._fl.b === s.bits && s._fl.x0 === x0) return s._fl;
  const r = rises(s.bits, x0), o = { b: s.bits, x0, r, fin: false };
  if (s.cuad === false && r.length >= 12) {
    const f = []; for (let i = 1; i < s.bits.length; i++) if (!s.bits[i] && s.bits[i - 1]) f.push(x0 + i);
    const peor = e => { const { iv, m, k } = dientes(e), d = iv.map((v, i) => Math.abs(v / m[i] - k[i])).sort((a, b) => b - a), n = Math.max(1, Math.ceil(d.length * 0.05)); return d.slice(0, n).reduce((a, v) => a + v, 0) / n; };
    if (f.length >= 12 && peor(f) < peor(r) * 0.7 && peor(r) > 0.08) { o.r = f; o.fin = true; }
  }
  return (s._fl = o);
}

/* ---------- ¿dónde empieza y termina un ciclo? ---------- */
// Período de una secuencia de intervalos: el menor p con el que se repite. En una grabación larga puede haber un tramo malo
// (el arranque, por ejemplo): entonces basta con que se repita en 8 de cada 10. i = dónde está más parejo.
function periodo(iv, tol) {
  const eq = (i, p) => Math.abs(iv[i] - iv[i + p]) <= tol * Math.max(iv[i], iv[i + p]);
  for (const min of [1, 0.8]) for (let p = 1; p <= Math.min(iv.length - 1, 64); p++) {
    let ok = 0, n = 0; for (let i = 0; i + p < iv.length; i++) { n++; if (eq(i, p)) ok++; else if (min === 1) break; }
    if (ok < n * min || ok < (min === 1 ? Math.min(p, 3) : Math.max(4, 2 * p))) continue;
    if (min === 1) return { p, i: 0 };
    let best = 0, bs = Infinity;
    for (let i = 0; i + 2 * p <= iv.length; i++) { let e = 0; for (let j = 0; j < p; j++) e += Math.abs(iv[i + j] - iv[i + j + p]) / iv[i + j]; if (e < bs - 1e-3) { bs = e; best = i; } }
    return { p, i: best };
  }
  return null;
}
function conHuecos(r, cams) {
  const { m, k } = dientes(r), n = k.length;
  let p = 0;
  for (let q = 2; q < Math.min(n, 260) && !p; q++) { let ok = true; for (let i = 0; i + q < n; i++) if (k[i] !== k[i + q]) { ok = false; break; } if (ok && k.slice(0, q).some(v => v > 1)) p = q; }
  const largo = !p;
  for (let q = 2; q < Math.min(n, 260) && !p; q++) { let ok = 0, t = 0; for (let i = 0; i + q < n; i++) if (k[i] > 1 || k[i + q] > 1) { t++; if (k[i] === k[i + q]) ok++; } if (t >= 4 && ok >= t * 0.8) p = q; }
  if (!p) return null;
  // Hay ruedas que se repiten cada media vuelta (Nissan: 16 dientes y 2 faltantes, dos veces). Lo dice la leva: si al avanzar dos
  // repeticiones ya no es igual, un ciclo de 720° son cuatro (o seis, si se repite cada tercio).
  let vs = 2; if (cams.some(c => c.length)) {
    const seg = []; for (let i = 0; i + p <= n; i += p) seg.push(cams.map(c => c.filter(x => x >= r[i] && x < r[i + p]).map(x => { let j = i; while (r[j + 1] <= x) j++; return j - i + (x - r[j]) / (r[j + 1] - r[j]); })));
    const igual = (a, b) => a.every((c, q) => c.length === b[q].length && c.every((x, j) => Math.abs(x - b[q][j]) < 1.5)), falla = m => { let t = 0, f = 0; for (let i = 0; i + m < seg.length; i++) { t++; if (!igual(seg[i], seg[i + m])) f++; } return t ? f / t : 0; };
    if (seg.length >= 4 && falla(2) > 0.4) vs = [4, 6].find(m => seg.length >= m && falla(m) < 0.15) || 2;
  }
  // candidatos: el primer diente después del hueco más grande de cada vuelta
  const g = []; for (let i = 1; i <= n; i++) if (k[i - 1] > 1 && !(k[i] > 1)) { let t = 0; for (let j = i - 1; j >= 0 && k[j] > 1; j--) t += k[j]; g.push({ i, t }); }
  const busca = q => {
    const w = [];
    for (const { i, t } of g) {
      if (i + q > n) continue;
      let ok = true; for (let j = i; ok && j + p < i + Math.max(q, 2 * p) && j + p < n; j++) if (k[j] !== k[j + p]) ok = false;
      if (!ok || g.some(o => o.i > i && o.i <= i + p && o.t > t)) continue;
      const h = i + (q >> 1), v = m.slice(i, i + q), lados = Math.abs(Math.log((r[h] - r[i]) / (r[i + q] - r[h])));
      w.push({ i, e: (q === vs * p ? lados : 0) + 0.3 * (Math.max(...v) / Math.min(...v) - 1), c: cams.map(c => c.filter(x => x >= r[i] && x < r[i + q]).length).join() });
      if (w.length > 600) break;
    }
    if (!w.length) return -1;
    if (!largo && w.length < 4) return w[0].i;
    const cnt = {}; w.forEach(x => (cnt[x.c] = (cnt[x.c] || 0) + 1)); const moda = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
    return w.filter(x => x.c === moda).reduce((a, x) => (x.e < a.e - 1e-3 ? x : a)).i;
  };
  const cabe = q => { const i = busca(q); return i >= 0 ? i : !largo && q < r.length ? 0 : -1; };   // si no alcanza desde un hueco, desde el primer diente visible
  const two = cams.length ? cabe(vs * p) : -1; if (two >= 0) return { a: r[two] - 0.5, b: r[two + vs * p] - 0.5, C: 720, how: 'Dos vueltas del cigüeñal: la secuencia de dientes se repite.' };
  const one = cabe(p);
  return one < 0 ? null : { a: r[one] - 0.5, b: r[one + p] - 0.5, C: 360, how: cams.length ? 'Solo se ve una vuelta completa: la leva puede quedar incompleta. Capture más tiempo.' : 'Una vuelta del cigüeñal: la secuencia de dientes se repite.' };
}
// Rueda pareja con dientes añadidos (12+1): el añadido marca la vuelta.
function conAnadidos(r, cams) {
  const ex = anadidos(r); if (ex.length < 2) return null;
  const d = ex.slice(1).map((x, i) => x - ex[i]), cnt = {}; d.forEach(v => (cnt[v] = (cnt[v] || 0) + 1));
  const p = +Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0]; if (p < 5 || cnt[p] < d.length * 0.8) return null;
  const S = new Set(ex), hay = cams.some(c => c.length), w = q => { const o = []; for (const e of ex) { const i = e + 1; if (i + q >= r.length) break; let ok = true; for (let j = e + p; ok && j < i + q; j += p) ok = S.has(j); if (ok) o.push(i); } return o; };
  const n = i => cams.map(c => c.filter(x => x >= r[i] && x < r[i + p]).length), una = w(p); if (!una.length) return null;
  // Si una leva da un solo pulso en cada vuelta de esta rueda, la rueda gira con ella: es un distribuidor.
  const dist = hay && una.length > 1 && cams.some((c, k) => c.length && una.every(i => n(i)[k] === 1)) && !cams.some((c, k) => new Set(una.map(i => n(i)[k])).size > 1);
  const q = hay && !dist ? 2 * p : p, l = w(q); if (!l.length) return { a: r[una[0]] - 0.5, b: r[una[0] + p] - 0.5, C: 360, how: 'Solo se ve una vuelta completa: la leva puede quedar incompleta. Capture más tiempo.' };
  const err = i => { const v = []; for (let j = i; j < i + q; j++) if (!S.has(j) && !S.has(j + 1)) v.push(r[j + 1] - r[j]); return Math.max(...v) / Math.min(...v); };
  const i = l.map(x => [err(x), x]).reduce((a, x) => (x[0] < a[0] - 1e-3 ? x : a))[1];
  return { a: r[i] - 0.5, b: r[i + q] - 0.5, C: hay ? 720 : 360, how: q === 2 * p ? 'Dos vueltas del cigüeñal: la secuencia de dientes se repite.' : dist ? 'Un ciclo completo, medido entre dos repeticiones de la leva.' : 'Una vuelta del cigüeñal: la secuencia de dientes se repite.' };
}
function findCycle(crank, cams, teethHint = 0) {
  const r = crank ? flancos(crank).r : [], camR = cams.map(c => rises(c.bits, c.x0)).filter(x => x.length >= 2);
  if (r.length >= 4 && dientes(r).k.filter(v => v > 1).length > (r.length > 200 ? 3 : 0)) {
    // con señal de leva plana o sin flancos sigue contando que hay leva: el ciclo pedido es de 720°
    return conHuecos(r, cams.map(c => rises(c.bits, c.x0))) || { a: r[0] - 0.5, b: r.at(-1) - 0.5, C: 360, sure: false, how: 'No se ve una vuelta completa entre dos huecos. Ajuste las marcas a mano.' };
  }
  const mas = r.length >= 6 && conAnadidos(r, cams.map(c => rises(c.bits, c.x0))); if (mas) return mas;
  if (camR.length) {
    const c = camR.sort((a, b) => a.length - b.length)[0], iv = c.slice(1).map((x, i) => x - c[i]);
    const f = c.length === 2 ? { p: 1, i: 0 } : periodo(iv, 0.12);
    if (f && f.i + f.p < c.length) {
      let a = c[f.i], b = c[f.i + f.p];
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

/* ---------- archivos de osciloscopio ---------- */
// Cada marca escribe el CSV a su manera: PicoScope pone el nombre y debajo la unidad, Rigol una columna de índice y el
// intervalo aparte, Siglent y Tektronix varias líneas de datos del equipo, Keysight los canales como «1, 2».
const UNIDAD = /^\(?\s*([munpkµμ]?)(s|v|a|sec|seconds?|segundos?|volts?|voltios?|amps?|amperes?)\s*\)?$/i;
const escala = u => { const m = UNIDAD.exec((u || '').trim()); return m && /^s/i.test(m[2]) ? ({ m: 1e-3, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, n: 1e-9, p: 1e-12 })[m[1].toLowerCase()] || 1 : 0; };
const limpia = s => (s || '').trim().replace(/^["']+|["']+$/g, '').trim();
const MAXN = 2e6;   // muestras que se conservan; con más, se toma una de cada k
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  // el formato se decide con el principio y un trozo del medio del archivo
  const head = text.slice(0, 60000).split(/\r\n|\n|\r/).slice(0, 400), nl = /\r(?!\n)/.test(text.slice(0, 5000)) ? '\r' : '\n';
  const mid = text.length > 60000 ? text.slice(text.length >> 1, (text.length >> 1) + 8000).split(nl).slice(1, -1) : head.slice(Math.min(30, head.length >> 1));
  const sample = mid.map(l => l.trim()).filter(Boolean).slice(0, 60);
  let delim = ',';
  for (const d of ['\t', ';', ',', ' ']) { const c = sample.map(l => l.split(d).length); if (c.length && Math.min(...c) > 1 && Math.min(...c) === Math.max(...c)) { delim = d; break; } }
  const coma = delim === ';' || delim === '\t';
  const num = s => {
    s = limpia(s); if (!s) return NaN; if (coma) s = s.replace(',', '.');
    const v = Number(s); if (v === v) return v;
    return /^[+-]?\s*(∞|inf(inity)?)$/i.test(s) ? (s[0] === '-' ? -Infinity : Infinity) : NaN;   // PicoScope: señal fuera de escala
  };
  const split = l => l.trim().split(delim);
  // columnas que traen números en casi todas las filas de datos
  const cnt = {}; for (const l of sample) { const n = split(l).length; cnt[n] = (cnt[n] || 0) + 1; }
  const nf = +(Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || 0), rowsS = sample.map(split).filter(f => f.length === nf);
  const use = []; for (let c = 0; c < nf; c++) if (rowsS.filter(f => !Number.isNaN(num(f[c]))).length > rowsS.length * 0.6) use.push(c);
  if (!use.length || rowsS.length < 5) throw new Error('El archivo no tiene columnas de números. Expórtelo como CSV desde el programa del osciloscopio.');
  const est = text.length / (mid.reduce((a, l) => a + l.length + 1, 0) / Math.max(1, mid.length)), k = Math.max(1, Math.ceil(est / MAXN));
  const data = use.map(() => []), first = []; let i0 = 0, row = 0, started = false;
  while (i0 < text.length) {
    let i1 = text.indexOf(nl, i0); if (i1 < 0) i1 = text.length;
    if (!started || row % k === 0) {
      const f = split(text.slice(i0, i1));
      if (f.length >= nf || started) {
        const v = use.map(c => num(f[c] ?? ''));
        if (!started && f.length <= nf + 2 && v.every(x => x === x)) { started = true; row = 0; }
        if (!started) first.push(f); else if (v.some(x => x === x)) v.forEach((x, j) => data[j].push(x));
      } else first.push(f);
    }
    if (started) row++; i0 = i1 + 1;
  }
  const n = data[0].length; if (n < 20) throw new Error('No se encontraron columnas de señal.');
  // ¿la primera columna es el tiempo (o el número de muestra)?
  let t = null;
  if (use.length > 1) { const v = data[0]; let inc = true; for (let i = 1; i < n; i++) if (v[i] < v[i - 1]) { inc = false; break; } if (inc && v[n - 1] > v[0]) t = v; }
  // nombres y unidad: la última fila de texto antes de los datos que nombre todas las señales
  const sc = t ? use.slice(1) : use, first2 = first.map(f => f.map(limpia)); let names = null, u = 0;
  const con = s => /^(.*?)\s*[([]\s*([^)\]]+)[)\]]$/.exec(s || '');
  for (const f of first2) {
    const cells = sc.map(c => f[c] || ''), m = t && con(f[use[0]]);
    if (t && escala(f[use[0]])) u = escala(f[use[0]]); else if (m && escala(m[2])) u = escala(m[2]);
    if (cells.every(s => s && !UNIDAD.test(s) && !(/^[+-]?[\d.,]+(e[+-]?\d+)?$/i.test(s) && !/^\d{1,2}$/.test(s))) && !(f[0] && /^(record|sample|vertical|horizontal|model|serial|software|firmware|trigger|probe|analog|waveform)/i.test(f[0]))) names = cells.map(s => (/^\d+$/.test(s) ? 'CH' + s : con(s) && UNIDAD.test(con(s)[2]) ? con(s)[1] : s));
  }
  const top = head.slice(0, 40).join('\n'), src = /(?:^|\n)\s*"?source"?\s*[,;\t]\s*"?([\w ]+)/i.exec(top);
  if (!names && src && sc.length === 1) names = [src[1].trim()];
  // tiempo entre muestras, en segundos (0 si el archivo no dice la unidad)
  let dt = 0;
  const h = first2.findIndex(f => f.some(s => /^(t?increment|tinc)$/i.test(s)));
  if (h >= 0 && first2[h + 1]) dt = Math.abs(num(first2[h + 1][first2[h].findIndex(s => /^(t?increment|tinc)$/i.test(s))])) * k || 0;
  if (!dt && t) { if (!u && /(horizontal units"?\s*[,;\t]\s*"?s\b)|sample interval/i.test(top)) u = 1; dt = u * (t[n - 1] - t[0]) / (n - 1); }
  const cols = [];
  sc.forEach((_, j) => {
    const d = data[t ? j + 1 : j], ok = d.reduce((a, x) => a + (x === x), 0); if (ok < n * 0.9) return;
    cols.push({ name: names?.[j] || `Canal ${j + 1}`, vals: Float32Array.from(recorta(d)) });
  });
  if (!cols.length) throw new Error('No se encontraron columnas de señal.');
  if (cols.length > 1 && cols.every(c => c.name === cols[0].name)) cols.forEach((c, i) => (c.name = `Canal ${i + 1}`));   // Rigol viejo: «Voltage, Voltage»
  cols.dt = dt; cols.cada = k; return cols;
}
// Muestras fuera de escala (±∞) y huecos. Si la señal llega de a poco al límite, el límite es el máximo visto;
// si salta de golpe (señal cuadrada), se pone bien por encima para que el alto se distinga.
function recorta(d) {
  let lo = Infinity, hi = -Infinity, sat = false;
  for (const v of d) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } else if (v === v) sat = true;
  if (sat && lo > hi) { lo = 0; hi = 0; }
  const span = hi - lo, lim = s => {
    const b = []; for (let i = 1; i < d.length && b.length < 400; i++) if (d[i] === s && Number.isFinite(d[i - 1])) b.push(d[i - 1]);
    const m = b.length ? median(b) : s > 0 ? lo : hi, suave = span > 0 && (s > 0 ? m > lo + 0.7 * span : m < hi - 0.7 * span);
    const e = suave ? 0.02 * span : Math.max(4 * span, 4 * Math.abs(s > 0 ? hi : lo), 0.01); return s > 0 ? hi + e : lo - e;
  };
  const up = sat ? lim(Infinity) : 0, dn = sat ? lim(-Infinity) : 0; let last = d.find(Number.isFinite) ?? 0;
  return d.map(v => (last = v === Infinity ? up : v === -Infinity ? dn : v === v ? v : last));
}
function parseWAV(buf) {
  const dv = new DataView(buf), tag = o => String.fromCharCode(...[0, 1, 2, 3].map(i => dv.getUint8(o + i)));
  if (buf.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('No es un archivo WAV.');
  let o = 12, f = null, data = null;
  while (o + 8 <= dv.byteLength) {
    const id = tag(o), sz = dv.getUint32(o + 4, true);
    if (id === 'fmt ') f = { af: dv.getUint16(o + 8, true), ch: dv.getUint16(o + 10, true), sr: dv.getUint32(o + 12, true), bps: dv.getUint16(o + 22, true) };
    if (id === 'data') data = { o: o + 8, sz: Math.min(sz, dv.byteLength - o - 8) };
    o += 8 + sz + (sz & 1);
  }
  if (!f || !data) throw new Error('El WAV está incompleto.');
  const B = f.bps / 8, n = Math.floor(data.sz / (B * f.ch));
  const out = Array.from({ length: f.ch }, (_, c) => ({ name: `Canal ${c + 1}`, vals: Float32Array.from({ length: n }, (_, i) => {
    const p = data.o + (i * f.ch + c) * B;
    if (f.af === 3) return B === 4 ? dv.getFloat32(p, true) : dv.getFloat64(p, true);
    return B === 1 ? (dv.getUint8(p) - 128) / 128 : B === 2 ? dv.getInt16(p, true) / 32768 : B === 3 ? (dv.getUint8(p) | dv.getUint8(p + 1) << 8 | dv.getInt8(p + 2) << 16) / 8388608 : dv.getInt32(p, true) / 2147483648;
  }) }));
  out.dt = 1 / f.sr; return out;
}
function normalize(vals) { const lo = pct(vals, 0.01), hi = pct(vals, 0.99), s = hi - lo || 1; return Float32Array.from(vals, v => (v - lo) / s); }
// ¿Cuáles canales son de cigüeñal y leva? Junto a ellos se suele grabar la bobina, un inyector o la presión: se reconocen por el
// nombre del canal o porque sus flancos no se repiten. Los que quedan afuera se pueden elegir a mano.
const ES_CKP = /crank|\bckp\b|cig[uü]e|дпкв|коленвал/i, ES_CMP = /\bcams?\b|camshaft|\bcmp\b|leva|\btdc\b|\bcyp\b|дпрв|распредвал/i;
const OTRO = /coil|\bcop\b|ignit|spark|inject|current|corriente|pressure|presi[oó]n|vac(uum|[ií]o)|\bma[pf]\b|throttle|\btps\b|knock|detona|lambda|\bo2\b|batter|bater|fuel|bobina|encendido|chispa|inyect|зажиг|форсун|давлен|катушк/i;
function repite(s) {
  const r = rises(s.bits), iv = r.slice(1, 1500).map((x, i) => x - r[i]), n = iv.length; if (n < 8) return 1;
  let best = 0; for (let p = 1; p <= Math.min(130, n - 4) && best < 0.9; p++) { let ok = 0; for (let i = 0; i + p < n; i++) if (Math.abs(iv[i] - iv[i + p]) < 0.25 * Math.max(iv[i], iv[i + p])) ok++; best = Math.max(best, ok / (n - p)); }
  return best;
}
// Honda K20/K24: cigüeñal 12+1, leva de admisión con pulsos parejos y leva de escape con uno de más. Si la grabación no dice cuál es
// cuál, la pareja va primero (CH2 admisión, CH3 escape): así sincronizó una K24 en una ECU real.
function ordenHonda(usa) {
  if (usa.length !== 3) return usa;
  const r = rises(usa[0].bits), ex = anadidos(r), d = ex.slice(1).map((x, i) => x - ex[i]); if (!d.length || d.filter(x => x === 13).length < d.length * 0.8) return usa;
  const par = s => { const q = rises(s.bits), iv = q.slice(1).map((x, i) => x - q[i]); return iv.length > 2 && Math.min(...iv) > 0.7 * Math.max(...iv); };
  return !par(usa[1]) && par(usa[2]) ? [usa[0], usa[2], usa[1]] : usa;
}
function elige(list) {
  const c = list.filter(s => !s.flat), dice = s => s.name || '', no = c.filter(s => !ES_CKP.test(dice(s)) && !ES_CMP.test(dice(s)) && OTRO.test(dice(s)) || rises(s.bits).length >= 20 && repite(s) < 0.5);
  const n = s => rises(s.bits).length, l = (no.length < c.length ? c.filter(s => !no.includes(s)) : c).sort((a, b) => (ES_CKP.test(dice(b)) && !ES_CMP.test(dice(b))) - (ES_CKP.test(dice(a)) && !ES_CMP.test(dice(a))) || n(b) - n(a));
  let usa = l.slice(0, 3); if (!usa.slice(1).some(s => /intake|admisi|впуск|exhaust|escape|выпуск/i.test(dice(s)))) usa = ordenHonda(usa);
  if (usa[2] && /exhaust|escape|выпуск/i.test(dice(usa[1])) && /intake|admisi|впуск/i.test(dice(usa[2]))) usa.push(usa.splice(1, 1)[0]);   // la de admisión, primero
  usa.forEach((s, i) => (s.role = ['ckp', 'cmp1', 'cmp2'][i])); if (usa.length === 1 && ES_CMP.test(dice(usa[0])) && !ES_CKP.test(dice(usa[0]))) usa[0].role = 'cmp1';
  return usa;
}
// en una grabación, el cigüeñal es la columna con más flancos
function assignRoles(list) {
  const n = list.map(s => rises(s.bits).length), order = list.map((_, i) => i).sort((a, b) => n[b] - n[a]);
  order.forEach((i, k) => (list[i].role = ['ckp', 'cmp1', 'cmp2'][k] || 'cmp2'));
  return list;
}


// De una grabación larga se usa el tramo más parejo: unos tres ciclos. El resto (el arranque, una aceleración) no aporta al patrón.
function tramo(cols) {
  const n = cols[0].vals.length, k = Math.max(1, Math.ceil(n / MAXN)), g = [];
  for (const c of cols) { const v = k > 1 ? Float32Array.from({ length: Math.floor(n / k) }, (_, i) => c.vals[i * k]) : c.vals, x = { x0: 0, name: c.name, ...binarize(normalize(v)) }; if (!x.flat) g.push(x); }
  if (!g.length) return cols;
  const u = elige(g), y = findCycle(u.find(x => x.role === 'ckp'), u.filter(x => x.role !== 'ckp')), w = y ? (y.b - y.a) * k : 0;
  if (!y || y.sure === false || w * 6 > n) { if (k === 1) return cols; const o = cols.map(c => ({ ...c, vals: Float32Array.from({ length: Math.floor(n / k) }, (_, i) => c.vals[i * k]) })); o.dt = cols.dt * k; return o; }
  const i0 = Math.max(0, Math.round(y.a * k - w)), o = cols.map(c => ({ ...c, vals: c.vals.slice(i0, Math.round(i0 + 3.1 * w)) }));
  o.dt = cols.dt; const tot = n * cols.dt, ms = tot < 1, seg = v => (v * (ms ? 1000 : 1)).toFixed(ms ? 0 : 1).replace('.', ',') + (ms ? ' ms' : ' s');
  o.nota = cols.dt ? `La grabación dura ${seg(tot)}: se tomó el tramo más parejo, desde ${seg(i0 * cols.dt)}.` : 'La grabación es larga: se tomó el tramo más parejo.';
  return o;
}
// Formatos que no se pueden leer: se explica qué hacer en vez de fallar con un mensaje raro.
const CERRADO = { pssettings: 'PicoScope: solo guarda la configuración, no la señal', mat: 'MATLAB', h5: 'Keysight', tss: 'Tektronix', xlsx: 'Excel', xls: 'Excel', zip: 'ZIP: descomprímalo primero' };
async function leeUno(f) {
  const ext = (/\.([^.]+)$/.exec(f.name || '') || [])[1]?.toLowerCase();
  if (CERRADO[ext]) throw new Error(`No se puede abrir un .${ext} (${CERRADO[ext]}). Guarde la señal como CSV desde el programa del osciloscopio.`);
  if (f.size > 4e8) throw new Error('El archivo pasa de 400 MB. Exporte menos tiempo: con tres vueltas del motor alcanza.');
  const buf = await f.arrayBuffer(), b = new Uint8Array(buf, 0, Math.min(buf.byteLength, 4000));
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return parseWAV(buf);
  let c; try { c = F.leer(buf, ext); } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? new Error('El archivo está cortado o es de un modelo que todavía no se conoce. Guárdelo como CSV.') : e; }
  if (c) return c;
  const enc = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8';
  if (enc === 'utf-8' && b.includes(0)) throw new Error(`Todavía no se conoce ese formato${ext ? ' (.' + ext + ')' : ''}. Guárdelo como CSV desde el programa del osciloscopio.`);
  return parseCSV(new TextDecoder(enc).decode(buf));
}
// Un canal encendido y sin conectar graba solo el ruido del aparato: casi no se mueve al lado de los otros, y salta en cada muestra.
function conectados(cols) {
  const m = cols.map(c => { const v = c.vals, s = pct(v, 0.99) - pct(v, 0.01), k = Math.min(v.length - 1, 50000); let d = 0; for (let i = 0; i < k; i++) d += Math.abs(v[i + 1] - v[i]); return { s, r: s ? d / k / s : 1 }; }), M = Math.max(...m.map(x => x.s));
  const o = cols.filter((_, i) => m[i].s > 0.01 * M || m[i].r < 0.08); if (!o.length || o.length === cols.length) return cols; const q = cols.filter(c => !o.includes(c)).map(c => c.name); o.dt = cols.dt; o.cada = cols.cada;
  o.vacios = q; return o;
}
// Uno o varios archivos. Tektronix, LeCroy y Keysight guardan un canal en cada uno: se eligen juntos y se unen.
const conNota = c => { const o = tramo(c); if (c.vacios) { const t = c.vacios.length > 1 ? `Los canales ${c.vacios.join(', ')} no tenían señal y se dejaron afuera.` : `El canal ${c.vacios[0]} no tenía señal y se dejó afuera.`; o.nota = o.nota ? o.nota + ' ' + t : t; } return o; };
async function readFile(fs) {
  const l = Array.isArray(fs) ? fs : fs.length !== undefined && !fs.name ? [...fs] : [fs]; if (l.length === 1) return conNota(conectados(await leeUno(l[0])));
  if (l.length > 6) throw new Error('Elija como mucho seis archivos, uno por canal.');
  const p = []; for (const f of l) p.push(await leeUno(f));
  const dt = p[0].dt, n = Math.min(...p.map(c => c[0].vals.length)), m = Math.max(...p.map(c => c[0].vals.length));
  if (p.some(c => Math.abs((c.dt || 0) / (dt || 1) - (dt ? 1 : 0)) > 0.001) || n < m * 0.98) throw new Error('Esos archivos no son de la misma grabación: tienen distinto tiempo o cantidad de muestras.');
  const o = p.flatMap((c, i) => c.map(q => ({ name: c.length > 1 ? q.name : l[i].name.replace(/\.[^.]+$/, '').slice(0, 24), vals: q.vals.subarray(0, n) }))); o.dt = dt; return conNota(conectados(o));
}
const rpmOf = (a, b, C, dt) => (dt > 0 && b > a ? 60 * (C / 360) / ((b - a) * dt) : 0);
return { lineColor, extract, findSignals, leerImagen, graficos, finura, enderezar, rueda, buscarRueda, clamp, pct, sensor, binarize, rises, flancos, pulsesDeg, mapa, tramo, findCycle, normalize, assignRoles, elige, parseCSV, parseWAV, readFile, rpmOf };
})();
if (typeof module !== 'undefined') module.exports = { Captura };
