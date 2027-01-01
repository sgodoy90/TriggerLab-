import { deflateRawSync, gzipSync, deflateSync } from 'node:zlib';
import fmtMod from '../../src/formatos.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/js/trace.js';
const measure = (img, list) => list.map(s => { const { sig } = T.extract(img, s.box, s.color); return { role: s.role, x0: s.box.x0, ...T.binarize(sig) }; });

test('captura de osciloscopio → 36-2 + leva 1, sin ayuda', () => {
  const img = T.sampleScope(), found = T.findSignals(img);
  assert.equal(found.length, 2);
  const s = T.assignRoles(measure(img, found));
  const c = T.findCycle(s.find(x => x.role === 'ckp'), s.filter(x => x.role !== 'ckp'));
  assert.equal(c.C, 720);
  const p = T.toPattern(s, c.a, c.b, c.C);
  assert.equal(p.label, '36-2 + leva 1');
  assert.ok(p.err < 1.5, `error ${p.err}`);
});
const csvOf = (n, f) => 't;A;B\n' + Array.from({ length: n }, (_, i) => `${String(i / 1000).replace('.', ',')};${f(i).join(';').replace(/\./g, ',')}`).join('\n');
const run = cols => { const s = T.assignRoles(cols.map(c => ({ x0: 0, ...T.binarize(T.normalize(c.vals)) }))), c = T.findCycle(s.find(x => x.role === 'ckp'), s.filter(x => x.role !== 'ckp')); return { c, p: T.toPattern(s, c.a, c.b, c.C) }; };
test('CSV con coma decimal: 60-2 + leva', () => {
  const cols = T.parseCSV(csvOf(6000, i => { const t = i / 20, k = Math.floor(t) % 60; return [k >= 58 ? 0 : t % 1 < .5 ? 5 : 0, (t % 120) > 30 && (t % 120) < 60 ? 4.8 : 0.2]; }));
  assert.equal(cols.length, 2);
  assert.equal(run(cols).p.label, '60-2 + leva 1');
});
test('36-2-2-2: varios huecos por vuelta', () => {
  const gaps = new Set([16, 17, 28, 29, 34, 35]);
  const { p, c } = run([{ vals: Float32Array.from({ length: 5000 }, (_, i) => { const t = i / 24; return gaps.has(Math.floor(t) % 36) ? 0 : t % 1 < .5 ? 1 : 0; }) }]);
  assert.equal(c.C, 360); assert.equal(p.label, '36-6');
});
test('distribuidor 4 + 1 en 720°', () => {
  const { p } = run(T.parseCSV(csvOf(5000, i => { const d = (i * .4) % 720; return [d % 180 < 90 ? 5 : 0, d > 127.5 && d < 142.5 ? 5 : 0]; })));
  assert.equal(p.cycle, 720); assert.equal(p.label, '4/720 + leva 1');
});
test('VR senoidal 24-1', () => {
  const { p } = run([{ vals: Float32Array.from({ length: 4000 }, (_, i) => { const t = i / 30; return Math.floor(t) % 24 === 23 ? 0 : Math.sin(t * 2 * Math.PI); }) }]);
  assert.equal(p.label, '24-1');
});

