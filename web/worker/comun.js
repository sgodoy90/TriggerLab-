// SPDX-License-Identifier: GPL-3.0-or-later
// Lo que comparten las rutas del servidor.
import { EN } from './en.js';
// los mensajes se escriben en español; a quien usa la web en inglés se le contesta con los de en.js
const CON = Object.entries(EN).filter(([k]) => k.includes('{0}')).map(([k, v]) => [new RegExp('^' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{0\\}', '([^]*)') + '$'), v]);
export const enIngles = rq => rq.headers.get('x-idioma') === 'en';
export function dice(rq, m) { if (!enIngles(rq)) return m; if (Object.hasOwn(EN, m)) return EN[m]; for (const [r, v] of CON) { const x = m.match(r); if (x) return v.replace('{0}', () => x[1]); } return m; }
export const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'strict-transport-security': 'max-age=31536000', ...h } });
export class Bad extends Error { constructor(m, s = 400, mas = {}) { super(m); this.status = s; this.mas = mas; } }
export const txt = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]+/g, ' ').trim().slice(0, max);
export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const today = () => new Date().toISOString().slice(0, 10);
// quién: huella irreversible de la IP, para límites y votos. La IP no se guarda.
// Sin SAL la huella se podría revertir probando todas las IP, así que sin ella no se acepta nada.
export const who = (rq, env) => { if (!env.SAL) { console.error('Falta el secreto SAL'); throw new Bad('El servidor está sin terminar de configurar.', 503); } return sha(env.SAL + '|' + red(rq.headers.get('cf-connecting-ip') || 'local')).then(h => h.slice(0, 24)); };
// en IPv6 una sola conexión tiene millones de direcciones: cuenta la red (/64), no la dirección
export function red(ip) {
  if (!ip.includes(':') || /^::ffff:[\d.]+$/i.test(ip)) return ip.replace(/^::ffff:/i, '');
  const [a, b] = ip.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : [], t = b === undefined ? l : [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r];
  return t.slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':') + '::/64';
}

export async function body(rq, max) {
  if (+(rq.headers.get('content-length') || 0) > max) throw new Bad('El archivo es demasiado grande.', 413);
  const t = await rq.text(); if (t.length > max) throw new Bad('El archivo es demasiado grande.', 413);
  try { const o = JSON.parse(t || '{}'); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch {}
  throw new Bad('Pedido mal formado.');
}
export async function human(rq, env, token) {
  if (!env.TURNSTILE_SECRET) return;
  if (!env.TURNSTILE_SITEKEY) { console.error('Hay TURNSTILE_SECRET pero falta TURNSTILE_SITEKEY'); throw new Bad('El servidor está sin terminar de configurar.', 503); }
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: String(token || ''), remoteip: rq.headers.get('cf-connecting-ip') || '' }) }).then(r => r.json()).catch(() => null);
  if (!r?.success) throw new Bad('No pasó la comprobación anti-robots. Recargue la página e intente de nuevo.', 403);
}
export const spend = async (env, que) => {
  const n = (await env.DB.prepare('INSERT INTO usos (dia, que, n) VALUES (?1, ?2, 1) ON CONFLICT (dia, que) DO UPDATE SET n = n + 1 RETURNING n').bind(today(), que).first()).n;
  if (n === 1) await env.DB.prepare('DELETE FROM usos WHERE dia < ?1').bind(new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)).run();   // los contadores viejos no se guardan
  return n;
};
export const refund = (env, que) => env.DB.prepare('UPDATE usos SET n = n - 1 WHERE dia = ?1 AND que = ?2').bind(today(), que).run();
// parte de la base de datos ya ocupada, de 0 a 1. El plan gratis de D1 da 500 MB por base
export const espacio = async env => ((await env.DB.prepare('SELECT 1').all()).meta?.size_after || 0) / ((+env.BASE_MB || 500) * 1e6);
