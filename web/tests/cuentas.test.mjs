// Prueba el registro contra el servidor de verdad (workerd + D1 local), con el correo simulado.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
const cwd = new URL('..', import.meta.url).pathname, st = '/tmp/tl-d1c', U = 'http://127.0.0.1:8795'; let ms, w, buzon = [], roto = false, k = 0;
const J = (p, o = {}) => fetch(U + p, { ...o, headers: { 'content-type': 'application/json', ...o.headers } }).then(async r => ({ s: r.status, j: await r.json(), g: r.headers.get('set-cookie') }));
const pide = (m, p, b, c, h) => J(p, { method: m, body: b === undefined ? undefined : JSON.stringify(b), headers: { ...(c ? { cookie: c } : {}), ...h } });
const T = (x = {}) => { k++; return { nombre: 'Patrón ' + k, marca: 'Toyota', motor: '4A-FE', n: 8 + k, d: [9, 0, 9, 18, ...Array(4 + k).fill(0)], cycle: 720, ...x }; };
const codigo = () => buzon.at(-1).text.match(/\d{6}/)[0];
async function alta(correo, nombre) { assert.equal((await pide('POST', '/api/cuenta/codigo', { correo })).s, 200); const r = await pide('POST', '/api/cuenta/entrar', { correo, codigo: codigo(), nombre }); assert.equal(r.s, 200, r.j.error); return { ...r, c: r.g.split(';')[0] }; }
before(async () => {
  rmSync(st, { recursive: true, force: true });
  ms = http.createServer((q, r) => { let b = ''; q.on('data', c => (b += c)).on('end', () => { if (roto) { r.writeHead(500); return r.end('{}'); } buzon.push({ h: q.headers, u: q.url, ...JSON.parse(b) }); r.end('{"id":"1"}'); }); }).listen(8796, '127.0.0.1');
  const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'triggerlab', '--local', '--persist-to', st, '--file', 'worker/schema.sql'], { cwd, env });
  w = spawn('npx', ['wrangler', 'dev', '--port', '8795', '--inspector-port', '9345', '--ip', '127.0.0.1', '--persist-to', st, '--var', 'SAL:s', '--var', 'CODIGOS_POR_RED:100', '--var', 'CORREO_KEY:k', '--var', 'ADMIN_CORREO:Jefa@taller.test', '--var', 'CORREO_DE:Trigger Lab <a@b.test>', '--var', 'CORREO_URL:http://127.0.0.1:8796'], { cwd, env, detached: true });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/estado')).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); }
  throw new Error('el servidor no arrancó');
}, { timeout: 90000 });
after(() => { try { process.kill(-w.pid); } catch {} ms.close(); });

