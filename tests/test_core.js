// Pruebas del núcleo: node tests/test_core.js
const assert = require('assert');
const { Core, LIBRARY } = require('../src/core.js');
let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('✓', name); };

t('orden de bits por canal (igual al programa original)', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map(Core.mask), [8, 16, 32, 1, 2, 4]);
});
t('60-2 en 720° = 240 pasos, CH1+CH4, dos huecos', () => {
  const r = Core.generate({ cycle: 720, crank: { on: true, teeth: 60, missing: 2, rot: 360, duty: 50, phase: 0, channels: [1, 4] }, cam: { on: false, pulses: [], channels: [] } });
  assert.strictEqual(r.n, 240);
  assert.ok(r.d.every(v => v === 0 || v === 9));
  const rises = r.d.filter((v, i) => v && !r.d[(i - 1 + 240) % 240]).length;
  assert.strictEqual(rises, 116);
});
t('toda la biblioteca estándar cabe exacta en ≤240 pasos', () => {
  for (const p of LIBRARY) {
    const r = Core.generate(p.cfg);
    assert.ok(r.n >= 2 && r.n <= 240, p.id);
    assert.ok(r.err < 1e-6, p.id + ' no exacto');
    assert.ok(p.name.length <= 17 && /^[\x20-\x7e]+$/.test(p.name), p.id + ' nombre');
  }
});
t('.yc: guardar y leer da lo mismo (con BOM y CRLF)', () => {
  const r = Core.generate(LIBRARY.find(p => p.id === '4afe').cfg);
  const pat = { zh: '', en: 'TOYOTA 4A-FE', n: r.n, d: r.d, freq: 10, volt: 1.25 };
  const txt = Core.serializeYC(pat);
  assert.ok(txt.startsWith('﻿96,') && txt.endsWith('|10,1.25|True,True,True,True,True,True\r\n'));
  const back = Core.parseYC(txt);
  assert.deepStrictEqual(back.d, r.d); assert.strictEqual(back.en, 'TOYOTA 4A-FE');
});
t('trama de descarga: encabezado, longitud y checksum', () => {
  const p = { zh: '', en: 'AB', n: 2, d: [9, 0], freq: 10, volt: 1.25 };
  const f = Core.buildDownloadFrame(p, 35, {});
  assert.deepStrictEqual(f, [0x68, 0, 19, 0x68, 0, 0, 0, 6, 35, 0, 2, 0, 0, 0, 2, 0, 10, 0, 125, 9, 0, 65, 66, 0x40, 0x16]);
});
t('respuestas del equipo', () => {
  assert.strictEqual(Core.parseReply(Core.PROBE).kind, 'hello');
  const ok = [0x68, 0, 6, 0x68, 0, 0, 0, 6, 1, 0, 7, 0x16];
  assert.strictEqual(Core.parseReply(ok).kind, 'saved');
  assert.strictEqual(Core.parseReply([0x68, 0, 6]), null);
});
t('detección de rueda 36-2 desde flancos con ruido', () => {
  const rises = [];
  for (let k = 0; k < 68 + 4; k++) { const idx = k % 36; if (idx < 34) rises.push(k * 10 + 1 + (Math.random() - 0.5) * 0.8); }
  const w = Core.detectWheel(rises.filter(r => r >= 0 && r < 720), 720);
  assert.strictEqual(w.perRev, 36); assert.strictEqual(w.missingPerRev, 2);
});
t('desfase de levas: grupos, signo y error al pasarlo a pasos', () => {
  const r = Core.generate(LIBRARY.find(p => p.id === '4afe').cfg), p = { n: r.n, d: r.d, cycle: 720 };
  const g = Core.camGroups(p); assert.ok(g[0].length && !g[0].includes(1) && !g[0].includes(4));
  const rise = (q, ch) => { for (let i = 0; i < q.n; i++) if (Core.bit(q.d[i], ch) && !Core.bit(q.d[(i + q.n - 1) % q.n], ch)) return i * 720 / q.n; };
  const ch = g[0][0], a = rise(p, ch), b = Core.bakePhase(p, [150, 0]);
  assert.strictEqual(b.err, 0); assert.strictEqual(rise({ n: b.n, d: b.d }, ch), a - 15);      // + = adelantada: llega antes
  assert.strictEqual(rise({ n: b.n, d: b.d }, 1), rise(p, 1));                                  // el cigüeñal no se mueve
  const c = Core.bakePhase(p, [23, 0]); assert.ok(c.n <= Core.MAX_STEPS && c.err > 0 && c.err <= 720 / c.n / 2 + 1e-9);
});
console.log(`\n${ok} pruebas OK`);
