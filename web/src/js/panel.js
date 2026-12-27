// SPDX-License-Identifier: GPL-3.0-or-later
// Visitas: la página avisa qué parte se abrió, sin cookies. Y el panel, que solo ve quien administra la web.
import { $, h, api, ready, Srv, toast } from './common.js';
import { es } from './idioma.js';
const ya = new Set();
export function visita(que) {
  if (ya.has(que)) return; ya.add(que); let de = ''; try { de = new URL(document.referrer).hostname; } catch {}
  fetch('/api/visita', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ que, de }) }).catch(() => {});
}
const PARTE = { inicio: 'Portada', convertir: 'Convertidor', comunidad: 'Comunidad', pedidos: 'Pedidos', studio: 'Studio', grabar: 'Guía para grabar', grabador: 'Bajaron el grabador', actualizado: 'Actualizaron su YC600' };
const num = n => n.toLocaleString('es-CR'), suma = (l, k = 'n') => l.reduce((a, x) => a + x[k], 0), S = (t, a, ...k) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const i in a) e.setAttribute(i, a[i]); e.append(...k); return e; };
const pais = c => { try { return new Intl.DisplayNames(['es'], { type: 'region' }).of(c); } catch { return c; } };
const fecha = t => t ? new Date(t).toLocaleDateString('es-CR', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Nunca';
const dia = d => new Date(d + 'T12:00:00').toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'long' }), corto = d => new Date(d + 'T12:00:00').toLocaleDateString('es-CR', { day: 'numeric', month: 'short' });