/* ---------- archivos como los escribe cada osciloscopio ---------- */
// 60-2 a 800 rpm + una leva; 200 ms
const K = 8000, DT = .2 / K, sq = t => ((t / .075 * 60) % 60 < 58 && (t / .075 * 60) % 1 < .5 ? 5 : .1), lv = t => { const d = (t / .15 * 720) % 720; return d >= 60 && d < 240 ? 4.9 : .05; };
const filas = f => Array.from({ length: K }, (_, i) => f(i * DT, sq(i * DT), lv(i * DT), i)).join('\r\n') + '\r\n';
const meta = ['Record Length,8000', 'Sample Interval,2.5e-05', 'Trigger Point,1', '', '', '', 'Source,CH1', 'Vertical Units,V', '', '', 'Horizontal Units,s'];
const ARCH = {
  'PicoScope': ['Channel A', 'Time,Channel A,Channel B\r\n(ms),(V),(V)\r\n\r\n' + filas((t, a, b) => `${(t * 1e3).toFixed(8)},${a.toFixed(8)},${b}`)],
  'PicoScope en español': ['Canal A', '\uFEFFTiempo;Canal A;Canal B\r\n(ms);(V);(V)\r\n\r\n' + filas((t, a, b) => `${(t * 1e3).toFixed(6)};${a};${b}`.replace(/\./g, ','))],
  'PicoScope fuera de escala': ['Channel A', 'Time,Channel A,Channel B\r\n(ms),(V),(V)\r\n\r\n' + filas((t, a, b) => `${(t * 1e3).toFixed(6)},${a > 1 ? '∞' : a},${b}`)],
  'Rigol': ['CH1', 'X,CH1,CH2,Start,Increment,\r\nSequence,Volt,Volt,-1.0e-01,2.5e-05\r\n' + filas((t, a, b, i) => `${i},${a.toExponential(2)},${b.toExponential(2)},`)],
  'Rigol nuevo': ['CH1', 'Time(s),CH1(V),CH2(V)\r\n' + filas((t, a, b) => `${(t - .1).toExponential(6)},${a},${b}`)],
  'Siglent': ['CH1', 'Record Length,Analog:8000\r\nSample Interval,Analog:2.5E-05\r\nVertical Units,CH1:V CH2:V\r\nModel Number,SDS1104X-E\r\nSource,CH1,CH2\r\nSecond,Volt,Volt\r\n' + filas((t, a, b) => `${(t - .1).toFixed(8)},${a},${b}`)],
  'Tektronix TDS': ['CH1', filas((t, a, b, i) => (meta[i] ? meta[i] + ',,' : ',,,') + `${(t - .1).toFixed(8)},${a}`)],
  'Tektronix MSO': ['CH1', 'Model,MSO24\r\nHorizontal Units,s\r\nSample Interval,2.5E-5\r\n\r\nLabel,,\r\nTIME,CH1,CH2\r\n' + filas((t, a, b) => `${(t - .1).toExponential(6)},${a},${b}`)],
  'Keysight': ['CH1', 'x-axis,1,2\r\nsecond,Volt,Volt\r\n' + filas((t, a, b) => `${(t - .1).toExponential(7)},+${a},+${b}`)],
};
for (const [marca, [canal, txt]] of Object.entries(ARCH)) test(`CSV de ${marca}: nombres, rueda y rpm`, () => {
  const cols = T.parseCSV(txt), { p, c } = run(cols);
  assert.equal(cols[0].name, canal); assert.equal(cols[0].vals.length, K);
  assert.equal(p.label, cols.length > 1 ? '60-2 + leva 1' : '60-2');
  assert.ok(Math.abs(T.rpmOf(c.a, c.b, c.C, cols.dt) - 800) < 8, `rpm ${T.rpmOf(c.a, c.b, c.C, cols.dt)}`);
});
test('arranque real: inductivo con ruido, desnivel y velocidad que sube y baja', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - .5);
  let fi = 0; const ck = [], cm = [];
  for (let i = 0; i < 60000; i++) {
    const w = 1 + .18 * Math.sin(fi * 2 * 2 * Math.PI); fi += w * 220 / 60 * 2e-5;    // 220 rpm, dos compresiones por vuelta
    const z = (fi * 36) % 36, d = (fi * 360) % 720;
    ck.push((z < 35 ? Math.sin(z * 2 * Math.PI) * w : 0) * 1.5 + .4 + rnd() * .15); cm.push((d > 100 && d < 130 ? 4.7 : .2) + rnd() * .2);
  }
  const { p, c } = run([{ vals: Float32Array.from(cm) }, { vals: Float32Array.from(ck) }]);
  assert.equal(p.label, '36-1 + leva 1'); assert.ok(Math.abs(T.rpmOf(c.a, c.b, c.C, 2e-5) - 220) < 12);
});
test('los formatos cerrados dicen cómo exportar', async () => {
  const f = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => Uint8Array.from(bytes).buffer });
  await assert.rejects(T.readFile(f('motor.psdata', [1, 2])), /cortado/); await assert.rejects(T.readFile(f('motor.h5', [1, 2])), /Keysight.*CSV/); await assert.rejects(T.readFile(f('raro.xyz', Array(200).fill(0))), /CSV/);
  await assert.rejects(T.readFile(f('x.csv', [80, 0, 0, 1, 2, 3])), /CSV/);
  const u16 = new Uint8Array(Buffer.from('\uFEFF' + ARCH['Rigol nuevo'][1], 'utf16le'));
  assert.equal(run(await T.readFile(f('u.csv', u16))).p.label, '60-2 + leva 1');
});

