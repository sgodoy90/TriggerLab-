// SPDX-License-Identifier: GPL-3.0-or-later
import cfg from '../config.js';
import { $, $$, ready } from './common.js';
import { initCommunity, load, openShared, fromStudio } from './community.js';
import { abre, pinta } from './cuenta.js';
import { cargaPedidos, cargaAportes, pide } from './gente.js';
import { initConvert, initCompare } from './convert.js';
import { startHero } from './hero.js';

$$('[data-cfg]').forEach(a => { const u = cfg[a.dataset.cfg]; if (u) a.href = u; else a.remove(); });
ready.then(pinta); $('#yo').onclick = abre; $('#pedir').onclick = () => pide();
initCommunity(); initConvert(); initCompare();
let hero = false;
function route() {
  const id = location.hash.slice(1), t = id.match(/^t-([a-z0-9-]+)$/), sub = id.match(/^subir-([\w-]+)$/), v = t || sub || ['comunidad', 'entrar', 'pedidos', 'aportes'].includes(id) ? 'comunidad' : id === 'convertir' || id === 'privacidad' ? id : 'inicio';
  $$('.view').forEach(e => (e.hidden = e.id !== v)); document.body.classList.toggle('home', v === 'inicio');
  $$('.nav nav a').forEach(a => (a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = { inicio: 'Trigger Lab', convertir: 'Convertir una captura | Trigger Lab', comunidad: 'Triggers de la comunidad | Trigger Lab', privacidad: 'Privacidad y condiciones | Trigger Lab' }[v];
  if ($('#dlg').open && !t) $('#dlg').close();
  if (v === 'inicio' && !hero) { hero = true; startHero(); }
  if (v === 'comunidad') { const s = id === 'pedidos' || id === 'aportes' ? id : 'comunidad'; $('#buscar').hidden = $('#grid').hidden = s !== 'comunidad'; $('#more').hidden = true; $('#lista').hidden = s === 'comunidad'; $('#pedir').hidden = s !== 'pedidos'; $$('#subnav a').forEach(a => (a.getAttribute('href') === '#' + s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'))); s === 'pedidos' ? cargaPedidos() : s === 'aportes' ? cargaAportes() : load(); } if (id === 'entrar') { history.replaceState(null, '', '#comunidad'); ready.then(abre); } if (t) openShared(t[1]); if (sub) { history.replaceState(null, '', '#comunidad'); fromStudio(sub[1]); }
  if (id === 'equipo') $('#equipo').scrollIntoView(); else scrollTo(0, 0);
}
addEventListener('hashchange', route); route();
