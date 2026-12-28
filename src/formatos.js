// SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy
// Lee los archivos propios de cada osciloscopio y devuelve columnas [{name, vals}] con .dt (segundos entre muestras).
// Las estructuras de Rigol, Siglent, Tektronix, Keysight y LeCroy siguen las que documenta RigolWFM, de Scott Prahl
// (https://github.com/scottprahl/RigolWFM, licencia BSD de 3 cláusulas, copia en licencias/RigolWFM.txt). Las de MT Pro,
// USB Autoscope y PicoScope se dedujeron de grabaciones reales. Interesan la forma, la polaridad y el tiempo, no los voltios exactos.
const Formatos = (() => {
const txt = (b, o, n) => { let s = ''; for (let i = o; i < o + n && b[i]; i++) s += String.fromCharCode(b[i]); return s.trim(); };
const col = (name, vals) => ({ name, vals });
const listo = (cols, dt) => { cols = cols.filter(c => c && c.vals.length); if (!cols.length) throw new Error('El archivo no trae señales analógicas.'); cols.dt = dt > 0 && dt < 10 ? dt : 0; return cols; };
const f32 = (n, f) => { const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = f(i); return v; };
const cabe = (b, fin) => { if (!(fin <= b.length)) throw new Error('El archivo está cortado o incompleto. Vuelva a copiarlo del osciloscopio.'); };

/* ---------- inflate (deflate, zlib y gzip) ---------- */
// Propio porque estos archivos traen datos detrás del bloque comprimido, y el del navegador no lo admite.
function tabla(len) {
  const c = new Uint16Array(16), sig = new Uint16Array(16), sym = new Uint16Array(len.length); for (const l of len) c[l]++; c[0] = 0;
  for (let i = 1; i < 16; i++) sig[i] = sig[i - 1] + c[i - 1]; len.forEach((l, i) => { if (l) sym[sig[l]++] = i; });
  // búsqueda directa de 9 bits; los códigos más largos van uno a uno
  const rap = new Uint8Array(512), val = new Uint16Array(512); let cod = 0, k = 0;
  for (let l = 1; l <= 9; l++) { for (let i = 0; i < c[l]; i++, k++, cod++) { let r = 0; for (let q = 0; q < l; q++) r |= ((cod >> q) & 1) << (l - 1 - q); for (; r < 512; r += 1 << l) { rap[r] = l; val[r] = sym[k]; } } cod <<= 1; }
  return { c, sym, rap, val };
}
const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
function inflar(b, p, tam = 0) {
  let out = new Uint8Array(tam || 1 << 16), n = 0, bits = 0, nb = 0; const malo = () => { throw new Error('Los datos comprimidos están dañados.'); };
  const pide = k => { while (nb < k) { if (p >= b.length + 4) malo(); bits |= (b[p++] || 0) << nb; nb += 8; } }, lee = k => { if (!k) return 0; pide(k); const v = bits & ((1 << k) - 1); bits >>>= k; nb -= k; return v; };
  const dec = t => {
    pide(15); const e = t.rap[bits & 511]; if (e) { const v = t.val[bits & 511]; bits >>>= e; nb -= e; return v; }
    let cod = 0, pri = 0, i = 0, w = bits; for (let l = 1; l < 16; l++) { cod |= w & 1; w >>>= 1; const c = t.c[l]; if (cod - c < pri) { bits >>>= l; nb -= l; return t.sym[i + cod - pri]; } i += c; pri = (pri + c) << 1; cod <<= 1; } return malo();
  };
  const crece = k => { if (n + k > out.length) { const q = new Uint8Array(Math.max(out.length * 2, n + k)); q.set(out); out = q; } };
  let fijo; for (let fin = 0; !fin;) {
    fin = lee(1); const tipo = lee(2); let L, D;
    if (tipo === 0) { const s = nb & 7; bits >>>= s; nb -= s; const len = lee(16); lee(16); while (nb >= 8 && nb) { p--; nb -= 8; } bits = nb = 0; if (p + len > b.length) malo(); crece(len); out.set(b.subarray(p, p + len), n); n += len; p += len; continue; }
    if (tipo === 1) { fijo = fijo || [tabla(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), tabla(Array(30).fill(5))]; [L, D] = fijo; }
    else if (tipo === 2) {
      const hl = lee(5) + 257, hd = lee(5) + 1, hc = lee(4) + 4, cl = Array(19).fill(0); for (let i = 0; i < hc; i++) cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = lee(3);
      const t = tabla(cl), len = []; while (len.length < hl + hd) { const s = dec(t); if (s < 16) len.push(s); else { const v = s === 16 ? len.at(-1) : 0; let k = s === 16 ? 3 + lee(2) : s === 17 ? 3 + lee(3) : 11 + lee(7); while (k--) len.push(v); } }
      L = tabla(len.slice(0, hl)); D = tabla(len.slice(hl, hl + hd));
    } else malo();
    for (;;) {
      const s = dec(L); if (s < 256) { if (n === out.length) crece(1); out[n++] = s; continue; } if (s === 256) break; if (s > 285) malo();
      const len = LB[s - 257] + lee(LX[s - 257]), q = dec(D), d = DB[q] + lee(DX[q]); if (!(d <= n)) malo(); crece(len); for (let i = 0; i < len; i++, n++) out[n] = out[n - d];
    }
  }
  p -= nb >> 3; return { datos: n === out.length ? out : out.slice(0, n), fin: p };
}
function gunzip(b, o, tam) {
  if (b[o] !== 0x1F || b[o + 1] !== 0x8B || b[o + 2] !== 8) throw new Error('Bloque comprimido desconocido.');
  const fl = b[o + 3]; let p = o + 10; if (fl & 4) p += 2 + b[p] + (b[p + 1] << 8); if (fl & 8) while (b[p++]); if (fl & 16) while (b[p++]); if (fl & 2) p += 2; return inflar(b, p, tam).datos;
}

/* ---------- PicoScope .psdata ---------- */
// Bloques gzip y un XML que dice dónde está cada canal, su escala y el tiempo. De los datos del vehículo y del cliente
// que guarda PicoScope solo se leen los nombres de los canales.
function psdata(b, dv) {
  const raro = new Error('Este .psdata es de una versión que todavía no se conoce. En PicoScope use Guardar como → CSV.'), base = 0x54;
  let x; try { let o = base + dv.getUint32(12, true); const lim = o + 4096; while (o < lim && !(b[o] === 0x1F && b[o + 1] === 0x8B && b[o + 2] === 8)) o++; x = new TextDecoder().decode(gunzip(b, o)); } catch { throw raro; }
  const val = (s, k) => (new RegExp('<' + k + '\\s+value="([^"]*)"').exec(s) || [])[1], cap = [];
  for (const buf of x.split(/<buffer>/).slice(1)) {
    const chs = [];
    for (const m of buf.matchAll(/<timechunk>([\s\S]*?)<\/timechunk>[\s\S]*?<values[^>]*>([\s\S]*?)<\/values>(?=([\s\S]{0,900}))/g)) {
      const tr = [...m[2].matchAll(/<binary>([\s\S]*?)<\/binary>/g)].map(q => ({ o: +val(q[1], 'offset'), n: +val(q[1], 'uncompressedlength'), c: +val(q[1], 'compressedlength'), t: val(q[1], 'compressiontype') }));
      const r = [...((/<scaledrange>[\s\S]*?<\/scaledrange>/.exec(m[3]) || [''])[0]).matchAll(/<value value="([^"]*)"/g)].map(q => +q[1]);
      if (tr.length) chs.push({ dt: +val(m[1], 'interval'), tr, s: r.length > 1 && r[1] < r[0] ? -1 : 1, n: tr.reduce((a, q) => a + q.n, 0) });
    }
    if (chs.length) cap.push(chs);
  }
  if (!cap.length) throw raro;
  // si se guardaron varias pantallas, la más larga
  const chs = cap.reduce((a, c) => (c[0].n > a[0].n ? c : a)), nom = [];
  const t = new TextDecoder().decode(b.subarray(Math.min(b.length, base + dv.getUint32(12, true)))), cs = /<channels[^>]*>([\s\S]*?)<\/channels>/.exec(t);
  if (cs) for (const c of cs[1].split('<channel>').slice(1)) nom[+val(c, 'Nnum')] = (/<strings[^>]*>\s*<value value="([^"]*)"/.exec(c) || [])[1];
  try {
    return listo(chs.map((c, i) => {
      const v = new Float32Array(c.n / 2); let k = 0, last = 0;
      for (const q of c.tr) { const d = /gzip/i.test(q.t) ? gunzip(b, base + q.o, q.n) : b.slice(base + q.o, base + q.o + q.n), s = new Int16Array(d.buffer, d.byteOffset, d.length >> 1); for (const w of s) v[k++] = last = w === -32768 ? last : w * c.s; }
      const L = String.fromCharCode(65 + i), n = (nom[i] || '').replace(/&amp;/g, '&'); return col(n && !/^(channel|canal)\b/i.test(n) ? `${L}: ${n}` : `Canal ${L}`, v);
    }), chs[0].dt);
  } catch { throw raro; }
}

/* ---------- Rigol, Keysight / Agilent: .bin con cabecera «RG» o «AG» ---------- */
function rgag(b, dv) {
  const ver = txt(b, 2, 2), L = ver === '03'; let p = L ? 12 : 8; const n = dv.getUint32(p, true); p += 4; const cols = []; let dt = 0;
  for (let i = 0; i < Math.min(n, 64) && p + 140 <= b.length; i++) {
    const hs = dv.getUint32(p, true), tipo = dv.getUint32(p + 4, true), nb = dv.getUint32(p + 8, true), inc = dv.getFloat64(p + 32, true), nom = txt(b, p + 56 + 56, 16), seg = hs >= 140 ? dv.getUint32(p + 136, true) : 0; p += hs;
    for (let k = 0; k < nb && p + 12 <= b.length; k++) {
      const ds = dv.getUint32(p, true), bt = dv.getUint16(p + 4, true), bp = dv.getUint16(p + 6, true), sz = L ? Number(dv.getBigUint64(p + 8, true)) : dv.getUint32(p + 8, true); p += ds; cabe(b, p + sz);
      if (k === 0 && tipo !== 6 && bt >= 1 && bt <= 3 && bp === 4 && (b[0] === 0x52 || seg <= 1)) { const q = p; dt = dt || inc; if (Math.abs(inc / dt - 1) < 1e-6) cols.push(col(/^\d$/.test(nom) ? 'CH' + nom : nom || `CH${cols.length + 1}`, f32(sz / 4, j => { const v = dv.getFloat32(q + j * 4, true); return Number.isFinite(v) ? v : 0; }))); }
      p += sz;
    }
  }
  return listo(cols, dt);
}

/* ---------- Rigol .wfm ---------- */
const u8 = (b, o, n, s = 1, paso = 1) => { cabe(b, o + (n - 1) * paso + 1); return f32(n, i => s * b[o + i * paso]); };
function rigolE(b, dv) {   // DS1000D/E: el código baja cuando sube el voltaje
  const roll = dv.getUint32(20, true), sk = roll ? roll + 2 : 0, v = [0, 1].map(i => { const o = 34 + 24 * i; return { on: b[o + 15], inv: b[o + 16] }; });
  const n1 = dv.getUint32(28, true), n2 = dv.getUint32(232, true) || n1, fs = dv.getFloat32(100, true); let p = 276; const cols = [];
  [n1, n2].forEach((n, i) => { if (v[i].on) { cols.push(col(`CH${i + 1}`, u8(b, p, n - sk, v[i].inv ? 1 : -1))); p += n; } }); return listo(cols, 1 / fs);
}
function rigolC(b, dv) {   // DS1000C/CA/CD
  const n = dv.getUint32(28, true), cols = []; let p = 256 + (b[0] === 0xA5 ? 16 : 0);
  for (let i = 0; i < 2; i++) { const o = 36 + 24 * i; if (b[o + 13]) { cols.push(col(`CH${i + 1}`, u8(b, p, n, b[o + 14] ? 1 : -1))); p += n; } } return listo(cols, 1 / dv.getFloat32(100, true));
}
function rigolB(b, dv) {   // DS1000B
  const n = dv.getUint32(60, true), O = 68, cols = [];
  for (let i = 0; i < 4; i++) { const o = O + 24 * i; if (b[o + 14]) cols.push(col(`CH${i + 1}`, u8(b, 420 + n * i, n, b[o + 15] ? 1 : -1))); } return listo(cols, 1 / dv.getFloat32(O + 96 + 16, true));
}
function rigolZ(b, dv) {   // DS1000Z y MSO1000Z: canales entrelazados al revés
  const m = b[64 + 24], on = [0, 1, 2, 3].map(i => !!(m >> i & 1)), k = on.filter(Boolean).length; if (!k) throw new Error('El archivo no trae señales analógicas.');
  const st = k === 3 ? 4 : k, H = 64 + 28 + 20 + 4, prof = dv.getUint32(H, true), fs = dv.getFloat32(H + 4, true) * 1e9, ch = H + 8, T = ch + 4 * 28 + 12, p = dv.getUint32(T + 12, true) + dv.getUint32(T + 8, true), n = Math.floor(prof / st), cols = []; cabe(b, p + n * st);
  // con analizador lógico encendido y un solo canal, los bytes van de a cuatro
  let off1 = 0, paso = st, largo = n; if (k === 1 && n % 4 === 0) { const log = q => { const s = new Set(); for (let i = q; i < n; i += 4) { s.add(b[p + i]); if (s.size > 8) return false; } return [...s].every(v => !(v & (v - 1))); }; if (log(0) && log(2)) { off1 = 1; paso = 4; largo = n / 4; } }
  let vistos = 0; on.forEach((e, i) => { if (!e) return; const off = st === 2 ? (vistos ? 0 : 1) : st === 4 ? 3 - i : off1; vistos++; cols.push(col(`CH${i + 1}`, u8(b, p + off, largo, b[ch + 28 * i + 16] ? -1 : 1, paso))); }); return listo(cols, 1 / fs);
}
function rigol24(b, dv) {   // DS2000 y DS4000
  if (/^(DS|MSO)4/.test(txt(b, 4, 20))) {
    const m = b[64], O = 68, fs = dv.getFloat32(100, true), ch = 124, n = dv.getUint32(268, true), cols = [];
    for (let i = 0; i < 4; i++) if (m >> i & 1) cols.push(col(`CH${i + 1}`, u8(b, dv.getUint32(O + 4 * i, true), n, b[ch + 28 * i + 16] ? -1 : 1))); return listo(cols, 1 / fs);
  }
  const m = b[64], inter = b[65] & 1, O = 68, fs = dv.getFloat32(96, true), ch = 120, T = ch + 112, z = dv.getUint32(T + 16, true), n = dv.getUint32(T + 20, true), of = i => dv.getUint32(O + 4 * i, true) + z, cols = [];
  const inv = i => { const o = ch + 28 * i; return (b[o] === 1 ? b[o + 16] : b[o + 17]) === 1 ? -1 : 1; };
  if (inter) { const i = m & 1 ? 0 : 1, h = n >> 1; cabe(b, of(1) + h); cols.push(col(`CH${i + 1}`, f32(h * 2, j => inv(i) * b[of(j & 1) + (j >> 1)]))); }
  else for (let i = 0; i < 4; i++) if (m >> i & 1) cols.push(col(`CH${i + 1}`, u8(b, of(i), n, inv(i))));
  return listo(cols, 1 / fs);
}
function rigolDHO(b, dv) {   // DHO800 / DHO1000 (.wfm)
  let p = 24, d8 = false; const esc = {};
  for (;;) {
    cabe(b, p + 12); const id = dv.getUint16(p, true), tipo = dv.getUint16(p + 2, true), com = dv.getUint16(p + 6, true), len = dv.getUint16(p + 8, true); p += 12; if (!len && !com) break;
    if (id >= 1 && id <= 4) { let c; try { c = inflar(b, p + 2).datos; } catch { c = b.slice(p, p + len); } if (tipo === DHO8 || tipo === DHO1) { if (tipo === DHO8) d8 = true; (esc[tipo] = esc[tipo] || {})[id] = c.length > 9 ? new DataView(c.buffer, c.byteOffset).getBigInt64(1, true) < 0n ? -1 : 1 : 1; } } p += len;
  }
  const fin = p; while (p < b.length && !b[p]) p++;
  for (let s = p; s > Math.max(p - 4, fin - 1); s--) { cabe(b, s + 40); const t = Number(dv.getBigUint64(s, true)), q = dv.getUint32(s + 24, true), r = Math.round(t / q); if (q && q === dv.getUint32(s + 28, true) && r >= 1 && r <= 4) { p = s; break; } }
  const n = dv.getUint32(p + 24, true), k = Math.round(Number(dv.getBigUint64(p, true)) / n), inc = dv.getUint32(p + 16, true) * (d8 ? 8e-10 : 1e-8); if (!(k >= 1 && k <= 4)) throw new Error('Este .wfm de Rigol está organizado distinto. Guárdelo como CSV.');
  p += 40; cabe(b, p + n * k * 2); const e = esc[d8 ? DHO8 : DHO1] || {}; return listo(Array.from({ length: k }, (_, i) => col(`CH${i + 1}`, f32(n, j => (e[i + 1] || 1) * dv.getUint16(p + (j * k + i) * 2, true)))), inc);
}
const DHO1 = 9, DHO8 = 5;

/* ---------- Siglent .bin ---------- */
const MAG = m => 10 ** (3 * (m - 8));   // de yocto (0) a yotta (16)
function siglent(b, dv) {
  const u = o => dv.getUint32(o, true), v = u(0), esc = o => dv.getFloat64(o, true) * MAG(u(o + 8)), bit = o => u(o) === 0 || u(o) === 1, unid = o => { const x = dv.getFloat64(o, true); return Number.isFinite(x) && x > 0 && u(o + 8) <= 16; };
  let on, n, fs, dat, anc = 1, be = false;
  if ((v === 2 || v === 3) && [4, 8, 12, 16].every(bit) && unid(492)) { on = [4, 8, 12, 16]; n = u(488); fs = esc(492); dat = 2048; anc = b[608] ? 2 : 1; be = v === 3 && b[609] === 1; }
  else if (v >= 4 && v <= 9 && [8, 12, 16, 20].every(bit) && unid(496)) { on = [8, 12, 16, 20]; n = u(492); fs = esc(496); dat = u(4); anc = b[612] ? 2 : 1; be = b[613] === 1; }
  else if (v === 5 && b.length > 7074 && unid(7058)) { on = [118, 240, 404, 568]; n = u(7048); fs = esc(7058); dat = 2048; }
  else if ([0, 4, 8, 12].every(bit) && unid(248)) { on = [0, 4, 8, 12]; n = u(244); fs = esc(248); dat = 2048; }
  else return null;
  const cols = []; let p = dat; on.forEach((o, i) => { if (u(o) !== 1) return; const q = p; cabe(b, q + n * anc); cols.push(col(`C${i + 1}`, f32(n, j => (anc === 1 ? b[q + j] : dv.getUint16(q + 2 * j, !be))))); p += n * anc; });
  return listo(cols, 1 / fs);
}

/* ---------- Tektronix .isf y .wfm, LeCroy .trc: un canal por archivo ---------- */
function isf(b, dv) {
  const cab = txt(b, 0, Math.min(b.length, 8192)), i = cab.search(/:?CURV[E]?\s*#/i), g = b.indexOf(0x23, i < 0 ? 0 : i), c = {}; if (g < 0) throw new Error('Este .isf no trae la curva.');
  for (const f of cab.slice(0, g).split(';')) { const m = /^:?(?:[A-Z]+:)*([A-Z_]+)\s+(.*)$/i.exec(f.trim()); if (m) c[m[1].toUpperCase().slice(0, 5)] = m[2].replace(/^"|"$/g, ''); }
  const k = b[g + 1] - 48, p = g + 2 + k, by = +(c.BYT_N || 2), le = /LSB/i.test(c.BYT_O || 'MSB'), uns = /RP/i.test(c.BN_FM || c.BN_F || 'RI'), env = /ENV/i.test(c.PT_FM || c.PT_F || ''), tot = Math.min(+txt(b, g + 2, k) || Infinity, b.length - p), s = (+(c.YMULT || c.YMU || 1)) < 0 ? -1 : 1, n = Math.floor(tot / by);
  const lee = j => s * (by === 1 ? (uns ? b[p + j] : dv.getInt8(p + j)) : uns ? dv.getUint16(p + 2 * j, le) : dv.getInt16(p + 2 * j, le)), dt = +(c.XINCR || c.XIN || 0);
  return listo([col((/Ch\d|Math\d?|Ref\w?/i.exec(c.WFID || c.WFI || '') || ['CH1'])[0].toUpperCase(), env ? f32(n >> 1, j => (lee(2 * j) + lee(2 * j + 1)) / 2) : f32(n, lee))], env ? dt * 2 : dt);
}
function tekwfm(b, dv) {
  const le = b[0] === 0x0F, ver = txt(b, 3, 7), v = +ver.slice(-1); if (!/^WFM#00[123]$/.test(ver)) throw new Error('Este .wfm de Tektronix es de un modelo antiguo. Guárdelo como .isf o CSV.');
  const u = o => dv.getUint32(o, le), d = o => dv.getFloat64(o, le), by = b[15] || 2, cur = dv.getInt32(16, le), nom = txt(b, 40, 32), pd = v === 3 ? 8 : 4;
  // cabecera: 78 bytes de archivo, 90 (v1: 88) hasta la primera dimensión explícita, y dos dimensiones de cada clase
  const E = 78 + (v === 1 ? 88 : 90), eL = 8 + 8 + 4 + 20 + 32 + 8 + 20 + 8 + 20 + 8 + pd + 16, iL = 8 + 8 + 4 + 20 + 32 + 4 + 8 + 20 + 8 + pd + 16, I = E + 2 * eL, C = I + 2 * iL + 24 + 24, fmt = dv.getInt32(E + 72, le);
  const ini = u(C + 14), fin = u(C + 18), p = cur + ini, n = Math.floor((fin - ini) / by), esc = d(E) < 0 ? -1 : 1, tipo = dv.getInt32(78 + 44, le); if (!(n > 0) || n > 1e9) throw new Error('Este .wfm de Tektronix está organizado distinto. Guárdelo como CSV.'); cabe(b, p + n * by);
  if (by === 1 && tipo === 6) throw new Error('Este archivo solo trae canales digitales.');
  const R = { 0: j => dv.getInt16(p + 2 * j, le), 1: j => dv.getInt32(p + 4 * j, le), 2: j => u(p + 4 * j), 4: j => dv.getFloat32(p + 4 * j, le), 5: j => d(p + 8 * j), 6: j => b[p + j], 7: j => dv.getInt8(p + j), 8: j => dv.getInt8(p + j) }[fmt]; if (!R) throw new Error('Este .wfm de Tektronix usa un formato de muestra desconocido.');
  return listo([col(nom || 'CH1', f32(n, j => esc * R(j)))], d(I));
}
function lecroy(b) {
  const W = [...'WAVEDESC'].map(c => c.charCodeAt(0)); let o = -1; for (let i = 0; i < Math.min(b.length - 350, 100000); i++) if (W.every((c, k) => b[i + k] === c) && b[i + 34] < 2) { o = i; break; } if (o < 0) return null;
  b = b.subarray(o); const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[34] === 1, L = k => dv.getInt32(k, le), w = dv.getUint16(32, le) === 1, v1 = /1_0/.test(txt(b, 16, 16)), S = v1 ? LC1 : LC2;
  const p = L(36) + L(40) + L(44) + (v1 ? 0 : L(48) + L(52)), n = Math.min(L(S.n), Math.floor(L(S.w) / (w ? 2 : 1))); if (!(n > 0)) throw new Error('El .trc no trae muestras.'); cabe(b, p + n * (w ? 2 : 1));
  const g = dv.getFloat32(S.g, le) < 0 ? -1 : 1, src = dv.getUint16(S.s, le) + (v1 ? 0 : 1); return listo([col(`C${src >= 1 && src <= 4 ? src : 1}`, f32(n, j => g * (w ? dv.getInt16(p + 2 * j, le) : dv.getInt8(p + j))))], dv.getFloat32(S.h, le));
}
const LC2 = { w: 60, n: 116, g: 156, h: 176, s: 344 }, LC1 = { w: 48, n: 92, g: 120, h: 134, s: 296 };

/* ---------- .mt4 de MT Pro (Motor-Tester) ---------- */
// Formato deducido de grabaciones reales: cabecera, nombres en cp1251, y bloques de 256 muestras por canal de 12 bits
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
/* ---------- .mwf de USB Autoscope ---------- */
// Formato deducido de grabaciones reales: «Mw» + cabecera (muestras por segundo, canales, nombres cada 82 bytes) y «Pd» + datos
// comprimidos con deflate. Adentro van, con los canales intercalados, las diferencias entre una muestra y la siguiente en 16 bits.
function parseMWF(buf) {
  const dv = new DataView(buf), b = new Uint8Array(buf), raro = () => new Error('Este .mwf está organizado distinto a los conocidos. Expórtelo como CSV o WAV desde USB Autoscope.');
  if (b.length < 400) throw raro();
  // algunas versiones dejan en 0 la cantidad de canales (Accent 2005): entonces la dice el largo de la cabecera, 82 bytes por canal
  const o = 6 + dv.getUint32(2, true), fs = dv.getUint32(10, true), nch = dv.getUint16(18, true) || (o - 0x1E) / 82;
  if (o + 30 > b.length || b[o] !== 0x50 || b[o + 1] !== 0x64 || !Number.isInteger(nch) || nch < 1 || nch > 16 || o !== 0x1E + 82 * nch || fs < 10 || fs > 1e9) throw raro();
  const size = dv.getUint32(o + 2, true), total = dv.getUint32(o + 10, true), fin = o + 6 + size - 4;
  if (fin > b.length || total % (2 * nch) || total > 1.5e9) throw raro();
  let d; try { d = inflar(b, o + 18, total).datos; } catch { throw raro(); }
  if (d.length !== total) throw raro();
  const s = new Int16Array(d.buffer, 0, total / 2), n = s.length / nch, cols = [];
  for (let c = 0; c < nch; c++) {
    const v = new Float32Array(n); let a = 0; for (let i = 0; i < n; i++) v[i] = a = (a + s[i * nch + c]) << 16 >> 16;
    const q = 0x1E + 82 * c; let l = 0; while (l < 40 && b[q + l]) l++;
    cols.push({ name: new TextDecoder('windows-1251').decode(b.subarray(q, q + l)).trim() || `Canal ${c + 1}`, vals: v });
  }
  cols.dt = 1 / fs; return cols;
}

/* ---------- qué archivo es: por su contenido, no por el nombre ---------- */
function leer(buf, ext) {
  const b = new Uint8Array(buf), dv = new DataView(buf), m = txt(b, 0, 10); if (b.length < 64) { if (/^(psdata|wfm|bin|isf|trc|mt4|mwf)$/.test(ext)) cabe(b, 64); return null; }
  if (m.startsWith('MTPRO')) return parseMT4(buf);
  if (m.startsWith('Mw') && ext === 'mwf') return parseMWF(buf);
  if (m.startsWith('JWWD') || ext === 'psdata') return psdata(b, dv);
  if (/^(RG|AG)\d\d/.test(m)) return rgag(b, dv);
  if (b[0] === 0x0F && b[1] === 0x0F || b[0] === 0xF0 && b[1] === 0xF0) return tekwfm(b, dv);
  if (/^:?(WFMP|BYT|CURV)/i.test(m) || ext === 'isf') return isf(b, dv);
  if (b[0] === 1 && b[1] === 0xFF && b[2] === 0xFF && b[3] === 0xFF) return rigolZ(b, dv);
  if (b[1] === 0xA5 && b[2] === 0x38 && !b[3]) return rigol24(b, dv);
  if (b[1] === 0xA5 && b[2] === 0xA4 && b[3] === 1) return rigolB(b, dv);
  if (b[0] === 0xA5 && b[1] === 0xA5 && !b[2] && !b[3] && ext === 'wfm') return esE(b, dv) ? rigolE(b, dv) : rigolC(b, dv);
  if (b[1] === 0xA5 && !b[2] && !b[3] && ext === 'wfm') return rigolC(b, dv);
  if (ext === 'wfm') return rigolDHO(b, dv);
  const L = lecroy(b); if (L) return L;
  return ext === 'bin' ? siglent(b, dv) : null;
}
// DS1000E y DS1000C empiezan igual: se distinguen por el tamaño que tendría cada uno
const esE = (b, dv) => { const n = dv.getUint32(28, true), k = (b[49] ? 1 : 0) + (b[73] ? 1 : 0); return k > 0 && b.length >= 276 + k * n; };
return { leer, inflar, gunzip };
})();
if (typeof module !== 'undefined') module.exports = { Formatos };