/* ---------- .mt4 de MT Pro: archivo armado con la misma estructura que uno real ---------- */
function mt4(seg) {
  const fs = 50000, frames = Math.ceil(seg * fs / 256), o = 0x905, b = new Uint8Array(o + frames * 780).fill(128), dv = new DataView(b.buffer); b.fill(0, 0, o);
  b.set(Buffer.from('MTPRO4\r\n')); dv.setFloat64(0x41, fs, true); dv.setUint32(o - 4, frames * 780, true); dv.setUint32(o - 0x28, frames, true);
  const cp = s => [...s].map(c => c.charCodeAt(0) - 0x410 + 0xC0);
  [['Распредвал', 0x7f], ['Коленвал', 0x7f + 263]].forEach(([n, q]) => { b[q] = 4; b[q + 1] = n.length; b.set(cp(n), q + 2); });
  let fi = 0; for (let f = 0; f < frames; f++) for (let i = 0; i < 256; i++) {
    const t = (f * 256 + i) / fs, rpm = t < 1 ? 0 : t < 2 ? 200 + 1200 * (t - 1) : 800 + 600 * Math.exp(-(t - 2) * 2); fi += rpm / 60 / fs;
    // rueda como la del Honda: 57 dientes parejos y uno ancho dentro del hueco
    const z = (fi * 60) % 60, ck = z < 57 ? z % 1 < .46 : z >= 58.2 && z < 59.43, d = (fi * 360) % 720, cm = (d > 178 && d < 201) || (d > 359.5 && d < 536) || (d > 564 && d < 716);
    const A = cm ? 1447 : 2045, B = ck ? 165 : 1990, p = o + f * 780 + i * 3; b[p] = A & 255; b[p + 1] = (A >> 8) | (B >> 8) << 4; b[p + 2] = B & 255;
  }
  return { name: 'motor.mt4', size: b.length, arrayBuffer: async () => b.buffer };
}
test('.mt4 largo: nombres, tramo parejo, 60-2 con el diente ancho y tres pulsos de leva', async () => {
  const cols = await T.readFile(mt4(12)); assert.deepEqual(cols.map(c => c.name), ['Leva', 'Cigüeñal']); assert.match(cols.nota, /tramo más parejo/);
  const { p, c } = run(cols); assert.equal(p.label, '60-2 + leva 3'); assert.equal(p.cycle, 720);
  const ch1 = p.d.map(v => v & 1).join(''); assert.equal((ch1 + ch1).match(/0001110(?=1)/g)?.length >= 2, true, 'diente ancho en su lugar');
  assert.ok(Math.abs(T.rpmOf(c.a, c.b, c.C, cols.dt) - 800) < 40);
});
test('un .mt4 cortado o distinto avisa', async () => {
  const f = mt4(1), buf = (await f.arrayBuffer()).slice(0, 90001); await assert.rejects(T.readFile({ ...f, arrayBuffer: async () => buf }), /CSV/);
});

/* ---------- imágenes sin IA ---------- */
const lienzo = (w, h, bg) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) data.set([...bg, 255], i * 4); return { data, width: w, height: h, p(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < w && y < h) data.set(c, (y * w + x) * 4); } }; };
function pantalla(bg, c1, c2, giro = 0) {
  const W = 1300, I = lienzo(W, 700, bg), tr = (f, c, a, b) => { let v0 = f(0); for (let x = 0; x < W; x++) { const v = f(x / W * 2.7), y = b - (b - a) * v - x * giro, z = b - (b - a) * v0 - x * giro; for (let q = Math.min(y, z); q <= Math.max(y, z) + 2; q++) { I.p(x, q, c); } v0 = v; } };
  tr(t => ((t * 36) % 36 < 34 && (t * 36) % 1 < .5 ? 1 : 0), c1, 90, 310); tr(t => ((t * 360) % 720 > 200 && (t * 360) % 720 < 260 ? 1 : 0), c2, 430, 660); return I;
}
for (const [n, ...a] of [['dos señales del mismo color', [0, 0, 0], [255, 230, 0], [255, 230, 0]], ['blanco y negro', [255, 255, 255], [20, 20, 20], [20, 20, 20]], ['foto torcida', [8, 10, 14], [230, 210, 30], [30, 200, 220], .02]])
  test(`imagen sin IA: ${n}`, () => { const s = T.leerImagen(pantalla(...a)); assert.equal(s.length, 2); const c = T.findCycle(s.find(x => x.role === 'ckp'), s.filter(x => x.role !== 'ckp')); assert.equal(T.toPattern(s, c.a, c.b, c.C).label, '36-2 + leva 1'); });