test('sin registrarse se busca y se baja, pero no se publica ni se anota', async () => {
  const e = (await J('/api/estado')).j; assert.equal(e.registro, true); assert.equal(e.yo, null);
  assert.equal((await J('/api/triggers')).s, 200); const r = await pide('POST', '/api/triggers', T()); assert.equal(r.s, 401); assert.equal(r.j.registro, true);
  assert.equal((await J('/api/cuenta')).s, 401);
});
test('registro: código por correo, nombre y sesión', async () => {
  const correo = 'Ana@Taller.test'; assert.equal((await pide('POST', '/api/cuenta/codigo', { correo: 'ana' })).s, 400);
  assert.equal((await pide('POST', '/api/cuenta/codigo', { correo })).s, 200); const m = buzon.at(-1); assert.equal(m.u, '/emails'); assert.deepEqual(m.to, ['ana@taller.test']); assert.equal(m.h.authorization, 'Bearer k');
  assert.equal((await pide('POST', '/api/cuenta/codigo', { correo })).s, 429, 'no manda dos seguidos');
  const n = codigo(), malo = n === '000000' ? '111111' : '000000'; assert.equal((await pide('POST', '/api/cuenta/entrar', { correo, codigo: malo })).s, 403);
  const a = await pide('POST', '/api/cuenta/entrar', { correo, codigo: n }); assert.equal(a.j.nueva, true); assert.equal(a.g, null, 'sin nombre todavía no entra');
  assert.equal((await pide('POST', '/api/cuenta/entrar', { correo, codigo: n, nombre: 'Trigger Lab oficial' })).s, 400);
  const b = await pide('POST', '/api/cuenta/entrar', { correo, codigo: n, nombre: 'Ana Ruiz' }); assert.equal(b.j.yo.num, 1); assert.equal(b.j.estrena, true); assert.match(b.g, /HttpOnly; SameSite=Lax/);
  const c = b.g.split(';')[0]; assert.equal((await J('/api/estado', { headers: { cookie: c } })).j.yo.nombre, 'Ana Ruiz');
  assert.equal((await pide('POST', '/api/cuenta/entrar', { correo, codigo: n })).s, 410, 'el código sirve una sola vez');
  await pide('POST', '/api/cuenta/salir', {}, c); assert.equal((await J('/api/estado', { headers: { cookie: c } })).j.yo, null);
});
test('el correo con el código sale en el idioma de la página', async () => {
  assert.equal((await pide('POST', '/api/cuenta/codigo', { correo: 'sam@shop.test' }, '', { 'x-idioma': 'en' })).s, 200); assert.match(buzon.at(-1).subject, /^\d{6} is your Trigger Lab code$/); assert.match(buzon.at(-1).text, /expires in 10 minutes/);
});
test('el código se agota a los 5 intentos aunque lleguen juntos', async () => {
  const correo = 'eva@taller.test'; await pide('POST', '/api/cuenta/codigo', { correo }); const n = codigo(), malo = n === '000000' ? '111111' : '000000';
  const r = await Promise.all(Array.from({ length: 12 }, () => pide('POST', '/api/cuenta/entrar', { correo, codigo: malo }))); assert.equal(r.filter(x => x.s === 403).length, 5); assert.equal((await pide('POST', '/api/cuenta/entrar', { correo, codigo: n, nombre: 'Eva' })).s, 410);
});
test('publica con su nombre, borra lo suyo y no lo ajeno; una prueba por persona', async () => {
  const l = await alta('luis@taller.test', 'Luis'), m = await alta('mia@taller.test', 'Mía'); assert.equal((await pide('POST', '/api/cuenta/codigo', { correo: 'x@y.test' })).s, 200);
  const t = await pide('POST', '/api/triggers', T({ autor: 'Otro nombre' }), l.c); assert.equal(t.s, 201); const v = (await J('/api/triggers/' + t.j.slug)).j; assert.equal(v.autor, 'Luis'); assert.equal(v.miembro, l.j.yo.num); assert.ok(!JSON.stringify(v).includes('luis@'));
  const P = `/api/triggers/${t.j.slug}/probado`; await pide('POST', P, { ecu: '89661-02170' }, m.c); await pide('POST', P, { ecu: '89661-02170' }, m.c); assert.equal((await pide('POST', P, { ecu: '89661-02170' }, l.c)).j.pruebas, 2);
  assert.equal((await pide('DELETE', '/api/triggers/' + t.j.slug, undefined, m.c)).s, 403); assert.equal((await pide('GET', '/api/cuenta', undefined, l.c)).j.triggers.length, 1);
  assert.equal((await pide('PUT', '/api/cuenta', { nombre: 'mia' }, l.c)).s, 409, 'nombre ocupado'); await pide('PUT', '/api/cuenta', { nombre: 'Luis R' }, l.c); assert.equal((await J('/api/triggers/' + t.j.slug)).j.autor, 'Luis R');
  assert.equal((await pide('DELETE', '/api/triggers/' + t.j.slug, undefined, l.c)).s, 200);
});
test('borrar la cuenta quita correo y nombre; lo publicado queda anónimo', async () => {
  const z = await alta('zoe@taller.test', 'Zoe'), t = await pide('POST', '/api/triggers', T(), z.c); assert.equal((await pide('DELETE', '/api/cuenta', undefined, z.c)).s, 200);
  assert.equal((await J('/api/estado', { headers: { cookie: z.c } })).j.yo, null); const v = (await J('/api/triggers/' + t.j.slug)).j; assert.equal(v.autor, 'Anónimo'); assert.equal(v.miembro, null);
});
test('si el correo falla se avisa y se puede pedir otra vez; pedidos de otra web, no', async () => {
  roto = true; assert.equal((await pide('POST', '/api/cuenta/codigo', { correo: 'leo@taller.test' })).s, 502); roto = false; assert.equal((await pide('POST', '/api/cuenta/codigo', { correo: 'leo@taller.test' })).s, 200);
  assert.equal((await J('/api/cuenta/salir', { method: 'POST', body: '{}', headers: { origin: 'https://otra.web' } })).s, 403);
});

