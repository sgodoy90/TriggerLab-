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
