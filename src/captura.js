// SPDX-License-Identifier: GPL-3.0-or-later
// Señales medidas → pulsos, ciclo y columnas. Lo usan igual el Studio y la web, para que un mismo archivo dé lo mismo en los dos.
const Captura = (() => {
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
function pct(arr, q) {
  const step = Math.max(1, Math.floor(arr.length / 40000)), s = [];
  for (let i = 0; i < arr.length; i += step) if (Number.isFinite(arr[i])) s.push(arr[i]);
  s.sort((a, b) => a - b);
  return s.length ? s[clamp(Math.floor(q * s.length), 0, s.length - 1)] : 0;
}

/* ---------- señal → pulsos ---------- */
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
  // cuadrada (Hall): casi todas las muestras están arriba o abajo. En una inductiva el hueco queda a media altura y su ancho no significa nada.
  let c = 0, m = 0; for (let i = 0; i < sig.length; i += Math.max(1, sig.length >> 15)) { m++; if (Math.abs(sig[i] - a - span / 2) > span * 0.35) c++; }
  return { bits, flat, cuad: c > m * 0.8 };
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
  const r = rs.filter(x => x >= a && x < b); if (r.length < 10) return null;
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
  // candidatos: el primer diente después del hueco más grande de cada vuelta
  const g = []; for (let i = 1; i <= n; i++) if (k[i - 1] > 1 && !(k[i] > 1)) { let t = 0; for (let j = i - 1; j >= 0 && k[j] > 1; j--) t += k[j]; g.push({ i, t }); }
  const busca = q => {
    const w = [];
    for (const { i, t } of g) {
      if (i + q > n) continue;
      let ok = true; for (let j = i; ok && j + p < i + Math.max(q, 2 * p) && j + p < n; j++) if (k[j] !== k[j + p]) ok = false;
      if (!ok || g.some(o => o.i > i && o.i <= i + p && o.t > t)) continue;
      const h = i + (q >> 1), v = m.slice(i, i + q), lados = Math.abs(Math.log((r[h] - r[i]) / (r[i + q] - r[h])));
      w.push({ i, e: (q === 2 * p ? lados : 0) + 0.3 * (Math.max(...v) / Math.min(...v) - 1), c: cams.map(c => c.filter(x => x >= r[i] && x < r[i + q]).length).join() });
      if (w.length > 600) break;
    }
    if (!w.length) return -1;
    if (!largo && w.length < 4) return w[0].i;
    const cnt = {}; w.forEach(x => (cnt[x.c] = (cnt[x.c] || 0) + 1)); const moda = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
    return w.filter(x => x.c === moda).reduce((a, x) => (x.e < a.e - 1e-3 ? x : a)).i;
  };
  const cabe = q => { const i = busca(q); return i >= 0 ? i : !largo && q < r.length ? 0 : -1; };   // si no alcanza desde un hueco, desde el primer diente visible
  const two = cams.length ? cabe(2 * p) : -1; if (two >= 0) return { a: r[two] - 0.5, b: r[two + 2 * p] - 0.5, C: 720, how: 'Dos vueltas del cigüeñal: la secuencia de dientes se repite.' };
  const one = cabe(p);
  return one < 0 ? null : { a: r[one] - 0.5, b: r[one + p] - 0.5, C: 360, how: cams.length ? 'Solo se ve una vuelta completa: la leva puede quedar incompleta. Capture más tiempo.' : 'Una vuelta del cigüeñal: la secuencia de dientes se repite.' };
}
function findCycle(crank, cams, teethHint = 0) {
  const r = crank ? rises(crank.bits, crank.x0) : [], camR = cams.map(c => rises(c.bits, c.x0)).filter(x => x.length >= 2);
  if (r.length >= 4 && dientes(r).k.filter(v => v > 1).length > (r.length > 200 ? 3 : 0)) {
    // con señal de leva plana o sin flancos sigue contando que hay leva: el ciclo pedido es de 720°
    return conHuecos(r, cams.map(c => rises(c.bits, c.x0))) || { a: r[0] - 0.5, b: r.at(-1) - 0.5, C: 360, sure: false, how: 'No se ve una vuelta completa entre dos huecos. Ajuste las marcas a mano.' };
  }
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
// en una grabación, el cigüeñal es la columna con más flancos
function assignRoles(list) {
  const n = list.map(s => rises(s.bits).length), order = list.map((_, i) => i).sort((a, b) => n[b] - n[a]);
  order.forEach((i, k) => (list[i].role = ['ckp', 'cmp1', 'cmp2'][k] || 'cmp2'));
  return list;
}


/* ---------- .mt4 de MT Pro (Motor-Tester) ---------- */
// Formato deducido de una grabación real: cabecera, nombres en cp1251, y bloques de 256 muestras por canal de 12 bits
// (dos muestras en 3 bytes) con 12 bytes auxiliares al final de cada bloque. La escala del archivo es negativa: se invierte.
const RUSO = [[/распредвал/i, 'Leva'], [/коленвал/i, 'Cigüeñal'], [/форсун/i, 'Inyector'], [/зажиг|мпц/i, 'Encendido'], [/давлен/i, 'Presión']];
function parseMT4(buf) {
  const dv = new DataView(buf), b = new Uint8Array(buf), raro = () => new Error('Este .mt4 está organizado distinto a los conocidos. Expórtelo desde MT Pro como CSV.');
  if (b.length < 5000) throw raro();
  let o = 0, frames = 0;
  for (let i = 0x100; i < Math.min(65536, b.length - 5000) && !o; i++) if (dv.getUint32(i, true) === b.length - i - 4) o = i + 4;
  const total = b.length - o;
  for (let i = o - 5; o && i > o - 80 && !frames; i--) { const f = dv.getUint32(i, true); if (f > 4 && total % f === 0 && total / f > 200 && total / f < 70000) frames = f; }
  const fs = dv.getFloat64(0x41, true), fb = total / frames, util = fb - 12;
  if (!o || !frames || util % 384 || !(fs >= 100 && fs <= 1e9)) throw raro();
  const names = [];
  for (let q = 0x7f; q + 40 < o && names.length < 8; q += 263) { const l = b[q + 0] ? b[q + 1] - 0 : 0; if (!l || l > 24) break; names.push(new TextDecoder('windows-1251').decode(b.subarray(q + 2, q + 2 + l))); }
  // muestras seguidas; los canales van intercalados y su número es el que da la señal más continua
  const per = util / 3 * 2, N = per * frames, s = new Int16Array(N); let w = 0;
  for (let f = 0; f < frames; f++) for (let i = o + f * fb, e = i + util; i < e; i += 3) { s[w++] = -(b[i] | (b[i + 1] & 15) << 8); s[w++] = -(b[i + 2] | (b[i + 1] >> 4) << 8); }
  let nch = 0, best = Infinity; const err = [];
  for (const c of [1, 2, 4, 8]) { let e = 0, k = 0; for (let i = 0; i + c < N; i += 97) { e += Math.min(200, Math.abs(s[i + c] - s[i])); k++; } err.push([c, e / k]); best = Math.min(best, e / k); }
  nch = err.find(([, e]) => e <= best * 1.3 + 0.5)[0];
  const n = Math.floor(N / nch), cols = Array.from({ length: nch }, (_, c) => { const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = s[i * nch + c]; return { name: (RUSO.find(([re]) => re.test(names[c] || '')) || [])[1] || names[c] || `Canal ${c + 1}`, vals: v }; });
  cols.dt = 1 / fs; return cols;
}
// De una grabación larga se usa el tramo más parejo: unos tres ciclos. El resto (el arranque, una aceleración) no aporta al patrón.
function tramo(cols) {
  const n = cols[0].vals.length, k = Math.max(1, Math.ceil(n / MAXN)), g = [];
  for (const c of cols) { const v = k > 1 ? Float32Array.from({ length: Math.floor(n / k) }, (_, i) => c.vals[i * k]) : c.vals, x = { x0: 0, ...binarize(normalize(v)) }; if (!x.flat) g.push(x); }
  if (!g.length) return cols;
  assignRoles(g); const y = findCycle(g.find(x => x.role === 'ckp'), g.filter(x => x.role !== 'ckp')), w = y ? (y.b - y.a) * k : 0;
  if (!y || y.sure === false || w * 6 > n) { if (k === 1) return cols; const o = cols.map(c => ({ ...c, vals: Float32Array.from({ length: Math.floor(n / k) }, (_, i) => c.vals[i * k]) })); o.dt = cols.dt * k; return o; }
  const i0 = Math.max(0, Math.round(y.a * k - w)), o = cols.map(c => ({ ...c, vals: c.vals.slice(i0, Math.round(i0 + 3.1 * w)) }));
  o.dt = cols.dt; const seg = v => v.toFixed(1).replace('.', ',');
  o.nota = cols.dt ? `La grabación dura ${seg(n * cols.dt)} s: se tomó el tramo más parejo, desde ${seg(i0 * cols.dt)} s.` : 'La grabación es larga: se tomó el tramo más parejo.';
  return o;
}
// Formatos cerrados de cada marca: se explica cómo exportar en vez de fallar con un mensaje raro.
const CERRADO = { psdata: 'PicoScope', psd: 'PicoScope', wfm: 'Tektronix o Rigol', isf: 'Tektronix', trc: 'LeCroy', bin: 'Rigol, Siglent o Keysight', h5: 'Keysight', mat: 'MATLAB', tss: 'Tektronix', xlsx: 'Excel', xls: 'Excel' };
async function readFile(f) {
  const ext = (/\.([^.]+)$/.exec(f.name || '') || [])[1]?.toLowerCase();
  if (CERRADO[ext]) throw new Error(`.${ext} es un formato propio (${CERRADO[ext]}). Guárdelo como CSV desde ese programa y abra el CSV.`);
  if (f.size > 4e8) throw new Error('El archivo pasa de 400 MB. Exporte menos tiempo: con tres vueltas del motor alcanza.');
  const buf = await f.arrayBuffer(), b = new Uint8Array(buf, 0, Math.min(buf.byteLength, 4000));
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return tramo(parseWAV(buf));
  if (String.fromCharCode(...b.subarray(0, 5)) === 'MTPRO') return tramo(parseMT4(buf));
  const enc = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : 'utf-8';
  if (enc === 'utf-8' && b.includes(0)) throw new Error('El archivo no es texto. Expórtelo como CSV desde el programa del osciloscopio.');
  return tramo(parseCSV(new TextDecoder(enc).decode(buf)));
}
const rpmOf = (a, b, C, dt) => (dt > 0 && b > a ? 60 * (C / 360) / ((b - a) * dt) : 0);
return { clamp, pct, binarize, rises, pulsesDeg, mapa, parseMT4, tramo, findCycle, normalize, assignRoles, parseCSV, parseWAV, readFile, rpmOf };
})();
if (typeof module !== 'undefined') module.exports = { Captura };