test('pedidos: se suman, se resuelven solos y solo los borra quien los hizo', async () => {
  const a = await alta('pia@taller.test', 'Pía'), b = await alta('teo@taller.test', 'Teo'), o = { marca: 'mazda', motor: 'B6-ZE', nota: 'Miata' };
  assert.equal((await pide('POST', '/api/pedidos', o)).s, 401); assert.equal((await pide('POST', '/api/pedidos', { marca: 'Mazda' }, a.c)).s, 400); assert.equal((await pide('POST', '/api/pedidos', { ...o, nota: 'vea www.spam.com' }, a.c)).s, 400);
  const p = await pide('POST', '/api/pedidos', o, a.c); assert.equal(p.s, 201); assert.equal((await pide('POST', '/api/pedidos', { marca: 'Mazda', motor: 'b6ze' }, b.c)).j.sumado, true);
  let l = (await pide('GET', '/api/pedidos', undefined, a.c)).j; assert.deepEqual([l[0].n, l[0].mio, l[0].busco, l[0].autor], [2, true, true, 'Pía']); assert.ok(!('quien' in l[0]));
  assert.equal((await pide('DELETE', '/api/pedidos/' + p.j.id, undefined, b.c)).s, 403);
  const t = await pide('POST', '/api/triggers', T({ marca: 'Mazda', motor: 'B6ZE' }), b.c); l = (await J('/api/pedidos')).j; assert.equal(l[0].cumplido, t.j.slug);
  assert.equal((await pide('POST', '/api/pedidos', o, a.c)).s, 409, 'ya hay de ese motor'); assert.equal((await pide('POST', '/api/pedidos', { ...o, igual: true }, a.c)).s, 201);
  assert.equal((await pide('DELETE', '/api/pedidos/' + p.j.id, undefined, a.c)).s, 200);
});
test('usos: uno por persona y el autor no cuenta; la lista de aportes no muestra correos', async () => {
  const a = await alta('uma@taller.test', 'Uma'), b = await alta('raf@taller.test', 'Raf'), t = await pide('POST', '/api/triggers', T({ motor: '5A-FE' }), a.c), P = `/api/triggers/${t.j.slug}/uso`;
  for (const c of [a.c, b.c, b.c, undefined, undefined]) assert.equal((await pide('POST', P, {}, c)).s, 200); assert.equal((await J('/api/triggers/' + t.j.slug)).j.usos, 2);
  const l = (await J('/api/aportes')).j, u = l.find(x => x.nombre === 'Uma'); assert.deepEqual([u.n, u.usos], [1, 2]); assert.ok(!JSON.stringify(l).includes('@')); assert.equal((await J('/api/triggers?miembro=' + u.num)).j.triggers.length, 1);
});
test('nombres que imitan a otro, cookie en https y freno por conexión', async () => {
  await pide('POST', '/api/cuenta/codigo', { correo: 'imi@taller.test' }); const n = codigo(), e = nombre => pide('POST', '/api/cuenta/entrar', { correo: 'imi@taller.test', codigo: n, nombre });
  assert.equal((await e('Сarlos')).s, 400, 'C rusa'); assert.equal((await e('ana  ruíz')).s < 500, true); assert.equal((await pide('POST', '/api/cuenta/codigo', { correo: 'imi@taller.test' })).s < 500, true);
  const m = await import('../worker/index.js'), env = { SAL: 's', FRENO: { limit: async ({ key }) => ({ success: key !== '203.0.113.9' }) } }, q = ip => m.default.fetch(new Request('https://x.test/api/estado', { headers: { 'cf-connecting-ip': ip } }), env);
  assert.equal((await q('203.0.113.9')).status, 429); assert.equal((await q('203.0.113.8')).status, 200);
  const salir = await m.default.fetch(new Request('https://x.test/api/cuenta/salir', { method: 'POST', body: '{}' }), { SAL: 's', CORREO_KEY: 'k', CORREO_DE: 'd' }); assert.match(salir.headers.get('set-cookie'), /^__Host-tl_s=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0; Secure$/);
});