// barras de visitantes por día: una sola serie. El detalle sale al pasar el mouse, tocar o con las flechas
function barras(dias) {
  const caja = h('div', { class: 'pg', tabIndex: 0, role: 'img', 'aria-label': `Visitantes por día en los últimos ${dias.length} días. Total: ${suma(dias)}. Use las flechas para recorrer los días.` }), tip = h('div', { class: 'ptip', hidden: true }); let sel = -1;
  const dibuja = () => {
    const W = caja.clientWidth || 800, H = 240, ab = 26, iz = 40, mx = Math.max(4, ...dias.map(d => d.n)), p10 = 10 ** Math.floor(Math.log10(mx)), paso = [.5, 1, 2, 5].map(k => k * p10).find(p => p >= 1 && mx / p <= 4) || 5 * p10, top = Math.ceil(mx / paso) * paso, y = v => 10 + (H - ab - 10) * (1 - v / top), a = (W - iz) / dias.length, s = S('svg', { width: W, height: H, 'aria-hidden': 'true' });
    for (let v = 0; v <= top; v += paso) s.append(S('path', { d: `M${iz} ${y(v)}H${W}`, class: v ? 'gl' : 'gb' }), S('text', { x: iz - 8, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
    dias.forEach((d, i) => {
      const w = Math.min(24, Math.max(3, a - 2)), x = iz + a * i + (a - w) / 2, t = y(d.n), r = Math.min(4, w / 2, y(0) - t);
      if (d.n) s.append(S('path', { d: `M${x} ${y(0)}V${t + r}Q${x} ${t} ${x + r} ${t}H${x + w - r}Q${x + w} ${t} ${x + w} ${t + r}V${y(0)}Z`, class: 'gd' + (i === sel ? ' on' : '') }));
      const cada = W < 520 ? 10 : 5; if ((dias.length - 1 - i) % cada === 0) s.append(S('text', { x: iz + a * (i + .5), y: H - 6, 'text-anchor': i === dias.length - 1 ? 'end' : 'middle' }, i === dias.length - 1 ? 'hoy' : corto(d.dia)));
    });
    caja.replaceChildren(s, tip); tip.hidden = sel < 0;
    if (sel >= 0) { const d = dias[sel]; tip.replaceChildren(h('b', {}, dia(d.dia)), h('span', {}, `${num(d.n)} ${d.n === 1 ? 'visitante' : 'visitantes'}`), h('span', {}, `${num(d.studio)} abrieron el Studio`), h('span', {}, `${num(d.miembros)} ${d.miembros === 1 ? 'registro' : 'registros'}, ${num(d.triggers)} ${d.triggers === 1 ? 'trigger' : 'triggers'}`)); tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, iz + a * (sel + .5) - tip.offsetWidth / 2)) + 'px'; }
  };
  const va = i => { i = i < 0 ? -1 : Math.min(dias.length - 1, i); if (i !== sel) { sel = i; dibuja(); } };
  caja.onpointermove = caja.onpointerdown = e => { const b = caja.getBoundingClientRect(); va(Math.max(0, Math.floor((e.clientX - b.left - 40) / ((b.width - 40) / dias.length)))); }; caja.onpointerleave = caja.onblur = () => va(-1);
  caja.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); va(sel < 0 ? dias.length - 1 : Math.max(0, sel + k)); } };
  new ResizeObserver(dibuja).observe(caja); return caja;
}
const tabla = (titulo, l, nombre) => { const m = Math.max(1, ...l.map(x => x.n)); return h('section', { class: 'pl' }, h('h3', {}, titulo), l.length ? h('ul', {}, l.map(x => h('li', {}, h('span', {}, nombre(x.que)), h('b', {}, num(x.n)), h('i', { style: `width:${x.n / m * 100}%` })))) : h('p', { class: 'small' }, 'Todavía no hay datos.')); };
const dato = (n, t, m) => h('div', { class: 'pd' }, h('strong', {}, num(n)), h('span', {}, t), m ? h('small', {}, m) : null);
const csv = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };   // con apóstrofo, Excel no lo toma como fórmula
function baja(gente) {
  const t = '\ufeff' + [['Número', 'Nombre', 'Correo', 'Se registró', 'Última vez', 'Triggers', 'Pruebas'], ...gente.map(p => [p.num, p.nombre, p.correo, new Date(p.creado).toISOString().slice(0, 10), p.ultima ? new Date(p.ultima).toISOString().slice(0, 10) : '', p.triggers, p.ensayos])].map(f => f.map(csv).join(',')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([t], { type: 'text/csv' })), download: 'miembros-trigger-lab.csv' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export async function cargaPanel() {
  const c = $('#panelc'); await ready;
  if (!Srv.yo?.jefe) { c.replaceChildren(h('p', { class: 'note' }, Srv.yo ? 'Esta página es solo para quien administra la web.' : 'Entre con su cuenta para ver esta página.')); return; }
  let r; try { r = await api('panel'); } catch (e) { c.replaceChildren(h('p', { class: 'note err' }, e.message)); return; }
  const d = r.dias, hoy = d.at(-1), n = d.length, buscar = h('input', { type: 'search', placeholder: 'Buscar por nombre o correo', 'aria-label': 'Buscar miembros' }), cuerpo = h('tbody');
  const filas = () => { const q = buscar.value.trim().toLowerCase(), l = r.gente.filter(p => !q || (p.nombre + ' ' + p.correo).toLowerCase().includes(q)); cuerpo.replaceChildren(...l.slice(0, 300).map(p => h('tr', {}, h('td', {}, String(p.num)), h('td', {}, h('b', {}, p.nombre)), h('td', {}, p.correo), h('td', {}, fecha(p.creado)), h('td', {}, fecha(p.ultima)), h('td', {}, num(p.triggers)), h('td', {}, num(p.ensayos))))); if (!l.length) cuerpo.append(h('tr', {}, h('td', { colSpan: 7 }, q ? 'Nadie con ese nombre o correo.' : 'Todavía no se registró nadie.'))); };
  buscar.oninput = filas; filas();
  const accion = (slug, a, seguro) => async e => { const b = e.currentTarget; if (seguro && !b.dataset.si) { b.dataset.si = 1; b.textContent = 'Sí, borrarlo'; return; } b.disabled = true; try { await api('admin', { method: 'POST', body: JSON.stringify({ slug, accion: a }) }); toast('Listo'); cargaPanel(); } catch (x) { b.disabled = false; toast(x.message); } };
  c.replaceChildren(...[
    h('div', { class: 'pds' }, dato(hoy.n, 'visitantes hoy'), dato(suma(d.slice(-7)), 'en 7 días'), dato(suma(d), `en ${n} días`), dato(r.total.miembros, 'miembros', suma(d.slice(-7), es('miembros')) ? `${num(suma(d.slice(-7), es('miembros')))} nuevos en 7 días` : ''), dato(r.total.triggers, 'triggers de la gente'), dato(r.total.ensayos, 'pruebas en ECU'), dato(r.total.pedidos, 'pedidos abiertos')),
    h('p', { class: r.espacio > .7 ? 'err' : 'small' }, `Base de datos: ${(r.espacio * 100).toLocaleString('es-CR', { maximumFractionDigits: 1 })} % ocupada.` + (r.espacio > .8 ? ' Ya no se guardan las capturas nuevas; los triggers sí.' : '')),
    h('h2', {}, 'Visitantes por día'), h('p', { class: 'small' }, 'Cada quien cuenta una vez por día, con la hora de Costa Rica.'), barras(d),
    h('details', {}, h('summary', {}, 'Ver los números'), h('div', { class: 'ptw' }, h('table', {}, h('thead', {}, h('tr', {}, ['Día', 'Visitantes', 'Studio', 'Registros', 'Triggers'].map(x => h('th', {}, x)))), h('tbody', {}, [...d].reverse().map(x => h('tr', {}, h('td', {}, corto(x.dia)), h('td', {}, num(x.n)), h('td', {}, num(x.studio)), h('td', {}, num(x.miembros)), h('td', {}, num(x.triggers)))))))),
    h('div', { class: 'pls' }, tabla('Qué abrieron', r.partes, x => PARTE[x] || x), tabla('De dónde son', r.paises, pais), tabla('Con qué entran', r.aparatos, x => x), tabla('Desde qué sitio llegan', r.origenes, x => x)),
    h('p', { class: 'small' }, `Suma de los últimos ${n} días. Los que llegan desde WhatsApp casi nunca dicen de dónde vienen.`),
    r.revisar.length ? h('h2', {}, 'Para revisar') : null,
    r.revisar.length ? h('div', { class: 'prv' }, r.revisar.map(t => h('div', {}, h('p', {}, h('b', {}, t.nombre), ` de ${t.autor}. ${t.reportes} ${t.reportes === 1 ? 'reporte' : 'reportes'}${t.estado !== 'visible' ? ', oculto' : ''}.`, t.nota ? h('span', { class: 'small' }, ' ' + t.nota) : null), h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: accion(t.slug, 'mostrar') }, 'Está bien'), t.estado === 'visible' ? h('button', { class: 'btn', onclick: accion(t.slug, 'ocultar') }, 'Ocultar') : null, h('button', { class: 'btn', onclick: accion(t.slug, 'borrar', true) }, 'Borrar'))))) : null,
    h('h2', {}, 'Miembros'), h('div', { class: 'pbus' }, buscar, h('button', { class: 'btn', onclick: () => baja(r.gente) }, 'Bajar la lista')),
    h('div', { class: 'ptw' }, h('table', {}, h('thead', {}, h('tr', {}, ['N.º', 'Nombre', 'Correo', 'Se registró', 'Última vez', 'Triggers', 'Pruebas'].map(x => h('th', {}, x)))), cuerpo)), h('p', { class: 'small' }, 'Los correos son datos personales: úselos solo para lo que dice la página de privacidad.')].filter(Boolean));
}