test('imagen sin IA: foto con grano, y un color justo entre dos tonos', () => {
  const I = pantalla([30, 31, 35], [110, 230, 130], [230, 100, 190]); let z = 7; const az = () => (z = z * 16807 % 2147483647) / 2147483647 - .5;
  for (let i = 0; i < I.data.length; i++) if (i % 4 !== 3) I.data[i] += (az() + az() + az()) * 16 + ((i % 4) === 2 ? (i / 4 % 1300) / 60 : 0);
  const s = T.leerImagen(I); assert.equal(s.length, 2); const c = T.findCycle(s.find(x => x.role === 'ckp'), s.filter(x => x.role !== 'ckp')); assert.equal(T.toPattern(s, c.a, c.b, c.C).label, '36-2 + leva 1');
});
test('foto de una rueda sin IA: 36-2-2-2 inclinada y descentrada', () => {
  const I = lienzo(1000, 760, [50, 52, 56]), hu = new Set([0, 1, 12, 13, 30, 31]);
  for (let y = 0; y < 760; y++) for (let x = 0; x < 1000; x++) { const dx = x - 530, dy = (y - 360) / .9, r = Math.hypot(dx, dy), t = ((Math.atan2(dy, dx) / 2 / Math.PI + 1) % 1) * 36, k = Math.floor(t); if (r > 60 && (r < 250 || (r < 290 && !hu.has(k) && t % 1 < .5))) { const g = 150 + x * .06; I.p(x, y, [g, g, g + 5]); } }
  const q = T.buscarRueda(I); assert.equal(q.posiciones, 36); assert.deepEqual(q.huecos, [16, 17, 22, 23, 34, 35]);
});
test('una captura no se confunde con una rueda, ni al revés', () => {
  const g = lienzo(900, 600, [40, 40, 44]); for (let i = 0; i < 60000; i++) g.p((i * 7919) % 900, (i * 104729) % 600, [90 + i % 90, 80, 70]);
  const q = T.buscarRueda(g); assert.ok(!q || q.puntos < .72, `ruido ${q?.puntos}`); assert.equal(T.leerImagen(g).length, 0);
});

test('.mwf de USB Autoscope: 60-2 inductivo + leva de cuatro ventanas', async () => {
  const fs = 50000, n = 100000, d = new Int16Array(n * 2); let p0 = 0, p1 = 0;
  for (let i = 0; i < n; i++) { const fi = i / fs * 800 / 60, z = (fi * 60) % 60, g = (fi * 360) % 720, a = [[90, 224], [270, 405], [548, 584], [729 - 720, 45]].some(([x, y]) => g > x && g < y) ? 3280 : 0, b = Math.round(-25 + (z < 58 ? 80 * Math.sin(z * 2 * Math.PI) : 0)); d[2 * i] = a - p0; d[2 * i + 1] = b - p1; p0 = a; p1 = b; }
  const z = deflateRawSync(Buffer.from(d.buffer)), o = 0x1E + 164, b = Buffer.alloc(o + 18 + z.length + 40); b.write('Mw'); b.writeUInt32LE(o - 6, 2); b.writeUInt32LE(fs, 10); b.writeUInt16LE(2, 18); b.write('in1', 0x1E); b.write('in2', 0x70);
  b.write('Pd', o); b.writeUInt32LE(z.length + 16, o + 2); b.writeUInt32LE(d.byteLength, o + 10); z.copy(b, o + 18);
  const f = q => ({ name: 'x.mwf', size: q.length, arrayBuffer: async () => q.buffer.slice(q.byteOffset, q.byteOffset + q.length) }), cols = await T.readFile(f(b)); assert.deepEqual(cols.map(c => c.name), ['in1', 'in2']);
  const { p, c } = run(cols); assert.equal(p.label, '60-2 + leva 4'); assert.ok(Math.abs(T.rpmOf(c.a, c.b, c.C, cols.dt) - 800) < 5);
  const m = Buffer.from(b); m.fill(255, o + 30, o + 200); await assert.rejects(T.readFile(f(m)), /CSV/);
  // el número del byte 18 no es la cantidad de canales (hay grabaciones con 0 y con 5): vale el largo de la cabecera
  const v = Buffer.from(b); v.writeUInt16LE(7, 8); v.writeUInt16LE(0, 18); const w = await T.readFile(f(v)); assert.deepEqual(w.map(c => c.name), ['in1', 'in2']); assert.equal(run(w).p.label, '60-2 + leva 4');
  const x = Buffer.from(v); x.writeUInt32LE(o - 5, 2); await assert.rejects(T.readFile(f(x)), /CSV/);
});

