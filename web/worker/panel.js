// SPDX-License-Identifier: GPL-3.0-or-later
// Contador de visitas propio, sin cookies ni servicios ajenos, y los datos del panel de quien administra la web.
import { json, body, txt, who, sha, espacio } from './comun.js';
const PARTES = ['inicio', 'convertir', 'comunidad', 'pedidos', 'studio', 'actualizado'];   // lo que avisa la página; «grabar» y «grabador» los cuenta el servidor
const diaDe = t => new Date(t - 6 * 36e5).toISOString().slice(0, 10);   // el día de Costa Rica (UTC−6)
const aparato = ua => /iPhone|iPad/.test(ua) ? 'iPhone o iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux|CrOS/.test(ua) ? 'Linux' : 'Otro';
export async function anota(rq, env, que, de = '') {
  const ua = rq.headers.get('user-agent') || ''; if (!ua || /bot|crawl|spider|preview|facebookexternalhit|whatsapp|curl|python|headless.*lighthouse/i.test(ua)) return;
  const dia = diaDe(Date.now()), a = aparato(ua), quien = (await sha([await who(rq, env), a, dia].join('|'))).slice(0, 16), pais = rq.cf?.country || rq.headers.get('cf-ipcountry') || '';
  await env.DB.prepare('INSERT OR IGNORE INTO visitas (dia, que, quien, pais, aparato, origen) VALUES (?, ?, ?, ?, ?, ?)').bind(dia, que, quien, /^[A-Z]{2}$/.test(pais) ? pais : '', a, de).run();
}
export async function visita(rq, env) {
  const o = await body(rq, 1000), de = txt(o.de, 60).toLowerCase(), aqui = new URL(rq.url).hostname;
  if (PARTES.includes(o.que)) await anota(rq, env, o.que, /^[a-z0-9.-]+\.[a-z]{2,}$/.test(de) && de !== aqui ? de.replace(/^(www|m|l|lm)\./, '') : '');
  return json({ ok: true });
}
export async function panel(env) {
  const D = 30, dias = Array.from({ length: D }, (_, i) => diaDe(Date.now() - (D - 1 - i) * 864e5)), desde = dias[0], q = (s, ...b) => env.DB.prepare(s).bind(...b), ini = Date.parse(desde + 'T06:00:00Z');
  const top = c => q(`SELECT ${c} AS que, COUNT(DISTINCT dia || quien) AS n FROM visitas WHERE dia >= ?1 AND ${c} != '' GROUP BY ${c} ORDER BY n DESC LIMIT 12`, desde);
  const pordia = t => q(`SELECT date(creado / 1000 - 21600, 'unixepoch') AS dia, COUNT(*) AS n FROM ${t} WHERE creado >= ?1 GROUP BY 1`, ini);
  const r = (await env.DB.batch([
    q("SELECT dia, COUNT(DISTINCT quien) AS n, COUNT(DISTINCT CASE WHEN que = 'studio' THEN quien END) AS studio FROM visitas WHERE dia >= ?1 GROUP BY dia", desde), pordia('personas'), pordia('triggers'),
    top('que'), top('pais'), top('aparato'), top('origen'),
    q("SELECT (SELECT COUNT(*) FROM personas) AS miembros, (SELECT COUNT(*) FROM triggers WHERE estado = 'visible') AS triggers, (SELECT COUNT(*) FROM ensayos) AS ensayos, (SELECT COUNT(*) FROM pedidos WHERE cumplido IS NULL) AS pedidos"),
    q("SELECT p.num, p.nombre, p.correo, p.creado, p.ultima, (SELECT COUNT(*) FROM triggers t WHERE t.persona = p.num) AS triggers, (SELECT COUNT(*) FROM ensayos e WHERE e.quien = 'p' || p.num) AS ensayos FROM personas p ORDER BY p.num DESC LIMIT 5000"),
    q("SELECT slug, nombre, autor, nota, estado, creado, (SELECT COUNT(*) FROM votos v WHERE v.slug = triggers.slug AND tipo = 'reporte') AS reportes FROM triggers WHERE estado != 'visible' OR reportes > 0 ORDER BY creado DESC LIMIT 100"),
    q('DELETE FROM visitas WHERE dia < ?1', diaDe(Date.now() - 400 * 864e5)),
  ])).map(x => x.results), en = (l, d, k = 'n') => l.find(x => x.dia === d)?.[k] || 0;
  return json({ dias: dias.map(d => ({ dia: d, n: en(r[0], d), studio: en(r[0], d, 'studio'), miembros: en(r[1], d), triggers: en(r[2], d) })), partes: r[3], paises: r[4], aparatos: r[5], origenes: r[6], total: r[7][0], gente: r[8], revisar: r[9], espacio: await espacio(env) });
}
