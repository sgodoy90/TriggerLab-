// Prueba el servidor de verdad (workerd + D1 local) con una IA simulada.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const cwd = new URL('..', import.meta.url).pathname, st = '/tmp/tl-d1', U = 'http://127.0.0.1:8791'; let ia, w, pedido, falla = false;
const J = (p, o = {}) => fetch(U + p, { ...o, headers: { 'content-type': 'application/json', ...o.headers } }).then(async r => ({ s: r.status, j: await r.json() }));
const post = (p, b, h) => J(p, { method: 'POST', body: JSON.stringify(b), headers: h });
const JPG = '/9j/4AAQSkZJRg==';
const T1 = { nombre: 'Prueba <b>4A</b>', marca: 'Toyota', motor: '4A-FE', n: 4, d: [9, 0, 9, 18], cycle: 720, visibilidad: 'publico' };
before(async () => {
  rmSync(st, { recursive: true, force: true });
  ia = http.createServer((q, r) => { let b = ''; q.on('data', c => (b += c)).on('end', () => { pedido = { h: q.headers, b: JSON.parse(b) }; if (falla) { r.writeHead(529); return r.end('{}'); } r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ tipo: 'osciloscopio', resumen: 'Dos señales.', nombre: 'Señal ñandú larguísima', senales: [{ rol: 'ckp', x0: 900, y0: 100, x1: -5, y1: 5000, dientes: 36, faltantes: 2 }], rueda: null }) }] })); }); }).listen(8792);
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'triggerlab', '--local', '--persist-to', st, '--file', 'worker/schema.sql'], { cwd, env });
  w = spawn('npx', ['wrangler', 'dev', '--port', '8791', '--ip', '127.0.0.1', '--persist-to', st, '--var', 'ANTHROPIC_API_KEY:x', '--var', 'ANTHROPIC_URL:http://127.0.0.1:8792', '--var', 'IA_POR_PERSONA:2', '--var', 'ADMIN:jefe', '--var', 'SAL:s'], { cwd, env, detached: true });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/estado')).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); }
  throw new Error('el servidor no arrancó');
}, { timeout: 90000 });
after(() => { try { process.kill(-w.pid); } catch {} ia.close(); });