// Nissan MR20DD: 16 dientes y 2 faltantes cada media vuelta, en bajo; dos levas de 1, 2, 2 y 1 pulsos, y un canal encendido sin conectar
test('rueda que se repite cada media vuelta, con dos levas y un canal sin conectar', async () => {
  const fs = 125000, n = 38200, dt = 60 / 1500, A = [[111, 131], [146, 165], [291, 311], [326, 345], [471, 491], [651, 671]], B = [[34, 52], [179, 197], [213, 231], [359, 377], [539, 557], [702, 719]]; let x = 5; const az = () => (x = x * 48271 % 2147483647) % 21, en = (l, g) => l.some(([a, b]) => g > a && g < b);
  const c = [A, B, null, 0].map(() => new Float32Array(n)); for (let i = 0; i < n; i++) { const g = (i / fs / dt * 360 + 97) % 720, z = (g / 10) % 18; c[0][i] = en(A, g) ? 320 : 5600; c[1][i] = en(B, g) ? 320 : 5600; c[2][i] = az() - 40; c[3][i] = z < 16 && z % 1 < .3 ? 320 : 5400; }
  const csv = 'Time,in1,in2,in3,in4\n(s),(V),(V),(V),(V)\n' + Array.from({ length: n }, (_, i) => [(i / fs).toFixed(6), ...c.map(q => q[i])].join(',')).join('\n'), cols = await T.readFile(arch('q.csv', Buffer.from(csv)));
  assert.deepEqual(cols.map(q => q.name), ['in1', 'in2', 'in4']); assert.match(cols.nota, /in3 no tenía señal/); const { p, c: y } = run(cols); assert.equal(y.C, 720); assert.equal(p.label, '36-4 + leva 6+6'); assert.ok(Math.abs(T.rpmOf(y.a, y.b, y.C, cols.dt) - 1500) < 15);
});

test('captura de la pantalla entera: ubica el gráfico entre menús y textos', () => {
  const a = pantalla([0, 0, 0], [230, 160, 90], [240, 240, 240]), I = lienzo(1700, 900, [250, 250, 250]);
  for (let y = 0; y < 900; y++) for (let x = 0; x < 1700; x++) { if (y < 50) I.p(x, y, [225, 230, 236]); else if (y > 860) I.p(x, y, [20, 70, 140]); else if (x < 200) I.p(x, y, (y >> 3) % 5 ? [214, 226, 240] : [40, 40, 40]); else if (x >= 210 && x < 1510 && y >= 70 && y < 770) { const o = ((y - 70) * 1300 + x - 210) * 4; I.p(x, y, a.data.subarray(o, o + 3)); } else if (x > 1540 && y % 40 < 8 && x % 7 < 3) I.p(x, y, [120, 120, 120]); }
  const s = T.leerImagen(I); assert.equal(s.length, 2); const c = T.findCycle(s.find(x => x.role === 'ckp'), s.filter(x => x.role !== 'ckp')); assert.equal(T.toPattern(s, c.a, c.b, c.C).label, '36-2 + leva 1'); assert.ok(s[0].box.x0 >= 205 && s[0].box.x1 <= 1512); assert.ok(T.finura(s) > 8);
});

