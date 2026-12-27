// SPDX-License-Identifier: GPL-3.0-or-later
// Cuentas sin contraseña: se pide un código al correo y se entra con él. Hacen falta SAL, CORREO_KEY (clave de Resend) y
// CORREO_DE («Trigger Lab <hola@su-dominio>»). Mientras falten, la web funciona sin registro, como antes.
import { json, Bad, txt, norm, hex, sha, who, body, human, spend, refund, today, dice } from './comun.js';
const DURA = 180 * 864e5, MIN = 6e4;
const activo = env => !!(env.SAL && env.CORREO_KEY && env.CORREO_DE);
const tope = env => +env.CODIGOS_POR_DIA || 95;
const azar = n => hex(crypto.getRandomValues(new Uint8Array(n)));
// en https la cookie lleva __Host-: el navegador no deja que otro subdominio la ponga ni la pise
const segura = rq => new URL(rq.url).protocol === 'https:', suNombre = rq => segura(rq) ? '__Host-tl_s' : 'tl_s';
const galleta = rq => (rq.headers.get('cookie') || '').split(/;\s*/).map(x => x.split('=')).find(([k, v]) => k === suNombre(rq) && /^[a-f0-9]{64}$/.test(v || ''))?.[1];
const pon = (rq, v, s) => ({ 'set-cookie': `${suNombre(rq)}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${s}${segura(rq) ? '; Secure' : ''}` });

// quién tiene la sesión abierta, o null. Con exige, si el registro está activo y no entró, no sigue
export async function quienEs(rq, env, exige = false) {
  if (!activo(env)) return null;
  const g = galleta(rq), r = g && await env.DB.prepare('SELECT p.num, p.nombre, p.correo FROM sesiones s JOIN personas p ON p.num = s.num WHERE s.huella = ?1 AND s.vence > ?2').bind(await sha(g), Date.now()).first();
  if (r) return { ...r, id: 'p' + r.num };
  if (exige) throw new Bad('Para esto hace falta registrarse. Es gratis.', 401, { registro: true });
  return null;
}
// quien administra la web: la cuenta con el correo de ADMIN_CORREO. Entra como todos, con el código que le llega a ese correo
export const esJefe = (env, p) => !!p && !!env.ADMIN_CORREO && p.correo === String(env.ADMIN_CORREO).trim().toLowerCase();
const ver = (env, p) => p && { num: p.num, nombre: p.nombre, correo: p.correo, ...(esJefe(env, p) ? { jefe: true } : {}) };
export async function estadoCuenta(rq, env) {
  const yo = await quienEs(rq, env);
  // la última vez que entró, anotada como mucho una vez por hora
  if (yo) await env.DB.prepare('UPDATE personas SET ultima = ?1 WHERE num = ?2 AND (ultima IS NULL OR ultima < ?1 - 3600000)').bind(Date.now(), yo.num).run();
  // con los correos del día agotados nadie nuevo puede entrar: se avisa para que el Studio abra igual
  const n = yo || !activo(env) ? 0 : (await env.DB.prepare("SELECT n FROM usos WHERE dia = ? AND que = 'codigos'").bind(today()).first())?.n || 0;
  return { registro: activo(env), yo: ver(env, yo), ...(n >= tope(env) ? { lleno: true } : {}) };
}

