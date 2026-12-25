// SPDX-License-Identifier: GPL-3.0-or-later
import { $, $$, h, api, ready, Srv, store, toast, human, BASE, wheelSVG, stripSVG, wheelName, studioURL, downloadYC } from './common.js';
export const mine = { all: () => store.get('tl.mios', []), save(l) { return store.set('tl.mios', l); }, add(p) { return this.save([p, ...this.all().filter(x => x.id !== p.id)]); }, del(id) { this.save(this.all().filter(x => x.id !== id)); } };
const TIPOS = [['', 'Todos'], ['Cigüeñal', 'Cigüeñal'], ['Cigüeñal + leva', 'Con leva'], ['Distribuidor', 'Distribuidor'], ['probados', 'Probados'], ['mios', 'Los míos']];
export const veh = t => [t.marca, t.modelo, t.anio, t.motor].filter(Boolean).join(' ');
const S = { tipo: '', q: '', list: [], next: 0, seq: 0 };
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hay = t => norm([t.nombre, t.titulo, t.nota, t.probado, veh(t), t.ecu, t.autor, wheelName(t)].join(' '));

function card(t) {
  const ok = t.probado || t.pruebas > 0;
  return h('button', { class: 'card', onclick: () => detail(t) }, wheelSVG(t, 150), h('b', {}, t.nombre),
    h('span', {}, veh(t) || t.titulo || wheelName(t)), t.ecu ? h('span', {}, 'ECU ' + t.ecu) : null,
    ok ? h('span', { class: 'ok' }, t.pruebas > 1 ? `Probado por ${t.pruebas} personas` : 'Probado en una ECU') : null, stripSVG(t, 18));
}
export async function load(more = false) {
  const me = ++S.seq; await ready; if (me !== S.seq) return;
  const words = norm(S.q).split(/\s+/).filter(Boolean), pass = t => words.every(w => hay(t).includes(w));
  const base = BASE.filter(t => (!S.tipo || (S.tipo === 'probados' ? t.probado : t.tipo === S.tipo)) && pass(t));
  let note = '';
  if (S.tipo === 'mios') { S.list = mine.all().filter(pass); S.next = 0; if (!S.list.length) note = 'Aquí quedan los triggers que guarda en este navegador. Convierta una captura y pulse «Guardar para mí».'; }
  else if (Srv.on) {
    try {
      const r = await api('triggers?' + new URLSearchParams({ q: S.q, tipo: S.tipo, desde: more ? S.next : 0 }));
      if (me !== S.seq) return;
      S.list = more ? [...S.list, ...r.triggers] : [...r.triggers, ...base]; S.next = r.sigue || 0;
    } catch (e) { S.list = base; S.next = 0; note = 'No se pudieron cargar los triggers de la comunidad. Se muestra la biblioteca de Trigger Lab.'; }
  } else { S.list = base; S.next = 0; note = 'Se muestra la biblioteca de Trigger Lab. Los triggers de la comunidad aparecen cuando el servidor está conectado.'; }
  if (!S.list.length && !note) note = `Nada para «${S.q}». Pruebe con el número de la ECU o la rueda (36-2), o suba el suyo.`;
  $('#comNote').textContent = note; $('#grid').replaceChildren(...S.list.map(card)); $('#more').hidden = !S.next;
}
export function dialog(...kids) {
  const d = $('#dlg'); d.replaceChildren(h('button', { class: 'x shut', 'aria-label': 'Cerrar', onclick: () => d.close() }, '✕'), ...kids);
  if (!d.open) d.showModal(); d.scrollTop = 0; return d;
}
export function detail(t) {
  const rows = [['Vehículo', veh(t)], ['ECU', t.ecu], ['Rueda', wheelName(t)], ['Sensores', t.sensores], ['Ciclo', `${t.cycle}° en ${t.n} pasos`], ['Subido por', t.autor], ['Comprobado', t.probado || (t.pruebas ? `${t.pruebas} ${t.pruebas === 1 ? 'persona' : 'personas'}` : 'Todavía no. Verifíquelo antes de confiar en él.')]].filter(r => r[1]);
  const acts = h('div', { class: 'acts' }, h('a', { class: 'btn big ink', href: studioURL(t) }, 'Abrir en el Studio'), h('button', { class: 'btn big', onclick: () => downloadYC(t) }, 'Descargar .yc'));
  const more = h('div', { class: 'acts' });
  if (t.slug && !t.base) {
    const url = location.origin + '/t/' + t.slug;
    more.append(h('button', { class: 'lk', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { toast(url); } } }, 'Copiar enlace'), h('span', {}, ' '),
      h('button', { class: 'lk', onclick: e => act(e.target, `triggers/${t.slug}/probado`, 'Gracias. Queda anotado que funcionó.') }, 'Lo probé y funcionó'), h('span', {}, ' '),
      h('button', { class: 'lk', onclick: e => act(e.target, `triggers/${t.slug}/reporte`, 'Reportado. Lo vamos a revisar.') }, 'Reportar un problema'));
  }
  if (t.id) more.append(h('button', { class: 'lk', onclick: () => remove(t) }, t.clave ? 'Borrar de la comunidad y de aquí' : 'Borrar'), h('span', {}, ' '), t.slug ? null : h('button', { class: 'lk', onclick: () => publish(t) }, 'Compartirlo'));
  dialog(h('div', { class: 'dd' }, h('div', { class: 'l' }, wheelSVG(t, 270)), h('div', { class: 'r' }, h('h2', {}, t.nombre), t.titulo ? h('p', {}, t.titulo) : null, stripSVG(t, 30),
    h('table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, String(b)))))), t.nota ? h('p', { class: 'small' }, t.nota) : null,
    t.foto ? h('img', { class: 'evid', src: '/api/triggers/' + t.slug + '/foto', alt: 'Captura de donde salió el trigger', loading: 'lazy' }) : null, acts, more)));
}
async function act(btn, path, ok) { btn.disabled = true; try { const r = await api(path, { method: 'POST', body: JSON.stringify({ humano: await human() }) }); toast(r.ya ? 'Ya lo había anotado desde aquí.' : ok); } catch (e) { toast(e.message); btn.disabled = false; } }
async function remove(t) {
  if (t.clave) try { await api('triggers/' + t.slug, { method: 'DELETE', headers: { 'x-clave': t.clave } }); } catch (e) { return toast(e.message); }
  mine.del(t.id); $('#dlg').close(); toast('Borrado'); load();
}
const field = (id, label, at = {}, small) => h('label', { class: 'fld' }, label, at.rows ? h('textarea', { id, ...at }) : h('input', { type: 'text', id, ...at }), small ? h('small', {}, small) : null);
export async function publish(t, foto) {
  await ready;
  const v = id => $('#' + id).value.trim(), err = h('p', { class: 'err', role: 'alert' });
  const vis = h('select', { id: 'pVis' }, h('option', { value: 'publico' }, 'Público: lo encuentra cualquiera'), h('option', { value: 'enlace' }, 'Privado: solo quien tenga el enlace'));
  const go = h('button', { class: 'btn big ink', type: 'submit' }, 'Compartir trigger');
  const f = h('form', { class: 'dform', onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Subiendo…';
    try {
      const o = { nombre: v('pNom'), marca: v('pMar'), modelo: v('pMod'), anio: v('pAni'), motor: v('pMot'), ecu: v('pEcu'), sensores: v('pSen'), nota: v('pNot'), autor: v('pAut'), visibilidad: vis.value, n: t.n, d: t.d, cycle: t.cycle };
      const r = await api('triggers', { method: 'POST', body: JSON.stringify({ ...o, foto: foto && $('#pFoto').checked ? foto : undefined, humano: await human() }) });
      store.set('tl.alias', o.autor);
      const saved = { ...o, id: t.id || r.slug, slug: r.slug, clave: r.clave, foto: r.foto }; mine.add(saved); toast(vis.value === 'publico' ? 'Listo: ya está en la comunidad' : 'Listo: compártalo con el enlace'); detail(saved); load();
    } catch (x) { err.textContent = x.message; go.disabled = false; go.textContent = 'Compartir trigger'; }
  } }, h('h2', {}, 'Compartir este trigger'), Srv.on ? null : h('p', { class: 'err' }, 'Esta copia de la web no tiene servidor, así que todavía no se puede compartir. Puede guardarlo para usted.'),
    field('pNom', 'Nombre', { value: t.nombre || '', required: true, maxLength: 40 }), h('div', { class: 'two' }, field('pMar', 'Marca', { value: t.marca || '', maxLength: 30, placeholder: 'Toyota' }), field('pMod', 'Modelo', { value: t.modelo || '', maxLength: 40, placeholder: 'Corolla' }), field('pAni', 'Año', { value: t.anio || '', maxLength: 12, placeholder: '1995' }), field('pMot', 'Motor', { value: t.motor || '', maxLength: 30, placeholder: '4A-FE' }), field('pEcu', 'Número de la ECU', { value: t.ecu || '', maxLength: 40, placeholder: '89661-02170' }), field('pSen', 'Sensores', { value: t.sensores || '', maxLength: 60, placeholder: 'Cigüeñal y leva inductivos' })),
    field('pNot', 'Notas para quien lo use', { value: t.nota || '', rows: 3, maxLength: 600 }, 'De dónde salió la señal, y qué hizo falta para que la ECU arrancara.'),
    h('div', { class: 'two' }, field('pAut', 'Su nombre o apodo', { value: store.get('tl.alias', ''), maxLength: 30 }), h('label', { class: 'fld' }, 'Quién lo ve', vis)),
    foto ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pFoto' }), 'Adjuntar la captura original, para que otros puedan comparar. Revise que no muestre datos personales.') : null,
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', required: true }), 'Es mío o puedo compartirlo, y acepto que otros lo usen y lo mejoren.'), err, h('div', { class: 'acts' }, go));
  if (!Srv.on) go.disabled = true;
  dialog(f);
}
export async function openShared(slug) {
  await ready; const b = BASE.find(x => x.slug === slug); if (b) return detail(b);
  try { detail(await api('triggers/' + slug)); } catch (e) { toast(e.message); }
}
export function initCommunity() {
  $('#tipos').append(...TIPOS.map(([v, l]) => h('button', { 'aria-pressed': String(!v), onclick: e => { S.tipo = v; $$('#tipos button').forEach(b => b.setAttribute('aria-pressed', String(b === e.target))); load(); } }, l)));
  let t; $('#q').oninput = e => { S.q = e.target.value; clearTimeout(t); t = setTimeout(load, 220); };
  $('#more').onclick = () => load(true);
  const pick = ['4afe', 'gdi16', '60-2c', 'honda24', '36-2c3', '36-1c', 'ne24g2', '24-1c', '12-1c', 'hall4-1', '36-2c'];
  $('#rail').append(...pick.map(id => BASE.find(b => b.slug === 'base-' + id)).filter(Boolean).map(t => h('button', { onclick: () => detail(t) }, wheelSVG(t, 230), h('b', {}, t.nombre), h('span', {}, t.probado ? 'Probado en una ECU' : wheelName(t)))));
}