/* ---------- archivos propios de cada osciloscopio ---------- */
const FS = 50000, NN = 10000, CK = i => { const z = (i / FS * 800 / 60 * 60) % 60; return z < 58 && z % 1 < .5 ? 200 : 60; }, CM = i => { const d = (i / FS * 800 / 60 * 360) % 720; return d > 60 && d < 240 ? 190 : 70; };
const arch = (name, b) => ({ name, size: b.length, arrayBuffer: async () => new Uint8Array(b).buffer }), lee2 = async (l, rueda = '60-2 + leva 1') => { const c = await T.readFile(l), { p, c: y } = run(c); assert.equal(p.label, rueda); assert.ok(Math.abs(T.rpmOf(y.a, y.b, y.C, c.dt) - 800) < 8); return c; };
test('inflate propio: igual a zlib, con cualquier contenido', () => {
  const { inflar, gunzip } = fmtMod.Formatos; let x = 1; const az = Buffer.from(Array.from({ length: 70000 }, () => (x = x * 48271 % 2147483647) & 255)), txt = Buffer.from('señal de cigüeñal y leva '.repeat(3000)), on = Buffer.from(Array.from({ length: 50000 }, (_, i) => 128 + 100 * Math.sin(i / 9)));
  for (const d of [az, txt, on, Buffer.alloc(5), Buffer.alloc(0)]) for (const level of [0, 1, 6, 9]) { const z = deflateRawSync(d, { level }), r = inflar(new Uint8Array(Buffer.concat([z, Buffer.from('cola')])), 0); assert.ok(d.equals(Buffer.from(r.datos))); assert.equal(r.fin, z.length); assert.ok(d.equals(Buffer.from(gunzip(new Uint8Array(gzipSync(d, { level })), 0)))); }
  assert.throws(() => inflar(new Uint8Array(az), 0));
});
test('PicoScope .psdata: canales con su nombre, sin tocar los datos del cliente', async () => {
  const g = [CK, CM].map(f => gzipSync(Buffer.from(Int16Array.from({ length: NN }, (_, i) => (f(i) - 128) * 100).buffer))); let of = 0;
  const xml = '\uFEFF<?xml version="1.0"?><settings><buffers collection="True"><buffer>' + g.map(z => { const t = `<timechunk><start value="0" /><interval value="${1 / FS}" /><count value="${NN}" /></timechunk></collectiontimearray><values collection="True"><valuechunk><binary><uncompressedlength value="${NN * 2}" /><offset value="${of}" /><compressiontype value="gzip" /><compressedlength value="${z.length}" /></binary></valuechunk></values><scaledrange><min><value value="-20" /></min><max><value value="20" /></max></scaledrange>`; of += z.length; return t; }).join('') + '</buffer></buffers></settings>';
  const info = '<settings><vehicleid value="SECRETO" /><channels collection="True"><channel><Nnum value="0" /><names><strings culture="en"><value value="CRANK SENSOR" /></strings></names></channel><channel><Nnum value="1" /></channel></channels></settings>', h = Buffer.alloc(0x54); h.write('JWWD'); h.writeUInt32LE(of, 12);
  const c = await lee2(arch('auto.psdata', Buffer.concat([h, ...g, Buffer.alloc(88), gzipSync(Buffer.from(xml)), Buffer.from('TIMF' + info)]))); assert.deepEqual(c.map(x => x.name), ['A: CRANK SENSOR', 'Canal B']); assert.ok(!JSON.stringify(c.map(x => x.name)).includes('SECRETO'));
});
test('Rigol y Keysight .bin, Siglent .bin', async () => {
  const bin = (m, v) => { const L = v === '03', o = [Buffer.from(m + v), Buffer.alloc(L ? 8 : 4), Buffer.from([2, 0, 0, 0])]; [CK, CM].forEach((f, k) => { const h = Buffer.alloc(140), d = Buffer.alloc(L ? 16 : 12), x = Buffer.from(Float32Array.from({ length: NN }, (_, i) => f(i) / 30).buffer); h.writeUInt32LE(140); h.writeUInt32LE(1, 4); h.writeUInt32LE(1, 8); h.writeUInt32LE(NN, 12); h.writeDoubleLE(1 / FS, 32); h.write('CH' + (k + 1), 112); d.writeUInt32LE(d.length); d.writeUInt16LE(1, 4); d.writeUInt16LE(4, 6); d.writeUInt32LE(x.length, 8); o.push(h, d, x); }); return Buffer.concat(o); };
  for (const [m, v] of [['RG', '01'], ['RG', '03'], ['AG', '10']]) assert.deepEqual((await lee2(arch('a.bin', bin(m, v)))).map(c => c.name), ['CH1', 'CH2']);
  const s = Buffer.alloc(2048 + 2 * NN); s.writeUInt32LE(2); s.writeUInt32LE(1, 4); s.writeUInt32LE(1, 8); s.writeUInt32LE(NN, 488); s.writeDoubleLE(FS / 1000, 492); s.writeUInt32LE(9, 500); for (let i = 0; i < NN; i++) { s[2048 + i] = CK(i); s[2048 + NN + i] = CM(i); } await lee2(arch('s.bin', s));
});
test('Tektronix .isf y LeCroy .trc: un canal por archivo, se abren juntos', async () => {
  const isf = f => Buffer.concat([Buffer.from(`:WFMPRE:BYT_NR 1;BIT_NR 8;ENCDG BIN;BN_FMT RI;BYT_OR MSB;NR_PT ${NN};WFID "Ch1, DC";PT_FMT Y;XINCR ${1 / FS};YMULT 0.02;:CURVE #5${NN}`), Buffer.from(Int8Array.from({ length: NN }, (_, i) => f(i) - 128).buffer)]);
  const c = await lee2([arch('CKP.isf', isf(CK)), arch('CMP.isf', isf(CM))]); assert.deepEqual(c.map(x => x.name), ['CKP', 'CMP']);
  const trc = f => { const h = Buffer.alloc(346), d = Buffer.from(Int8Array.from({ length: NN }, (_, i) => f(i) - 128).buffer); h.write('WAVEDESC'); h.write('LECROY_2_3', 16); h.writeUInt16LE(1, 34); h.writeInt32LE(346, 36); h.writeInt32LE(NN, 60); h.writeInt32LE(NN, 116); h.writeFloatLE(.1, 156); h.writeFloatLE(1 / FS, 176); return Buffer.concat([Buffer.from('#9000010346'), h, d]); };
  await lee2([arch('a.trc', trc(CK)), arch('b.trc', trc(CM))]);
  await assert.rejects(T.readFile([arch('a.trc', trc(CK)), arch('b.isf', Buffer.from(String(isf(CM)).slice(0, 4000)))]), /misma grabación|cortado/);
});
test('Rigol DS1000Z .wfm: canales entrelazados', async () => {
  const b = Buffer.alloc(4000 + 2 * NN); b.set([1, 0xFF, 0xFF, 0xFF]); b[88] = 3; b.writeUInt32LE(2 * NN, 116); b.writeFloatLE(FS / 1e9, 120); b.writeUInt32LE(1000, 256); b.writeUInt32LE(3000, 260); for (let i = 0; i < NN; i++) { b[4000 + 2 * i + 1] = CK(i); b[4000 + 2 * i] = CM(i); }
  assert.deepEqual((await lee2(arch('z.wfm', b))).map(c => c.name), ['CH1', 'CH2']); await assert.rejects(T.readFile(arch('z.wfm', b.subarray(0, 9000))), /cortado/);
});
test('inductivo con el primer diente corrido: usa el flanco limpio', () => {
  const v = Float32Array.from({ length: 30000 }, (_, i) => { const z = (i / 90) % 60; if (z >= 57.95 || z < .45) return z < .45 ? .9 * Math.max(0, (z - .3) / .15) : 0; return z < 57.5 ? Math.cos((z - .5) * 2 * Math.PI) : Math.cos((z - .5) * 2 * Math.PI); }), l = [{ x0: 0, ...T.binarize(T.normalize(v)) }]; T.assignRoles(l);
  const y = T.findCycle(l[0], []), p = T.toPattern(l, y.a, y.b, y.C); assert.equal(p.label, '60-2');
});

