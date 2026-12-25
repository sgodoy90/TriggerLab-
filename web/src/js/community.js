// SPDX-License-Identifier: GPL-3.0-or-later
import { $, $$, h, api, ready, Srv, store, toast, human, BASE, wheelSVG, stripSVG, wheelName, studioURL, downloadYC } from './common.js';
export const mine = { all: () => store.get('tl.mios', []), save(l) { return store.set('tl.mios', l); }, add(p) { return this.save([p, ...this.all().filter(x => x.id !== p.id)]); }, del(id) { this.save(this.all().filter(x => x.id !== id)); } };
const TIPOS = [['', 'Todos'], ['Cigüeñal', 'Cigüeñal'], ['Cigüeñal + leva', 'Con leva'], ['Distribuidor', 'Distribuidor'], ['probados', 'Probados'], ['mios', 'Los míos']];
export const veh = t => [t.marca, t.modelo, t.anio, t.motor].filter(Boolean).join(' ');
const S = { tipo: '', q: '', list: [], next: 0, seq: 0 };
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hay = t => norm([t.nombre, t.titulo, t.nota, t.probado, veh(t), t.ecu, t.autor, wheelName(t)].join(' '));

// Qué tan comprobado está. Lo dicen las personas que lo probaron en una ECU real, y en cuál.
export function nivel(t) {
  const ok = t.pruebas || 0, no = t.fallas || 0;
  if (no && no >= ok) return ['mal', no > 1 ? `No funcionó a ${no} personas` : 'No funcionó en una ECU'];
  if (ok >= 3) return ['ok', `Confirmado por ${ok} personas`]; if (ok === 2) return ['ok', 'Probado en 2 ECU'];
  return ok || t.probado ? ['ok', 'Probado en una ECU'] : ['no', 'Sin probar en ECU'];
}
function card(t) {
  const [clase, estado] = nivel(t);
  return h('button', { class: 'card', onclick: () => detail(t) }, wheelSVG(t, 150), h('b', {}, t.nombre),
    h('span', {}, veh(t) || t.titulo || wheelName(t)), t.ecu ? h('span', {}, 'ECU ' + t.ecu) : null,
    h('span', { class: clase }, estado), stripSVG(t, 18));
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
  const rows = [['Vehículo', veh(t)], ['ECU', t.ecu], ['Rueda', wheelName(t)], ['Sensores', t.sensores], ['Ciclo', `${t.cycle}° en ${t.n} pasos`], ['Subido por', t.autor], ['Estado', nivel(t)[1] + (t.probado ? '. ' + t.probado : nivel(t)[0] === 'no' ? '. Pruébelo en banco antes de confiar en él.' : '')]].filter(r => r[1]);
  const acts = h('div', { class: 'acts' }, h('a', { class: 'btn big ink', href: studioURL(t) }, 'Abrir en el Studio'), h('button', { class: 'btn big', onclick: () => downloadYC(t) }, 'Descargar .yc'));
  const more = h('div', { class: 'acts' });
  if (t.slug && !t.base) {
    const url = location.origin + '/t/' + t.slug;
    more.append(h('button', { class: 'lk', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { toast(url); } } }, 'Copiar enlace'), h('span', {}, ' '),
      h('button', { class: 'lk', onclick: () => ensayo(t) }, 'Lo probé en una ECU'), h('span', {}, ' '),
      h('button', { class: 'lk', onclick: e => act(e.target, `triggers/${t.slug}/reporte`, 'Reportado. Lo vamos a revisar.') }, 'Reportar un problema'));
  }
  if (t.id) more.append(h('button', { class: 'lk', onclick: () => remove(t) }, t.clave ? 'Borrar de la comunidad y de aquí' : 'Borrar'), h('span', {}, ' '), t.slug ? null : h('button', { class: 'lk', onclick: () => publish(t) }, 'Publicarlo'));
  dialog(h('div', { class: 'dd' }, h('div', { class: 'l' }, wheelSVG(t, 270)), h('div', { class: 'r' }, h('h2', {}, t.nombre), t.titulo ? h('p', {}, t.titulo) : null, stripSVG(t, 30),
    h('table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, String(b)))))), t.nota ? h('p', { class: 'small' }, t.nota) : null,
    t.ensayos?.length ? h('div', { class: 'ens' }, h('h3', {}, 'Pruebas en ECU'), t.ensayos.map(e => h('p', { class: e.ok ? 'ok' : 'mal' }, h('b', {}, (e.ok ? 'Funcionó en ' : 'No funcionó en ') + e.ecu), h('span', {}, [e.vehiculo, e.nota, `${e.autor}, ${new Date(e.creado).toLocaleDateString('es')}`].filter(Boolean).join('. '))))) : null,
    t.foto ? h('img', { class: 'evid', src: '/api/triggers/' + t.slug + '/foto', alt: 'Captura de donde salió el trigger', loading: 'lazy' }) : null, acts, more)));
}
// «Lo probé»: pide en qué ECU y qué pasó, que es lo que le sirve al siguiente
function ensayo(t) {
  const v = id => $('#' + id).value.trim(), err = h('p', { class: 'err', role: 'alert' }), go = h('button', { class: 'btn big ink', type: 'submit' }, 'Anotar mi prueba');
  const res = h('select', { id: 'eOk' }, h('option', { value: '1' }, 'Funcionó: la ECU leyó RPM y sincronizó'), h('option', { value: '0' }, 'No funcionó'));
  dialog(h('form', { class: 'dform', onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true;
    try { const r = await api(`triggers/${t.slug}/probado`, { method: 'POST', body: JSON.stringify({ ok: res.value === '1', ecu: v('eEcu'), vehiculo: v('eVeh'), nota: v('eNot'), autor: v('eAut'), humano: await human() }) }); store.set('tl.alias', v('eAut')); toast('Gracias. Su prueba ya se ve en el trigger.'); detail({ ...t, ...r }); load(); }
    catch (x) { err.textContent = x.message; go.disabled = false; }
  } }, h('h2', {}, 'Lo probé en una ECU'), h('p', {}, t.nombre), h('label', { class: 'fld' }, 'Resultado', res),
    field('eEcu', 'Número de la ECU', { value: t.ecu || '', required: true, minLength: 3, maxLength: 40, placeholder: '89661-02170' }), field('eVeh', 'Vehículo y motor', { value: veh(t), maxLength: 80, placeholder: 'Toyota Corolla 1995 4A-FE' }),
    field('eNot', 'Qué conviene saber', { rows: 2, maxLength: 300 }, 'Polaridad, desfase, canales, códigos que quedaron.'), field('eAut', 'Su nombre o apodo', { value: store.get('tl.alias', ''), maxLength: 30 }), err, h('div', { class: 'acts' }, go)));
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
  const go = h('button', { class: 'btn big ink', type: 'submit' }, 'Publicar para todos');
  const f = h('form', { class: 'dform', onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'Subiendo…';
    try {
      const o = { nombre: v('pNom'), marca: v('pMar'), modelo: v('pMod'), anio: v('pAni'), motor: v('pMot'), ecu: v('pEcu'), sensores: v('pSen'), nota: v('pNot'), autor: v('pAut'), probado: $('#pOk').checked, n: t.n, d: t.d, cycle: t.cycle };
      const r = await api('triggers', { method: 'POST', body: JSON.stringify({ ...o, foto: foto && $('#pFoto').checked ? foto : undefined, humano: await human() }) });
      store.set('tl.alias', o.autor);
      const saved = { ...o, probado: undefined, id: t.id || r.slug, slug: r.slug, clave: r.clave, foto: r.foto }; mine.add(saved); toast('Listo: ya lo puede ver todo el mundo'); detail({ ...saved, probado: '', pruebas: o.probado ? 1 : 0, ...await api('triggers/' + r.slug).catch(() => ({})) }); load();
    } catch (x) { err.textContent = x.message; go.disabled = false; go.textContent = 'Publicar para todos'; }
  } }, h('h2', {}, 'Publicar este trigger'), Srv.on ? null : h('p', { class: 'err' }, 'Esta copia de la web no tiene servidor, así que todavía no se puede compartir. Puede guardarlo para usted.'),
    field('pNom', 'Nombre', { value: t.nombre || '', required: true, maxLength: 40 }), h('div', { class: 'two' }, field('pMar', 'Marca', { value: t.marca || '', maxLength: 30, placeholder: 'Toyota' }), field('pMod', 'Modelo', { value: t.modelo || '', maxLength: 40, placeholder: 'Corolla' }), field('pAni', 'Año', { value: t.anio || '', maxLength: 12, placeholder: '1995' }), field('pMot', 'Motor', { value: t.motor || '', maxLength: 30, placeholder: '4A-FE' }), field('pEcu', 'Número de la ECU', { value: t.ecu || '', maxLength: 40, placeholder: '89661-02170' }), field('pSen', 'Sensores', { value: t.sensores || '', maxLength: 60, placeholder: 'Cigüeñal y leva inductivos' })),
    field('pNot', 'Notas para quien lo use', { value: t.nota || '', rows: 3, maxLength: 600 }, 'De dónde salió la señal, y qué hizo falta para que la ECU arrancara.'),
    field('pAut', 'Su nombre o apodo', { value: store.get('tl.alias', ''), maxLength: 30 }, 'Sale como autor del trigger.'),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pOk' }), 'Ya lo probé en una ECU real y funcionó. Hace falta el número de la ECU.'),
    foto ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pFoto' }), 'Adjuntar la captura original, para que otros puedan comparar. Revise que no muestre datos personales.') : null,
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', required: true }), 'Es mío o puedo compartirlo. Acepto que quede público con la licencia CC BY-SA 4.0: cualquiera puede usarlo y mejorarlo, nombrando al autor y compartiendo igual.'), err, h('div', { class: 'acts' }, go));
  if (!Srv.on) go.disabled = true;
  dialog(f);
}
export async function openShared(slug) {
  await ready; const b = BASE.find(x => x.slug === slug); if (b) return detail(b);
  try { detail(await api('triggers/' + slug)); } catch (e) { toast(e.message); }
}
// Trigger que llega desde el Studio con el botón «Publicar»
export function fromStudio(b) {
  try { const o = JSON.parse(atob(b.replace(/-/g, '+').replace(/_/g, '/'))), n = o.n | 0; if (n < 2 || n > 240 || !Array.isArray(o.d) || o.d.length !== n || o.d.some(v => !(Number.isInteger(v) && v >= 0 && v < 64))) throw 0; publish({ n, d: o.d, cycle: o.cycle === 360 ? 360 : 720, nombre: String(o.en || '').slice(0, 40) }); }
  catch { toast('El trigger que llegó del Studio está dañado.'); }
}
export function initCommunity() {
  $('#tipos').append(...TIPOS.map(([v, l]) => h('button', { 'aria-pressed': String(!v), onclick: e => { S.tipo = v; $$('#tipos button').forEach(b => b.setAttribute('aria-pressed', String(b === e.target))); load(); } }, l)));
  let t; $('#q').oninput = e => { S.q = e.target.value; clearTimeout(t); t = setTimeout(load, 220); };
  $('#more').onclick = () => load(true);
  const pick = ['4afe', 'gdi16', '60-2c', 'honda24', '36-2c3', '36-1c', 'ne24g2', '24-1c', '12-1c', 'hall4-1', '36-2c'];
  $('#rail').append(...pick.map(id => BASE.find(b => b.slug === 'base-' + id)).filter(Boolean).map(t => h('button', { onclick: () => detail(t) }, wheelSVG(t, 230), h('b', {}, t.nombre), h('span', {}, t.probado ? 'Probado en una ECU' : wheelName(t)))));
}