test('subir, buscar, ver y borrar', async () => {
  const c = await post('/api/triggers', { ...T1, foto: JPG }); assert.equal(c.s, 201);
  const l = await J('/api/triggers?q=toyota%204a'); assert.equal(l.j.triggers.length, 1); assert.equal(l.j.triggers[0].tipo, 'Distribuidor'); assert.equal(l.j.triggers[0].foto, true); assert.ok(!('clave' in l.j.triggers[0]));
  assert.equal((await J('/api/triggers?q=%25')).j.triggers.length, 0);
  const s = await (await fetch(U + '/t/' + c.j.slug)).text(); assert.ok(!s.includes('<b>4A')); assert.match(s, /og:title/);
  assert.equal((await fetch(U + `/api/triggers/${c.j.slug}/foto`)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await J('/api/triggers/' + c.j.slug, { method: 'DELETE', headers: { 'x-clave': 'mala' } })).s, 403);
  assert.equal((await J('/api/triggers/' + c.j.slug, { method: 'DELETE', headers: { 'x-clave': c.j.clave } })).s, 200);
  assert.equal((await J('/api/triggers/' + c.j.slug)).s, 404);
});
test('todo lo que se sube es público, aunque se pida otra cosa', async () => {
  const c = await post('/api/triggers', { ...T1, nombre: 'Secreto', visibilidad: 'enlace' });
  assert.equal((await J('/api/triggers?q=secreto')).j.triggers.length, 1); assert.equal((await J('/api/triggers/' + c.j.slug)).j.nombre, 'Secreto');
});
test('rechaza patrones y textos inválidos', async () => {
  for (const x of [{ d: [1, 2] }, { d: [99, 0, 1, 2] }, { d: [0, 0, 0, 0] }, { nombre: 'x' }, { nota: 'compre en https://spam.com' }, { foto: 'PHNjcmlwdD4=' }]) assert.equal((await post('/api/triggers', { ...T1, ...x })).s, 400);
  assert.equal((await post('/api/triggers', T1, { origin: 'https://otra.web' })).s, 403);
});
test('probado en ECU: pide el número, uno por persona, se corrige y se ve en cuál', async () => {
  const { j: { slug } } = await post('/api/triggers', { ...T1, nombre: 'Con prueba' }), P = `/api/triggers/${slug}/probado`;
  assert.equal((await post(P, {})).s, 400); assert.equal((await post(P, { ecu: 'https://spam.com' })).s, 400);
  const a = await post(P, { ecu: '89661-02170', vehiculo: 'Corolla 95', nota: 'Leva a 30°', autor: 'Ana' }); assert.equal(a.j.pruebas, 1); assert.equal(a.j.ensayos[0].ecu, '89661-02170'); assert.ok(!('quien' in a.j.ensayos[0]));
  const b = await post(P, { ok: false, ecu: '89661-02170' }); assert.equal(b.j.pruebas, 0); assert.equal(b.j.fallas, 1); assert.equal(b.j.ensayos.length, 1);
  assert.equal((await post('/api/triggers', { ...T1, probado: true })).s, 400);
  const c = await post('/api/triggers', { ...T1, ecu: '89661-02170', probado: true }); const t = (await J('/api/triggers/' + c.j.slug)).j; assert.equal(t.pruebas, 1); assert.equal(t.ensayos[0].vehiculo, 'Toyota 4A-FE');
  assert.ok((await J('/api/triggers?tipo=probados')).j.triggers.some(x => x.slug === c.j.slug));
});
test('un reporte por persona, y moderación', async () => {
  const { j: { slug } } = await post('/api/triggers', T1);
  assert.equal((await post(`/api/triggers/${slug}/reporte`, {})).j.ya, false); assert.equal((await post(`/api/triggers/${slug}/reporte`, {})).j.ya, true);
  assert.equal((await J('/api/admin')).s, 401); const H = { authorization: 'Bearer jefe' }; assert.equal((await J('/api/admin', { headers: H })).j[0].reportes, 1);
  await post('/api/admin', { slug, accion: 'ocultar' }, H); assert.equal((await J('/api/triggers/' + slug)).s, 404);
});
test('IA: pedido correcto, respuesta saneada, límite y reintegro si falla', async () => {
  falla = true; assert.equal((await post('/api/analizar', { imagen: JPG })).s, 502); falla = false;
  const r = await post('/api/analizar', { imagen: JPG }); assert.equal(r.s, 200); assert.equal(r.j.quedan, 1);
  assert.deepEqual(r.j.lectura.senales[0], { rol: 'ckp', x0: 0, x1: 900, y0: 100, y1: 1000, dientes: 36, faltantes: 2 }); assert.equal(r.j.lectura.nombre, 'Senal nandu largu');
  assert.equal(pedido.b.output_config.format.type, 'json_schema'); assert.equal(pedido.b.messages[0].content[0].type, 'image'); assert.equal(pedido.h['x-api-key'], 'x');
  assert.equal((await post('/api/analizar', { imagen: JPG })).s, 200); assert.equal((await post('/api/analizar', { imagen: JPG })).s, 429);
  assert.equal((await post('/api/analizar', { imagen: 'no' })).s, 400);
});

test('cabeceras de seguridad en las direcciones que de verdad se abren', async () => {
  for (const [p, c] of [['/', "script-src 'self'"], ['/studio/', "connect-src 'none'"]]) { const r = await fetch(U + p); assert.equal(r.status, 200); assert.ok((r.headers.get('content-security-policy') || '').includes(c), p); assert.equal(r.headers.get('x-frame-options'), 'DENY'); }
});
test('una red IPv6 cuenta como una sola persona; sin SAL no se acepta nada', async () => {
  const m = await import('../worker/index.js');
  assert.equal(m.red('2001:db8:1:2::1'), m.red('2001:0db8:0001:0002:ffff:1:2:3')); assert.notEqual(m.red('2001:db8:1:2::1'), m.red('2001:db8:1:3::1')); assert.equal(m.red('190.1.2.3'), '190.1.2.3'); assert.equal(m.red('::ffff:190.1.2.3'), '190.1.2.3');
  const rq = new Request('https://x.test/api/triggers', { method: 'POST', body: JSON.stringify(T1) }), r = await m.default.fetch(rq, {}); assert.equal(r.status, 503);
});
