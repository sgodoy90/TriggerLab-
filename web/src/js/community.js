// SPDX-License-Identifier: GPL-3.0-or-later
import { $, $$, h, api, ready, Srv, store, toast, human, dialog, field, BASE, wheelSVG, stripSVG, wheelName, studioURL, downloadYC, parecido, guardado, busca } from './common.js';
import { MARCAS, marca, motorClave, ficha, anios, GEN, VARIOS } from './catalogo.js';
import { asegura } from './cuenta.js';
import { EN, es } from './idioma.js';
export const mine = { all: () => store.get('tl.mios', []), save(l) { return store.set('tl.mios', l); }, add(p) { return this.save([p, ...this.all().filter(x => x.id !== p.id)]); }, del(id) { this.save(this.all().filter(x => x.id !== id)); } };
const TIPOS = [['', 'Todos'], ['Cigüeñal', 'Cigüeñal'], ['Cigüeñal + leva', 'Con leva'], ['Distribuidor', 'Distribuidor'], [es('probados'), 'Probados'], ['genericas', 'Genéricas'], ['mios', 'Los míos']];
export const veh = t => [t.marca, t.modelo, t.anio, t.motor].filter(Boolean).join(' ');
const S = { tipo: '', q: '', miembro: 0, quien: '', marca: '', ficha: '', anio: '', list: [], next: 0, seq: 0, indice: [] };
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
  return h('button', { class: 'card', onclick: () => detail(t) }, wheelSVG(t, 150), t.motor && !S.marca ? h('i', {}, t.motor) : null, h('b', {}, t.nombre),
    h('span', {}, [t.modelo, t.anio].filter(Boolean).join(' ') || t.titulo || wheelName(t)), t.marca && (t.modelo || t.anio || t.titulo) ? h('span', {}, wheelName(t)) : null, t.ecu ? h('span', {}, 'ECU ' + t.ecu) : null,
    h('span', { class: clase }, estado), stripSVG(t, 18));
}
/* ---- orden: marca → motor → el más probado primero ---- */
const puntos = t => (t.pruebas || 0) - (t.fallas || 0), clave = t => t.ficha || ficha({ ...t, generica: !t.marca, rueda: wheelName(t) });
const orden = (a, b) => { const x = clave(a), y = clave(b); return x < y ? -1 : x > y ? 1 : puntos(b) - puntos(a) || (b.creado || 0) - (a.creado || 0); };
const pasaAnio = t => { const y = +S.anio, r = anios(t.anio); return !y || !r || r[0] == null || (r[0] <= y && r[1] >= y); };
const pasaTipo = t => !S.tipo || S.tipo === 'mios' || (S.tipo === es('probados') ? puntos(t) > 0 : S.tipo === 'genericas' ? clave(t).startsWith(GEN) : t.tipo === S.tipo);
const pasaFicha = t => S.ficha ? clave(t) === S.ficha : !S.marca || clave(t).startsWith(motorClave(S.marca) + '|');
const tituloMotor = t => clave(t).startsWith(GEN) ? 'Rueda ' + wheelName(t) : t.motor;
const cabeza = t => clave(t).startsWith(GEN) ? 'Ruedas genéricas' : t.marca;
function pintaLista() {
  const g = []; let m = null, f = null, cards;
  for (const t of S.list) {
    const c = cabeza(t), k = clave(t);
    if (c !== m) { m = c; f = null; g.push(h('h2', { class: 'marca' }, c)); }
    // con una marca elegida, cada motor tiene su título; si no, la marca va en un solo bloque y el motor lo dice la tarjeta
    const porMotor = S.marca && !k.startsWith(GEN);
    if (porMotor ? k !== f : !f) { f = k; cards = h('div', { class: 'grid' }); if (porMotor) g.push(h('h3', { class: 'motor' }, tituloMotor(t))); g.push(cards); }
    cards.append(card(t));
  }
  $('#grid').replaceChildren(...g);
}
// los menús de marca y motor salen de lo que hay: nunca llevan a una lista vacía
function menus() {
  const marcas = new Map(), motores = new Map();
  for (const i of S.indice) { if (i.ficha.startsWith(GEN)) continue; marcas.set(i.marca, (marcas.get(i.marca) || 0) + i.n); if (i.marca === S.marca) { const x = motores.get(i.ficha) || { motor: i.motor, n: 0 }; x.n += i.n; motores.set(i.ficha, x); } }
  const llena = (id, todo, l, v) => { const e = $(id); e.replaceChildren(h('option', { value: '' }, todo), ...l.map(([k, n]) => h('option', { value: k }, n))); e.value = v; };
  llena('#fMar', 'Todas las marcas', [...marcas].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([k, n]) => [k, `${k} (${n})`]), S.marca);
  llena('#fMot', 'Todos los motores', [...motores].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, x]) => [k, `${x.motor} (${x.n})`]), S.ficha); $('#fMot').disabled = !S.marca;
}
async function refrescaIndice() {
  const b = new Map(); for (const t of BASE) { const x = b.get(t.ficha) || { ficha: t.ficha, marca: t.marca, motor: t.motor, n: 0 }; x.n++; b.set(t.ficha, x); }
  let srv = []; if (Srv.on) try { srv = await api('indice'); } catch {}
  S.indice = [...b.values(), ...srv]; menus();
}
// abrir la lista ya filtrada, desde un pedido o desde la lista de aportes
const limpia = () => { Object.assign(S, { tipo: '', q: '', marca: '', ficha: '', anio: '', miembro: 0, quien: '' }); $('#q').value = $('#fAni').value = ''; $$('#tipos button').forEach((b, i) => b.setAttribute('aria-pressed', String(!i))); menus(); };
const ir = () => (location.hash === '#comunidad' ? load() : (location.hash = '#comunidad'));
export function verFicha(m, f) { limpia(); S.marca = marca(m); S.ficha = f; menus(); ir(); }
export function verMiembro(num, nombre) { $('#dlg').close(); limpia(); S.miembro = num; S.quien = nombre; ir(); }
// abrirlo o bajarlo cuenta como uso; es un aviso suelto: si falla no pasa nada
const usado = t => { if (t.slug && !t.base && Srv.on && !(Srv.yo && t.miembro === Srv.yo.num)) fetch('/api/triggers/' + t.slug + '/uso', { method: 'POST', body: '{}', keepalive: true }).catch(() => {}); };
export async function load(more = false) {
  const me = ++S.seq; await ready; if (me !== S.seq) return;
  const words = norm(S.q).split(/\s+/).filter(Boolean), pass = t => words.every(w => hay(t).includes(w) || (motorClave(w).length > 2 && !/^\d+-\d/.test(w) && clave(t).includes(motorClave(w)))) && pasaTipo(t) && pasaFicha(t) && pasaAnio(t);
  const base = S.miembro ? [] : BASE.filter(pass); let note = '', srv = [];
  if (S.tipo === 'mios') {
    let suyos = []; if (Srv.yo) try { suyos = (await api('cuenta')).triggers; } catch {} if (me !== S.seq) return;
    S.list = [...suyos, ...mine.all().filter(m => !suyos.some(s => s.slug === m.slug))].filter(pass).sort(orden); S.next = 0;
    if (!S.list.length) note = 'Aquí quedan los triggers que publique. Convierta una captura para empezar.';
  } else if (Srv.on) {
    try {
      const r = await api('triggers?' + new URLSearchParams({ q: busca(S.q), tipo: guardado(S.tipo), marca: S.marca, ficha: S.ficha, anio: S.anio, miembro: S.miembro || '', desde: more ? S.next : 0 })); if (me !== S.seq) return;
      srv = more ? [...S.list.filter(t => !t.base), ...r.triggers] : r.triggers; S.next = r.sigue || 0;
      // si faltan páginas, los de Trigger Lab que van después esperan su turno para no romper el orden
      const tope = S.next ? clave(srv.at(-1)) : null; S.list = [...srv, ...base.filter(t => tope == null || clave(t) <= tope)].sort(orden);
    } catch (e) { S.list = base.sort(orden); S.next = 0; note = 'No se pudieron cargar los triggers de la comunidad. Se muestra la biblioteca de Trigger Lab.'; }
  } else { S.list = base.sort(orden); S.next = 0; note = 'Se muestra la biblioteca de Trigger Lab. Los triggers de la comunidad aparecen cuando el servidor está conectado.'; }
  if (!S.list.length && !note) note = S.q ? `Nada para «${S.q}». Pruebe con el número de la ECU o la rueda (36-2), o suba el suyo.` : 'Nada con esos filtros. Quite el año o el tipo.';
  const nada = !S.list.length && S.q; $('#comNote').replaceChildren(...(S.miembro ? [`Triggers de ${S.quien}. `, h('button', { class: 'lk', onclick: () => { limpia(); load(); } }, 'Ver todos')] : [note, ...(nada ? [' ', h('button', { class: 'lk', onclick: () => import('./gente.js').then(g => g.pide()) }, 'Pedirlo a la comunidad')] : [])])); pintaLista(); $('#more').hidden = !S.next;
}
export function detail(t) {
  const rows = [['Vehículo', veh(t)], ['ECU', t.ecu], ['Rueda', wheelName(t)], ['Sensores', t.sensores], ['Ciclo', `${t.cycle}° en ${t.n} pasos`], ['Subido por', t.miembro ? h('button', { class: 'lk', onclick: () => verMiembro(t.miembro, t.autor) }, t.autor) : t.autor], ['Uso', t.usos ? (t.usos === 1 ? 'Lo usó 1 persona' : `Lo usaron ${t.usos} personas`) : ''], ['Estado', nivel(t)[1] + (t.probado ? '. ' + t.probado : nivel(t)[0] === 'no' ? '. Pruébelo en banco antes de confiar en él.' : '')]].filter(r => r[1]);
  const acts = h('div', { class: 'acts' }, h('a', { class: 'btn big ink', href: studioURL(t), onclick: () => usado(t) }, 'Abrir en el Studio'), h('button', { class: 'btn big', onclick: () => { usado(t); downloadYC(t); } }, 'Descargar .yc'));
  const more = h('div', { class: 'acts' });
  if (t.slug && !t.base) {
    const url = location.origin + '/t/' + t.slug + (EN ? '?en' : '');
    more.append(h('button', { class: 'lk', onclick: async () => { try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { toast(url); } } }, 'Copiar enlace'), h('span', {}, ' '),
      h('button', { class: 'lk', onclick: () => ensayo(t) }, 'Lo probé en una ECU'), h('span', {}, ' '),
      h('button', { class: 'lk', onclick: e => act(e.target, `triggers/${t.slug}/reporte`, 'Reportado. Lo vamos a revisar.') }, 'Reportar un problema'));
  }
  const mio = Srv.yo && t.miembro === Srv.yo.num;
  if (t.id || mio) more.append(h('button', { class: 'lk', onclick: () => remove(t) }, t.clave || mio ? 'Borrar de la comunidad' : 'Borrar'), h('span', {}, ' '), t.slug ? '' : h('button', { class: 'lk', onclick: () => publish(t) }, 'Publicarlo'));
  dialog(h('div', { class: 'dd' }, h('div', { class: 'l' }, wheelSVG(t, 270)), h('div', { class: 'r' }, h('h2', {}, t.nombre), t.titulo ? h('p', {}, t.titulo) : null, stripSVG(t, 30),
    h('table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, b instanceof Node ? b : String(b)))))), t.nota ? h('p', { class: 'small' }, t.nota) : null,
    t.ensayos?.length ? h('div', { class: 'ens' }, h('h3', {}, 'Pruebas en ECU'), t.ensayos.map(e => h('p', { class: e.ok ? 'ok' : 'mal' }, h('b', {}, (e.ok ? 'Funcionó en ' : 'No funcionó en ') + e.ecu), h('span', {}, [e.vehiculo, e.nota, `${e.autor}, ${new Date(e.creado).toLocaleDateString('es')}`].filter(Boolean).join('. '))))) : null,
    t.foto ? h('img', { class: 'evid', src: '/api/triggers/' + t.slug + '/foto', alt: 'Captura de donde salió el trigger', loading: 'lazy' }) : null, acts, more)));
}
// «Lo probé»: pide en qué ECU y qué pasó, que es lo que le sirve al siguiente
async function ensayo(t) {
  if (!await asegura('Para que se sepa quién lo probó. Es gratis.')) return detail(t);
  const v = id => $('#' + id).value.trim(), err = h('p', { class: 'err', role: 'alert' }), go = h('button', { class: 'btn big ink', type: 'submit' }, 'Anotar mi prueba');
  const res = h('select', { id: 'eOk' }, h('option', { value: '1' }, 'Funcionó: la ECU leyó RPM y sincronizó'), h('option', { value: '0' }, 'No funcionó'));
  dialog(h('form', { class: 'dform', onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true;
    try { const r = await api(`triggers/${t.slug}/probado`, { method: 'POST', body: JSON.stringify({ ok: res.value === '1', ecu: v('eEcu'), vehiculo: v('eVeh'), nota: v('eNot'), autor: alias('eAut'), humano: await human() }) });  toast('Gracias. Su prueba ya se ve en el trigger.'); detail({ ...t, ...r }); load(); }
    catch (x) { err.textContent = x.message; go.disabled = false; }
  } }, h('h2', {}, 'Lo probé en una ECU'), h('p', {}, t.nombre), h('label', { class: 'fld' }, 'Resultado', res),
    field('eEcu', 'Número de la ECU', { value: t.ecu || '', required: true, minLength: 3, maxLength: 40, placeholder: '89661-02170' }), field('eVeh', 'Vehículo y motor', { value: veh(t), maxLength: 80, placeholder: 'Toyota Corolla 1995 4A-FE' }),
    field('eNot', 'Qué conviene saber', { rows: 2, maxLength: 300 }, 'Polaridad, desfase, canales, códigos que quedaron.'), Srv.yo ? null : field('eAut', 'Su nombre o apodo', { value: store.get('tl.alias', ''), maxLength: 30 }), err, h('div', { class: 'acts' }, go)));
}
async function act(btn, path, ok) { btn.disabled = true; try { const r = await api(path, { method: 'POST', body: JSON.stringify({ humano: await human() }) }); toast(r.ya ? 'Ya lo había anotado desde aquí.' : ok); } catch (e) { toast(e.message); btn.disabled = false; } }
async function remove(t) {
  if (t.slug) try { await api('triggers/' + t.slug, { method: 'DELETE', headers: { 'x-clave': t.clave || '' } }); } catch (e) { return toast(e.message); }
  mine.save(mine.all().filter(x => x.id !== t.id && (!t.slug || x.slug !== t.slug))); $('#dlg').close(); toast('Borrado'); refrescaIndice(); load();
}
// el nombre con que firma quien no tiene cuenta (solo si el servidor no pide registro); se recuerda para la próxima
const alias = id => { const v = $('#' + id)?.value.trim() || ''; if (v) store.set('tl.alias', v); return v; };
export async function publish(t, foto) {
  if (!await asegura('Para publicar hace falta una cuenta, así el trigger sale con su nombre. Es gratis.')) return;
  const v = id => $('#' + id).value.trim(), err = h('p', { class: 'err', role: 'alert' }), ya = h('div', { class: 'ya', role: 'status' }), esGen = () => $('#pGen').checked; let otros = [], igual = null, seq = 0, ultima = '';
  const go = h('button', { class: 'btn big ink', type: 'submit' }, 'Publicar para todos'), caja = h('div', { class: 'two' });
  // antes de subir se mira qué hay de ese motor: si es el mismo, lo útil es la prueba, no otra copia
  const mira = async () => {
    if (!f.isConnected) return;   // cerró la ventana mientras se consultaba
    const gen = esGen(); caja.hidden = gen; for (const i of ['pMar', 'pMot']) $('#' + i).required = !gen;
    $('#lMot').replaceChildren(...[...new Set(S.indice.filter(i => i.marca === marca(v('pMar')) && i.motor !== VARIOS).map(i => i.motor))].map(m => h('option', { value: m })));
    const cual = ficha({ generica: gen, marca: v('pMar'), motor: v('pMot'), rueda: wheelName(t) }); if (cual === ultima) return; ultima = cual; igual = null; ya.replaceChildren(); go.disabled = !Srv.on; const me = ++seq;
    if (!gen && (!v('pMar') || !v('pMot'))) return;
    otros = BASE.filter(b => b.ficha === cual); if (Srv.on) try { otros = [...(await api('triggers?' + new URLSearchParams({ ficha: cual }))).triggers, ...otros]; } catch {} if (me !== seq || !otros.length) return;
    igual = otros.find(o => parecido(o, t)); const que = gen ? 'esa rueda' : `${otros[0].marca} ${otros[0].motor}`;
    ya.append(igual ? h('p', {}, h('b', {}, `Ya está: «${igual.nombre}» es el mismo trigger.`), igual.base ? ' Viene con Trigger Lab.' : ' Si lo probó en una ECU, anótelo ahí: eso ayuda más que otra copia.') : h('p', {}, `De ${que} ya hay ${otros.length === 1 ? 'uno' : otros.length}. El suyo es distinto y queda en la misma sección. Diga en las notas en qué cambia.`),
      h('p', {}, (igual ? [igual] : otros.slice(0, 4)).map(o => h('a', { class: 'lk', href: '#t-' + o.slug, target: '_blank' }, o.nombre))));
  };
  let tm; const luego = () => { clearTimeout(tm); tm = setTimeout(mira, 350); };
  const f = h('form', { class: 'dform', onsubmit: async e => {
    e.preventDefault(); err.replaceChildren(); go.disabled = true; go.textContent = 'Subiendo…';
    try {
      const gen = esGen(), o = { generica: gen, nombre: v('pNom'), marca: gen ? '' : v('pMar'), modelo: gen ? '' : v('pMod'), anio: gen ? '' : v('pAni'), motor: gen ? '' : v('pMot'), ecu: v('pEcu'), sensores: v('pSen'), nota: v('pNot'), autor: alias('pAut'), probado: $('#pOk').checked, n: t.n, d: t.d, cycle: t.cycle };
      const r = await api('triggers', { method: 'POST', body: JSON.stringify({ ...o, foto: foto && $('#pFoto').checked ? foto : undefined, humano: await human() }) });
      const saved = { ...o, ficha: r.ficha, probado: undefined, id: t.id || r.slug, slug: r.slug, clave: r.clave, foto: r.foto }; mine.add(saved); toast('Listo: ya lo puede ver todo el mundo'); detail({ ...saved, probado: '', pruebas: o.probado ? 1 : 0, ...await api('triggers/' + r.slug).catch(() => ({})) }); refrescaIndice(); load();
    } catch (x) { err.append(x.message, ...(x.ya ? [' ', h('a', { class: 'lk', href: '#t-' + x.ya, target: '_blank' }, 'Ver ese trigger')] : [])); go.disabled = false; go.textContent = 'Publicar para todos'; }
  } }, h('h2', {}, 'Publicar este trigger'), Srv.on ? null : h('p', { class: 'err' }, 'Esta copia de la web no tiene servidor, así que todavía no se puede compartir. Puede guardarlo para usted.'),
    field('pNom', 'Nombre', { value: t.nombre || '', required: true, maxLength: 40 }),
    h('fieldset', { class: 'cual' }, h('legend', {}, '¿De qué es?'), h('label', { class: 'chk' }, h('input', { type: 'radio', name: 'cual', checked: true, onchange: mira }), 'De un vehículo o motor'), h('label', { class: 'chk' }, h('input', { type: 'radio', name: 'cual', id: 'pGen', onchange: mira }), `Rueda genérica (${wheelName(t)}), sirve para varios`)),
    caja, h('datalist', { id: 'lMar' }, MARCAS.map(m => h('option', { value: m }))), h('datalist', { id: 'lMot' }), ya,
    h('div', { class: 'two' }, field('pEcu', 'Número de la ECU', { value: t.ecu || '', maxLength: 40, placeholder: '89661-02170' }), field('pSen', 'Sensores', { value: t.sensores || '', maxLength: 60, placeholder: 'Cigüeñal y leva inductivos' })),
    field('pNot', 'Notas para quien lo use', { value: t.nota || '', rows: 3, maxLength: 600 }, 'De dónde salió la señal, y qué hizo falta para que la ECU arrancara.'),
    Srv.yo ? h('p', { class: 'small' }, `Sale con su nombre: ${Srv.yo.nombre}.`) : field('pAut', 'Su nombre o apodo', { value: store.get('tl.alias', ''), maxLength: 30 }, 'Sale como autor del trigger.'),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pOk' }), 'Ya lo probé en una ECU real y funcionó. Hace falta el número de la ECU.'),
    foto ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pFoto' }), 'Adjuntar la captura original, para que otros puedan comparar. Revise que no muestre datos personales.') : null,
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', required: true }), 'Es mío o puedo compartirlo. Acepto que quede público con la licencia CC BY-SA 4.0: cualquiera puede usarlo y mejorarlo, nombrando al autor y compartiendo igual.'), err, h('div', { class: 'acts' }, go));
  caja.append(field('pMar', 'Marca', { value: t.marca || '', maxLength: 30, placeholder: 'Toyota', required: true, oninput: luego, autocomplete: 'off' }), field('pMot', 'Motor', { value: t.motor || '', maxLength: 30, placeholder: '4A-FE', required: true, oninput: luego, autocomplete: 'off' }),
    field('pMod', 'Modelo', { value: t.modelo || '', maxLength: 40, placeholder: 'Corolla' }), field('pAni', 'Año', { value: t.anio || '', maxLength: 12, placeholder: '1995 o 1993-1997', pattern: '(19|20)[0-9]{2}( ?- ?(19|20)[0-9]{2})?', title: 'Un año, o de cuál a cuál: 1993-1997' }));
  if (!Srv.on) go.disabled = true;
  dialog(f); $('#pMar').setAttribute('list', 'lMar'); $('#pMot').setAttribute('list', 'lMot'); await refrescaIndice(); mira();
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
  $('#fMar').onchange = e => { S.marca = e.target.value; S.ficha = ''; menus(); load(); }; $('#fMot').onchange = e => { S.ficha = e.target.value; load(); };
  let ta; $('#fAni').oninput = e => { const y = e.target.value.trim(); clearTimeout(ta); ta = setTimeout(() => { const n = /^(19|20)\d\d$/.test(y) ? y : ''; if (n !== S.anio) { S.anio = n; load(); } }, 200); };
  ready.then(refrescaIndice); document.addEventListener('cuenta', () => { if (!$('#comunidad').hidden) load(); });
  let t; $('#q').oninput = e => { S.q = e.target.value; clearTimeout(t); t = setTimeout(load, 220); };
  $('#more').onclick = () => load(true);
  const pick = ['4afe', 'gdi16', '60-2c', 'honda24', '36-2c3', '36-1c', 'ne24g2', '24-1c', '12-1c', 'hall4-1', '36-2c'];
  $('#rail').append(...pick.map(id => BASE.find(b => b.slug === 'base-' + id)).filter(Boolean).map(t => h('button', { onclick: () => detail(t) }, wheelSVG(t, 230), h('b', {}, t.nombre), h('span', {}, t.probado ? 'Probado en una ECU' : wheelName(t)))));
}
