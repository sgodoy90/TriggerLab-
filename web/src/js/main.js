// SPDX-License-Identifier: GPL-3.0-or-later
import cfg from '../config.js';
import { $, $$ } from './common.js';
import { initCommunity, load, openShared } from './community.js';
import { initConvert, initCompare } from './convert.js';
import { startHero } from './hero.js';

$$('[data-cfg]').forEach(a => { const u = cfg[a.dataset.cfg]; if (u) a.href = u; else a.remove(); });
initCommunity(); initConvert(); initCompare();
// comparador de color del inicio: solo en la vista previa (VISTA=1 npm run build)
if (VISTA) {
  const set = t => { document.documentElement.dataset.tema = t; $$('#tema button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t)); try { localStorage.setItem('tema', t); } catch {} dispatchEvent(new Event('tema')); };
  let t = 'rojo'; try { t = localStorage.getItem('tema') || t; } catch {}
  $('#tema').hidden = false; $$('#tema button').forEach(b => (b.onclick = () => set(b.dataset.t))); set(t);
} else $('#tema').remove();
let hero = false;
function route() {
  const id = location.hash.slice(1), t = id.match(/^t-([a-z0-9-]+)$/), v = t || id === 'comunidad' ? 'comunidad' : id === 'convertir' ? 'convertir' : 'inicio';
  $$('.view').forEach(e => (e.hidden = e.id !== v)); document.body.classList.toggle('home', v === 'inicio');
  $$('.nav nav a').forEach(a => (a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.title = { inicio: 'Trigger Lab', convertir: 'Convertir una captura | Trigger Lab', comunidad: 'Triggers de la comunidad | Trigger Lab' }[v];
  if ($('#dlg').open && !t) $('#dlg').close();
  if (v === 'inicio' && !hero) { hero = true; startHero(); }
  if (v === 'comunidad') load(); if (t) openShared(t[1]);
  if (id === 'equipo') $('#equipo').scrollIntoView(); else scrollTo(0, 0);
}
addEventListener('hashchange', route); route();