const correoDe = v => { const c = txt(v, 120).toLowerCase(); if (!/^[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[a-z0-9-]{2,}$/.test(c)) throw new Bad('Ese correo no parece válido.'); return c; };
async function pedir(rq, env) {
  const o = await body(rq, 5000), correo = correoDe(o.correo); await human(rq, env, o.humano);
  const hc = 'correo:' + (await sha(env.SAL + '|' + correo)).slice(0, 24), hq = 'codigo:' + await who(rq, env);
  if (await spend(env, hq) > (+env.CODIGOS_POR_RED || 12) || await spend(env, hc) > 6) throw new Bad('Pidió demasiados códigos por hoy. Pruebe mañana.', 429);
  const v = await env.DB.prepare('SELECT vence FROM codigos WHERE correo = ?').bind(correo).first();
  if (v && v.vence - 10 * MIN > Date.now() - MIN) throw new Bad('Le acabamos de mandar un código. Espere un minuto antes de pedir otro.', 429);
  // el plan gratis de Resend manda 100 al día: se avisa antes de pasarse
  if (await spend(env, 'codigos') > tope(env)) { await refund(env, 'codigos'); throw new Bad('Hoy se registró mucha gente y se acabaron los envíos. Vuelva mañana.', 429); }
  const n = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
  await env.DB.batch([env.DB.prepare('DELETE FROM codigos WHERE vence < ?').bind(Date.now()), env.DB.prepare('INSERT INTO codigos (correo, huella, vence, intentos) VALUES (?1, ?2, ?3, 0) ON CONFLICT (correo) DO UPDATE SET huella = ?2, vence = ?3, intentos = 0').bind(correo, await sha([env.SAL, correo, n].join('|')), Date.now() + 10 * MIN)]);
  const r = await fetch((env.CORREO_URL || 'https://api.resend.com') + '/emails', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.CORREO_KEY },
    body: JSON.stringify({ from: env.CORREO_DE, to: [correo], subject: dice(rq, `${n} es su código de Trigger Lab`), text: dice(rq, `Su código para entrar a Trigger Lab es ${n}\n\nVence en 10 minutos. Si usted no lo pidió, no haga nada: nadie puede entrar sin él.`) }) }).catch(() => null);
  if (!r?.ok) { console.error('Correo', r?.status, r && (await r.text()).slice(0, 300)); await env.DB.prepare('DELETE FROM codigos WHERE correo = ?').bind(correo).run(); await refund(env, 'codigos'); throw new Bad('No se pudo mandar el correo. Intente de nuevo en un rato.', 502); }
  return json({ ok: true });
}
const llave = n => norm(n).replace(/[^\p{L}\p{N}]+/gu, '');
function nombreDe(v) {
  const n = txt(v, 30); if (llave(n).length < 3) throw new Bad('Use un nombre de al menos 3 letras o números.');
  if (/https?:|www\.|@/i.test(n)) throw new Bad('El nombre no puede llevar enlaces ni correos.');
  // sin mezclar alfabetos: «Сarlos» con С rusa se ve igual que «Carlos» y serviría para hacerse pasar por otro
  if ([/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u].filter(r => r.test(n)).length > 1) throw new Bad('Use letras de un solo alfabeto en el nombre.');
  if (/^(triggerlab|speedtech|admin|administrador|soporte|support|anonimo|anonymous)/.test(llave(n))) throw new Bad('Ese nombre está reservado.');
  return n;
}
const unico = e => { if (/UNIQUE/i.test(String(e))) throw new Bad('Ese nombre ya lo usa otra persona.', 409); throw e; };
async function entrar(rq, env) {
  const o = await body(rq, 5000), correo = correoDe(o.correo), n = String(o.codigo ?? '').replace(/\s/g, '');
  const existe = await env.DB.prepare('SELECT num FROM personas WHERE correo = ?').bind(correo).first();
  // el intento se cuenta antes de comparar, en la misma orden: no se puede adivinar pidiendo muchas veces a la vez
  const c = await env.DB.prepare('UPDATE codigos SET intentos = intentos + 1 WHERE correo = ?1 AND vence > ?2 AND intentos < 5 RETURNING huella, intentos').bind(correo, Date.now()).first();
  if (!c) throw new Bad('El código venció o se probó demasiadas veces. Pida otro.', 410);
  if (!/^\d{6}$/.test(n) || c.huella !== await sha([env.SAL, correo, n].join('|'))) throw new Bad('Ese código no es. Revise el último correo.', 403);
  let num = existe?.num;
  if (!num) {
    // correo nuevo y código bueno: falta el nombre. El intento no cuenta y el código sigue sirviendo
    if (!txt(o.nombre, 30)) { await env.DB.prepare('UPDATE codigos SET intentos = intentos - 1 WHERE correo = ?').bind(correo).run(); return json({ nueva: true }); }
    let nombre; try { nombre = nombreDe(o.nombre); num = (await env.DB.prepare('INSERT INTO personas (correo, nombre, llave, creado) VALUES (?, ?, ?, ?) RETURNING num').bind(correo, nombre, llave(nombre), Date.now()).first()).num; }
    catch (e) { await env.DB.prepare('UPDATE codigos SET intentos = intentos - 1 WHERE correo = ?').bind(correo).run(); if (e instanceof Bad) throw e; unico(e); }
  }
  const s = azar(32);
  await env.DB.batch([env.DB.prepare('DELETE FROM codigos WHERE correo = ?').bind(correo), env.DB.prepare('DELETE FROM sesiones WHERE vence < ?').bind(Date.now()), env.DB.prepare('INSERT INTO sesiones (huella, num, vence) VALUES (?, ?, ?)').bind(await sha(s), num, Date.now() + DURA)]);
  const p = await env.DB.prepare('SELECT num, nombre, correo FROM personas WHERE num = ?').bind(num).first();
  return json({ yo: ver(env, p), estrena: !existe }, 200, pon(rq, s, DURA / 1000));
}
export async function rutasCuenta(rq, env, p, m, susTriggers) {
  if (!activo(env)) throw new Bad('El registro todavía no está activado.', 503);
  if (p === '/api/cuenta/codigo' && m === 'POST') return pedir(rq, env);
  if (p === '/api/cuenta/entrar' && m === 'POST') return entrar(rq, env);
  if (p === '/api/cuenta/salir' && m === 'POST') { const g = galleta(rq); if (g) await env.DB.prepare('DELETE FROM sesiones WHERE huella = ?').bind(await sha(g)).run(); return json({ ok: true }, 200, pon(rq, '', 0)); }
  const yo = await quienEs(rq, env, true);
  if (p === '/api/cuenta' && m === 'GET') return json({ yo: ver(env, yo), triggers: await susTriggers(yo.num) });
  if (p === '/api/cuenta' && m === 'PUT') {
    const nombre = nombreDe((await body(rq, 2000)).nombre);
    try { await env.DB.batch([env.DB.prepare('UPDATE personas SET nombre = ?, llave = ? WHERE num = ?').bind(nombre, llave(nombre), yo.num), env.DB.prepare('UPDATE triggers SET autor = ? WHERE persona = ?').bind(nombre, yo.num), env.DB.prepare('UPDATE ensayos SET autor = ? WHERE quien = ?').bind(nombre, yo.id), env.DB.prepare('UPDATE pedidos SET autor = ? WHERE quien = ?').bind(nombre, yo.id)]); } catch (e) { unico(e); }
    return json({ yo: ver(env, { ...yo, nombre }) });
  }
  // borrar la cuenta: se van el correo, el nombre y las sesiones; lo publicado queda, sin nombre
  if (p === '/api/cuenta' && m === 'DELETE') {
    await env.DB.batch([env.DB.prepare('DELETE FROM sesiones WHERE num = ?').bind(yo.num), env.DB.prepare('DELETE FROM codigos WHERE correo = ?').bind(yo.correo), env.DB.prepare("UPDATE triggers SET persona = NULL, autor = 'Anónimo' WHERE persona = ?").bind(yo.num),
      env.DB.prepare("UPDATE ensayos SET autor = 'Anónimo' WHERE quien = ?").bind(yo.id), env.DB.prepare("UPDATE pedidos SET autor = 'Anónimo' WHERE quien = ?").bind(yo.id), env.DB.prepare('DELETE FROM personas WHERE num = ?').bind(yo.num)]);
    return json({ ok: true }, 200, pon(rq, '', 0));
  }
  throw new Bad('No existe.', 404);
}
