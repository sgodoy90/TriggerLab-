// SPDX-License-Identifier: GPL-3.0-or-later
// Registro gratis: correo, código y nombre. Sin contraseña.
import { $, h, api, ready, Srv, toast, human, dialog, field } from './common.js';
const cambio = () => { pinta(); document.dispatchEvent(new CustomEvent('cuenta')); };
export function pinta() {
  const b = $('#yo'); b.hidden = !Srv.registro; b.textContent = Srv.yo ? Srv.yo.nombre : 'Entrar'; b.title = Srv.yo ? 'Su cuenta' : 'Entrar o registrarse gratis';
}
// true si ya entró (o si el servidor no pide registro). Si no, pide el correo y espera a que termine
export async function asegura(porque) { await ready; return !Srv.registro || !!Srv.yo || entrar(porque); }
export function entrar(porque) {
  return new Promise(fin => {
    let correo = '', listo = false; const d = $('#dlg'), err = h('p', { class: 'err', role: 'alert' });
    const cerrar = () => { d.removeEventListener('close', cerrar); if (!listo) fin(false); };
    const forma = (kids, texto, enviar, ...mas) => {
      const go = h('button', { class: 'btn big ink', type: 'submit' }, texto); err.textContent = '';
      dialog(h('form', { class: 'dform', onsubmit: async e => { e.preventDefault(); err.textContent = ''; go.disabled = true; try { await enviar(); } catch (x) { err.textContent = x.message; } go.disabled = false; } }, ...kids, err, h('div', { class: 'acts' }, go, ...mas)));
      d.querySelector('input')?.focus();
    };
    const pedir = async () => { await api('cuenta/codigo', { method: 'POST', body: JSON.stringify({ correo, humano: await human() }) }); };
    const probar = async (codigo, nombre) => {
      const r = await api('cuenta/entrar', { method: 'POST', body: JSON.stringify({ correo, codigo, nombre }) });
      if (r.nueva) return pasoNombre(codigo);
      Srv.yo = r.yo; listo = true; d.close(); cambio(); toast(r.estrena ? `Listo, ${r.yo.nombre}: usted es el miembro ${r.yo.num}` : `Hola de nuevo, ${r.yo.nombre}`); fin(true);
    };
    const pasoCorreo = () => forma([h('h2', {}, 'Entrar o registrarse'), h('p', {}, porque || 'Es gratis. Sirve para usar el Studio, publicar triggers, anotar pruebas y actualizar el YC600.'), h('p', { class: 'small' }, 'Le mandamos un código por correo. No hay contraseña.'),
      field('aCor', 'Su correo', { value: correo, type: 'email', required: true, maxLength: 120, autocomplete: 'email' }, 'No se publica ni se usa para publicidad.')], 'Mandar el código', async () => { correo = $('#aCor').value.trim(); await pedir(); pasoCodigo(); });
    const pasoCodigo = () => forma([h('h2', {}, 'Escriba el código'), h('p', {}, `Lo mandamos a ${correo}. Vence en 10 minutos. Si no llega, mire en el correo no deseado.`),
      field('aCod', 'Código de 6 números', { required: true, inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, pattern: '[0-9 ]{6,7}' })], 'Entrar', () => probar($('#aCod').value.trim()), h('button', { class: 'lk', type: 'button', onclick: pasoCorreo }, 'Cambiar el correo o pedir otro'));
    const pasoNombre = codigo => forma([h('h2', {}, '¿Cómo quiere aparecer?'), h('p', {}, 'Este nombre sale en los triggers que publique y en las pruebas que anote. Puede ser el suyo, el del taller o un apodo.'), field('aNom', 'Nombre', { required: true, minLength: 3, maxLength: 30 }),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', required: true }), h('span', {}, 'Leí la ', h('a', { href: '#privacidad', target: '_blank' }, 'privacidad y las condiciones'), '.'))], 'Crear mi cuenta', () => probar(codigo, $('#aNom').value.trim()));
    pasoCorreo(); d.addEventListener('close', cerrar);
  });
}
export function cuenta() {
  const y = Srv.yo, err = h('p', { class: 'err', role: 'alert' }), d = $('#dlg');
  const hace = f => async () => { err.textContent = ''; try { await f(); } catch (e) { err.textContent = e.message; } };
  const borrar = h('button', { class: 'lk', type: 'button', onclick: hace(async () => {
    if (!borrar.dataset.si) { borrar.dataset.si = 1; borrar.textContent = 'Sí, borrar mi cuenta para siempre'; err.textContent = 'Se borran su correo y su nombre. Lo que publicó queda como «Anónimo»: si no lo quiere ahí, bórrelo antes desde «Los míos».'; return; }
    await api('cuenta', { method: 'DELETE' }); Srv.yo = null; d.close(); cambio(); toast('Su cuenta se borró');
  }) }, 'Borrar mi cuenta');
  dialog(h('form', { class: 'dform', onsubmit: e => { e.preventDefault(); hace(async () => { Srv.yo = (await api('cuenta', { method: 'PUT', body: JSON.stringify({ nombre: $('#aNom').value.trim() }) })).yo; d.close(); cambio(); toast('Nombre cambiado'); })(); } },
    h('h2', {}, y.nombre), h('p', {}, `Miembro número ${y.num}. Entra con ${y.correo}.`), y.jefe ? h('p', {}, h('a', { href: '#panel', onclick: () => d.close() }, 'Ver el panel de visitas y miembros')) : null, field('aNom', 'Nombre que ven los demás', { value: y.nombre, required: true, minLength: 3, maxLength: 30 }), err,
    h('div', { class: 'acts' }, h('button', { class: 'btn big ink', type: 'submit' }, 'Guardar'), h('button', { class: 'btn big line', type: 'button', onclick: hace(async () => { await api('cuenta/salir', { method: 'POST', body: '{}' }); Srv.yo = null; d.close(); cambio(); toast('Sesión cerrada'); }) }, 'Salir')), borrar));
}
// al terminar de entrar desde el menú: qué sigue. Si venía a publicar o al Studio, sigue solo con lo que estaba haciendo
function bienvenida() {
  const d = $('#dlg'), ir = h('a', { class: 'btn big ink', href: 'studio/index.html' }, 'Entrar al Studio');
  dialog(h('div', { class: 'dform' }, h('h2', {}, `Listo, ${Srv.yo.nombre}`), h('p', {}, `Su cuenta ya está activa. Usted es el miembro número ${Srv.yo.num}.`), h('p', { class: 'small' }, 'Este navegador lo recuerda durante 180 días. Solo hace falta otro código si sale de la cuenta o entra desde otro aparato.'),
    h('div', { class: 'acts' }, ir, h('button', { class: 'btn big line', type: 'button', onclick: () => d.close() }, 'Seguir en la web'))));
  ir.focus();
}
export const abre = () => (Srv.yo ? cuenta() : entrar().then(ok => ok && bienvenida()));
