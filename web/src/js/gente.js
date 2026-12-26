// SPDX-License-Identifier: GPL-3.0-or-later
// Pedidos («busco el trigger de…») y la lista de los que más aportan.
import { $, h, api, ready, Srv, toast, human, dialog, field } from './common.js';
import { MARCAS } from './catalogo.js';
import { asegura } from './cuenta.js';
import { verFicha, verMiembro, openShared } from './community.js';
const nota = t => ($('#comNote').textContent = t);
const cuantos = (n, uno, mas) => (n === 1 ? uno : `${n} ${mas}`);

export async function cargaPedidos() {
  await ready; const box = $('#lista'); let l = []; nota('');
  if (!Srv.on) { box.replaceChildren(); return nota('Los pedidos aparecen cuando el servidor está conectado.'); }
  try { l = await api('pedidos'); } catch (e) { box.replaceChildren(); return nota(e.message); }
  if (!l.length) nota('Todavía nadie pidió nada. Si no encuentra el trigger de un motor, pídalo aquí: alguien puede tenerlo.');
  box.replaceChildren(...l.map(p => {
    const mas = h('button', { class: 'btn' + (p.busco ? '' : ' ink'), disabled: p.busco, onclick: async () => { if (!await asegura('Así sabemos cuánta gente lo busca. Es gratis.')) return; try { await api(`pedidos/${p.id}/busco`, { method: 'POST', body: JSON.stringify({ humano: await human() }) }); toast('Anotado'); cargaPedidos(); } catch (e) { toast(e.message); } } }, p.busco ? 'Usted lo busca' : 'Yo también lo busco');
    return h('article', { class: 'ped' + (p.cumplido ? ' ya' : '') }, h('div', {}, h('h2', {}, `${p.marca} ${p.motor}`), h('p', {}, [p.modelo, p.anio, p.ecu && 'ECU ' + p.ecu].filter(Boolean).join(', ')), p.nota ? h('p', { class: 'small' }, p.nota) : null, h('p', { class: 'small' }, `Lo pidió ${p.autor}. ` + (p.cumplido ? '' : cuantos(p.n, 'Lo busca una persona.', 'personas lo buscan.')))),
      h('div', { class: 'acts' }, p.cumplido ? [h('b', { class: 'ok' }, 'Ya está'), h('button', { class: 'btn ink', onclick: () => openShared(p.cumplido) }, 'Ver el trigger')] : [mas, h('a', { class: 'btn', href: '#convertir' }, 'Yo lo tengo'), p.hay ? h('button', { class: 'lk', onclick: () => verFicha(p.marca, p.ficha) }, 'Ver los que hay') : null],
        p.mio ? h('button', { class: 'lk', onclick: async e => { if (!e.target.dataset.si) { e.target.dataset.si = 1; e.target.textContent = 'Sí, borrarlo'; return; } try { await api('pedidos/' + p.id, { method: 'DELETE' }); cargaPedidos(); } catch (x) { toast(x.message); } } }, 'Borrar') : null));
  }));
}
export async function pide(marca = '', motor = '') {
  if (!await asegura('Para pedir un trigger hace falta una cuenta. Es gratis.')) return;
  const v = id => $('#' + id).value.trim(), err = h('p', { class: 'err', role: 'alert' }), go = h('button', { class: 'btn big ink', type: 'submit' }, 'Pedirlo'); let igual = false;
  dialog(h('form', { class: 'dform', onsubmit: async e => {
    e.preventDefault(); err.replaceChildren(); go.disabled = true;
    try { const r = await api('pedidos', { method: 'POST', body: JSON.stringify({ marca: v('dMar'), motor: v('dMot'), modelo: v('dMod'), anio: v('dAni'), ecu: v('dEcu'), nota: v('dNot'), igual, humano: await human() }) }); $('#dlg').close(); toast(r.sumado ? 'Ya lo habían pedido: lo sumamos a usted' : 'Pedido publicado'); location.hash === '#pedidos' ? cargaPedidos() : (location.hash = '#pedidos'); }
    catch (x) { err.append(x.message); if (x.ficha) { igual = true; go.textContent = 'Pedirlo igual'; const m = v('dMar'); err.append(' ', h('button', { class: 'lk', type: 'button', onclick: () => { $('#dlg').close(); verFicha(m, x.ficha); } }, 'Ver los que hay')); } go.disabled = false; }
  } }, h('h2', {}, 'Pedir un trigger'), h('p', {}, 'Cuando alguien suba uno de ese motor, el pedido queda marcado como resuelto.'),
    h('div', { class: 'two' }, field('dMar', 'Marca', { value: marca, required: true, maxLength: 30, placeholder: 'Nissan', autocomplete: 'off' }), field('dMot', 'Motor', { value: motor, required: true, maxLength: 30, placeholder: 'SR20DE', autocomplete: 'off' }), field('dMod', 'Modelo', { maxLength: 40, placeholder: 'Sentra' }), field('dAni', 'Año', { maxLength: 12, placeholder: '1994 o 1994-1999' })),
    h('datalist', { id: 'dMarL' }, MARCAS.map(m => h('option', { value: m }))), field('dEcu', 'Número de la ECU, si lo tiene', { maxLength: 40 }), field('dNot', 'Notas', { rows: 2, maxLength: 300 }, 'Qué sensores lleva, qué rueda se ve, qué ya probó.'), err, h('div', { class: 'acts' }, go)));
  $('#dMar').setAttribute('list', 'dMarL');
}
export async function cargaAportes() {
  await ready; const box = $('#lista'); let l = []; nota('');
  if (!Srv.on) { box.replaceChildren(); return nota('La lista aparece cuando el servidor está conectado.'); }
  try { l = await api('aportes'); } catch (e) { box.replaceChildren(); return nota(e.message); }
  if (!l.length) { box.replaceChildren(); return nota('Todavía no hay aportes con nombre. El primero de la lista puede ser usted.'); }
  box.replaceChildren(h('p', { class: 'note', style: 'padding:0 0 10px' }, 'Primero, los que tienen más triggers probados en una ECU real.'), h('ol', { class: 'gente' }, l.map((p, i) => h('li', {}, h('span', { class: 'pos' }, String(i + 1)), h('button', { class: 'lk', onclick: () => verMiembro(p.num, p.nombre) }, p.nombre),
    h('span', {}, `Miembro ${p.num}`), h('span', {}, cuantos(p.n, '1 trigger', 'triggers')), h('span', { class: p.ok ? 'ok' : '' }, cuantos(p.ok, '1 probado', 'probados')), h('span', {}, p.usos === 1 ? 'Lo usó 1 persona' : `Usados ${p.usos} veces`)))));
}
