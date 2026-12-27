// La versión en inglés: que no falte ningún mensaje del servidor y que el traductor no rompa el código.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { traduceJS, traduceHTML } from '../idioma.mjs';
import { dice } from '../worker/comun.js';
import { ficha, anios } from '../src/js/catalogo.js';
const lee = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'), en = new Request('https://x/', { headers: { 'x-idioma': 'en' } }), es = new Request('https://x/');

test('todos los mensajes del servidor tienen su versión en inglés', () => {
  let n = 0;
  for (const f of ['index', 'comun', 'cuentas', 'panel']) for (const [, a, b] of lee(`worker/${f}.js`).matchAll(/new Bad\((?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/g)) { const m = (a ?? b).replace(/\$\{[^}]*\}/g, 'X7'); n++; assert.notEqual(dice(en, m), m, 'falta en worker/en.js: ' + m); assert.equal(dice(es, m), m); }
  assert.ok(n > 40);
  assert.equal(dice(en, 'Ese mismo trigger ya está: «Uno $& {0}». Si lo probó, anote su prueba ahí.'), 'That same trigger is already there: “Uno $& {0}”. If you tested it, log your test there.');
});
test('traduce textos y plantillas, y deja quietos los datos', () => {
  const d = { Hola: 'Hello', '{0} de {1}': '{1}’s {0}', leva: 'cam' }, f = s => new Function('es', 'a', 'b', 'return ' + traduceJS(s, d))(x => x, 'motor', 'Ana');
  assert.equal(f("'Hola'"), 'Hello'); assert.equal(f('`${a} de ${b}`'), 'Ana’s motor'); assert.equal(f("es('leva') + 'leva'"), 'levacam');
  assert.throws(() => traduceJS('`${a} de ${b}`', { '{0} de {1}': 'only {0}' }));
});
test('las páginas conservan etiquetas y atributos', () => {
  assert.equal(traduceHTML('<p>Ver <a href="#x" title="Hola">la guía</a> ya</p>', { 'Ver <1>la guía</1> ya': 'See <1>the guide</1> now', Hola: 'Hello' }), '<p>See <a href="#x" title="Hello">the guide</a> now</p>');
});
test('una rueda genérica se ordena igual subida en inglés o en español', () => {
  assert.equal(ficha({ generica: true, rueda: '36-2 + cam 1' }), ficha({ generica: true, rueda: '36-2 + leva 1' })); assert.deepEqual(anios('1993 to 1997'), [1993, 1997]);
});