test('cada señal sale solo por la salida de su sensor: Hall en CH1–CH3, inductivo en CH4–CH6, y si no se sabe, en las dos', async () => {
  const { firma } = await import('../src/js/catalogo.js'), N = 7200, V = 2.6;
  const senal = f => { const sig = Float32Array.from({ length: N }, (_, i) => f(i / N * V)); return Object.assign({ x0: 0, x1: N, sig: T.normalize(Array.from(sig)) }); }, z = t => (t * 36) % 36;
  const hall = senal(t => (z(t) < 34 && z(t) % 1 < 0.5 ? 5 : 0)), vr = senal(t => (z(t) < 34 ? Math.sin(z(t) * 2 * Math.PI) * 8 : 0)), leva = senal(t => (t % 2 > 0.3 && t % 2 < 0.8 ? 5 : 0));
  for (const s of [hall, vr, leva]) Object.assign(s, T.binarize(s.sig, s));
  assert.equal(T.sensor(hall), 'hall'); assert.equal(T.sensor(vr), 'vr'); assert.equal(T.sensor(leva), 'hall');
  const usa = p => [1, 2, 3, 4, 5, 6].filter(c => p.d.some(v => T.Core.bit(v, c))).join(), a = N / V * 0.1, b = a + N / V * 2, p = (ck, sc, sl) => T.toPattern([{ ...ck, role: 'ckp', sen: sc }, { ...leva, role: 'cmp1', sen: sl }], a, b, 720);
  assert.equal(usa(p(hall, 'hall', 'hall')), '1,2'); assert.equal(usa(p(vr, 'vr', 'hall')), '2,4'); assert.equal(usa(p(hall, 'dos', 'dos')), '1,2,4,5');
  assert.equal(firma(p(hall, 'hall', 'hall')), firma(p(hall, 'dos', 'dos')));      // el mismo trigger, por cualquier salida, no se publica dos veces
});

