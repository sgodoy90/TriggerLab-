// SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy
import cfg from '../config.js';
import { $, $$, ready, Srv } from './common.js';
import { initCommunity, load, openShared, fromStudio } from './community.js';
import { abre, pinta, asegura } from './cuenta.js';
import { visita, cargaPanel } from './panel.js';
import { cargaPedidos, cargaAportes, pide } from './gente.js';
import { initConvert, initCompare } from './convert.js';
import { startHero } from './hero.js';

$$('[data-cfg]').forEach(a => { const u = cfg[a.dataset.cfg]; if (u) a.href = u; else a.remove(); });
ready.then(pinta); $('#yo').onclick = abre; $('#pedir').onclick = () => pide();
initCommunity(); initConvert(); initCompare();
// el Studio se usa con la cuenta: si falta entrar, se pide aquí y al terminar se abre, con el trigger que traía
const alStudio = async hash => { await ready; if (Srv.lleno || await asegura('El Studio se usa con su cuenta. Es gratis: su correo, un código y un nombre.')) location.href = 'studio/index.html' + hash; };
document.addEventListener('click', e => { const a = e.target.closest?.('a[href*="studio/index.html"]'); if (!a || !Srv.registro || Srv.yo || Srv.lleno || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); alStudio(new URL(a.href).hash); });
let hero = false;
function route() {
  const id = location.hash.slice(1), t = id.match(/^t-([a-z0-9-]+)$/), sub = id.match(/^subir-([\w-]+)$/), v = t || sub || ['comunidad', 'entrar', 'pedidos', 'aportes'].includes(id) ? 'comunidad' : ['convertir', 'privacidad', 'panel'].includes(id) ? id : 'inicio';
  $$('.view').forEach(e => (e.hidden = e.id !== v)); document.body.classList.toggle('home', v === 'inicio');
  $$('.nav nav a').forEach(a => (a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = { inicio: 'Trigger Lab', convertir: 'Convertir una captura | Trigger Lab', comunidad: 'Triggers de la comunidad | Trigger Lab', privacidad: 'Privacidad y condiciones | Trigger Lab', panel: 'Panel | Trigger Lab' }[v];
  if (v === 'panel') cargaPanel(); else if (v !== 'privacidad') visita(id === 'pedidos' ? id : v);
  if ($('#dlg').open && !t) $('#dlg').close();
  if (v === 'inicio' && !hero) { hero = true; startHero(); }
  if (v === 'comunidad') { const s = id === 'pedidos' || id === 'aportes' ? id : 'comunidad'; $('#buscar').hidden = $('#grid').hidden = s !== 'comunidad'; $('#more').hidden = true; $('#lista').hidden = s === 'comunidad'; $('#pedir').hidden = s !== 'pedidos'; $$('#subnav a').forEach(a => (a.getAttribute('href') === '#' + s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'))); s === 'pedidos' ? cargaPedidos() : s === 'aportes' ? cargaAportes() : load(); } if (id === 'entrar') { history.replaceState(null, '', '#comunidad'); ready.then(abre); } if (t) openShared(t[1]); if (sub) { history.replaceState(null, '', '#comunidad'); fromStudio(sub[1]); }
  if (id === 'entrar-studio') { history.replaceState(null, '', '#inicio'); let h = ''; try { h = sessionStorage.getItem('tl.vuelve') || ''; sessionStorage.removeItem('tl.vuelve'); } catch {} alStudio(/^#(t=[\w-]+|rueda)$/.test(h) ? h : ''); }
  if (id === 'equipo') $('#equipo').scrollIntoView(); else scrollTo(0, 0);
}
document.addEventListener('cuenta', () => { if (location.hash === '#panel') cargaPanel(); });
addEventListener('hashchange', route); route();