test('visitas: una por persona y por día; el panel solo lo ve quien administra', async () => {
  const V = (que, ua, x = {}) => fetch(U + '/api/visita', { method: 'POST', body: JSON.stringify({ que, ...x }), headers: { 'content-type': 'application/json', 'user-agent': ua } }), win = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', tel = 'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile';
  for (const q of ['inicio', 'inicio', 'studio', 'inventada']) assert.equal((await V(q, win, { de: 'www.google.com' })).status, 200); await V('inicio', tel); await V('inicio', 'Googlebot/2.1');
  const g = await fetch(U + '/grabar', { headers: { 'user-agent': tel } }); assert.equal(g.status, 200); assert.match(g.headers.get('content-security-policy'), /default-src 'none'/); const d = await fetch(U + '/descargas/Trigger-Lab-Grabador.exe', { headers: { 'user-agent': win } }); assert.equal(d.status, 200); assert.ok((await d.arrayBuffer()).byteLength > 1e5);
  const j = await alta('jefa@taller.test', 'Jefa'), o = await alta('pepe@taller.test', 'Pepe'); assert.equal(j.j.yo.jefe, true); assert.equal(o.j.yo.jefe, undefined);
  assert.equal((await J('/api/panel')).s, 404); assert.equal((await pide('GET', '/api/panel', undefined, o.c)).s, 404); assert.equal((await pide('GET', '/api/admin', undefined, o.c)).s, 401); assert.equal((await pide('GET', '/api/admin', undefined, j.c)).s, 200);
  await J('/api/estado', { headers: { cookie: j.c } }); await new Promise(r => setTimeout(r, 300)); const p = (await pide('GET', '/api/panel', undefined, j.c)).j, n = Object.fromEntries(p.partes.map(x => [x.que, x.n]));
  assert.deepEqual(n, { inicio: 2, studio: 1, grabar: 1, grabador: 1 }); assert.equal(p.dias.length, 30); assert.equal(p.dias.at(-1).n, 2); assert.equal(p.dias.at(-1).studio, 1); assert.deepEqual(p.origenes, [{ que: 'google.com', n: 1 }]); assert.equal(p.aparatos.length, 2);
  assert.ok(p.espacio > 0 && p.espacio < .01); const yo = p.gente.find(x => x.nombre === 'Jefa'); assert.ok(yo.ultima > 0); assert.equal(yo.correo, 'jefa@taller.test');
});

test('con los correos del día agotados se avisa, y quien ya entró sigue igual', async () => {
  const c = (await alta('fin@taller.test', 'Fin')).c, sql = q => execFileSync('npx', ['wrangler', 'd1', 'execute', 'triggerlab', '--local', '--persist-to', st, '--command', q], { cwd, env: { ...process.env, CI: '1' }, stdio: 'pipe' });
  assert.equal((await J('/api/estado')).j.lleno, undefined); sql("UPDATE usos SET n = 95 WHERE que = 'codigos'");
  assert.equal((await J('/api/estado')).j.lleno, true); assert.equal((await J('/api/estado', { headers: { cookie: c } })).j.lleno, undefined);
  const r = await pide('POST', '/api/cuenta/codigo', { correo: 'tarde@taller.test' }); assert.equal(r.s, 429); assert.match(r.j.error, /mañana/);
});