test('dientes añadidos: Honda K24 12+1 con leva 4+1 y leva 4, en 720° y no en media vuelta', () => {
  const N = 11000, V = 3.4, baja = (g, l) => l.some(([a, b]) => g >= a && g < b);   // medido de una CR-V: los dientes bajan la señal
  const hace = f => { const s = { x0: 0, x1: N, sig: T.normalize(Array.from({ length: N }, (_, i) => (f(((i / N * V * 360) + 95) % 720) ? 0 : 5))) }; return Object.assign(s, T.binarize(s.sig, s), { sen: 'hall' }); };
  const ck = hace(g => { const v = g % 360; return v % 30 >= 24.6 || (v >= 5.1 && v < 10); });
  const l1 = hace(g => baja(g, [[111, 132], [291, 312], [471, 492], [651, 672]])), l2 = hace(g => baja(g, [[121.6, 152.3], [301.3, 332], [355.6, 370.4], [481.5, 512], [662, 692.5]]));
  const s = [ck, l1, l2]; T.assignRoles(s); const y = T.findCycle(ck, [l1, l2]), p = T.toPattern(s, y.a, y.b, y.C);
  assert.equal(y.C, 720); assert.ok(Math.abs((y.b - y.a) / N * V - 2) < 0.01, 'dos vueltas'); assert.equal(p.label, '12+1 + leva ' + (s[1].role === 'cmp1' ? '4+5' : '5+4')); assert.ok(p.err < 1.6);
  assert.equal(T.Core.wheelLabel({ ...p, cycle: 720 }).crank, 1);
  // sin nombres, la leva pareja (admisión) va en CH2 y la de 4+1 (escape) en CH3; si el archivo dice cuál es cuál, manda el archivo
  assert.deepEqual(T.elige([ck, l2, l1]).map(x => [x.role, x === ck ? 'ck' : x === l1 ? 'par' : '4+1']), [['ckp', 'ck'], ['cmp1', 'par'], ['cmp2', '4+1']]);
  assert.equal(T.elige([ck, { ...l2, name: 'INTAKE CAM' }, { ...l1, name: 'EXHAUST CAM' }])[1].name, 'INTAKE CAM');
  // una sola leva de 1 pulso por cada 7 dientes: 6+1 de distribuidor; sin leva: una vuelta
  assert.equal(T.findCycle(ck, []).C, 360);
});

test('la bobina y el ruido no se toman por el cigüeñal, y un pico de chispa no es un diente', () => {
  let z = 9; const rnd = () => ((z = z * 16807 % 2147483647) / 2147483647), N = 60000, V = 3, hace = (name, f) => { const s = { name, x0: 0, x1: N, sig: T.normalize(Array.from({ length: N }, (_, i) => f(i / N * V, i))) }; return Object.assign(s, T.binarize(s.sig, s)); };
  const pico = i => i % 7001 < 4 && i > 100, crank = (t, i) => (pico(i) ? 0 : (t * 36) % 36 < 34 && (t * 36) % 1 < .5 ? 5 : 0), cam = (t, i) => (pico(i) ? 0 : t % 2 > .4 && t % 2 < .9 ? 0 : 5), coil = () => rnd() * .1;
  for (const [a, b, c] of [['A', 'B', 'C'], ['CRANK SENSOR', 'INTAKE CAM', 'COP current']]) {
    const s = [hace(c, coil), hace(b, cam), hace(a, crank)], u = T.elige(s); assert.deepEqual(u.map(x => x.name), [a, b]); assert.equal(u[0].role, 'ckp');
    const y = T.findCycle(u[0], [u[1]]); assert.equal(T.toPattern(u, y.a, y.b, y.C).label, '36-2 + leva 1');
  }
});
