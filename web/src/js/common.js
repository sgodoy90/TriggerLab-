// SPDX-License-Identifier: GPL-3.0-or-later
import { Core, LIBRARY } from './trace.js';
import { DE, ficha } from './catalogo.js';
import { EN, es } from './idioma.js';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// crea elementos; el texto siempre entra como texto, nunca como HTML
export function h(tag, at = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at)) {
    if (k.startsWith('on')) e[k] = v; else if (k in e && k !== 'list' && k !== 'form') e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
export const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
let toastT;
export function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200); }

/* ---- servidor ---- */
export const Srv = { on: false, ia: false, sitekey: null, registro: false, yo: null };
// lo que el servidor guarda en español, con el texto que se muestra; en la versión en español son iguales
const DATOS = [[es('Anónimo'), 'Anónimo'], [es('Varios motores'), 'Varios motores'], [es('Cigüeñal'), 'Cigüeñal'], [es('Cigüeñal + leva'), 'Cigüeñal + leva'], [es('Distribuidor'), 'Distribuidor']], VER = new Map(DATOS), GUARDADO = new Map(DATOS.map(([a, b]) => [b, a]));
export const guardado = v => GUARDADO.get(v) ?? v, busca = q => EN ? q.replace(/\bcam\b/gi, es('leva')).replace(/\bcrank\b/gi, es('cigüeñal')) : q;
const lee = (k, v) => (k === 'autor' || k === 'motor' || k === 'tipo') && VER.has(v) ? VER.get(v) : v;
export async function api(path, opt = {}) {
  const r = await fetch('/api/' + path, { ...opt, headers: { ...(opt.body ? { 'content-type': 'application/json' } : {}), ...(EN ? { 'x-idioma': 'en' } : {}), ...opt.headers } });
  const j = await r.text().then(t => JSON.parse(t, lee)).catch(() => null);
  if (!r.ok || !j) { if (j?.registro) Srv.yo = null; throw Object.assign(new Error(j?.error || 'El servidor no respondió. Intente de nuevo.'), { ya: j?.ya, ficha: j?.ficha, registro: j?.registro }); }
  return j;
}
export const ready = api('estado').then(e => Object.assign(Srv, e, { on: true })).catch(() => Srv);
let tsLoad, tsQueue = Promise.resolve();
// comprobación anti-robots (Turnstile), solo si el servidor la pide
export function human() {
  if (!Srv.sitekey || Srv.yo) return Promise.resolve('');
  tsLoad ||= new Promise((ok, no) => { const s = h('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', onload: ok, onerror: () => no(new Error('No se pudo cargar la comprobación anti-robots.')) }); document.head.append(s); });
  return (tsQueue = tsQueue.catch(() => {}).then(() => tsLoad).then(() => new Promise((ok, no) => {
    // con una ventana abierta va adentro, sobre los botones: lo que queda detrás no se puede tocar
    const d = $('#dlg'), en = d.open && (d.querySelector('.acts') || d.lastElementChild), el = h('div', { class: 'ts' }); let id;
    const fin = f => v => { d.removeEventListener('close', cerro); f(v); setTimeout(() => { try { window.turnstile.remove(id); } catch {} el.remove(); }, 300); };
    const listo = fin(ok), mal = fin(no), cerro = () => mal(new Error('Se cerró la ventana antes de terminar.'));
    if (en) { en.before(el); d.addEventListener('close', cerro); } else $('#human').replaceChildren(el);
    id = window.turnstile.render(el, { sitekey: Srv.sitekey, size: 'flexible', language: EN ? 'en' : 'es', callback: listo, 'error-callback': () => { mal(new Error('No pasó la comprobación anti-robots. Recargue la página e intente de nuevo.')); return true; } });
    el.scrollIntoView({ block: 'nearest' });
  })));
}

/* ---- ventanas ---- */
export function dialog(...kids) {
  const d = $('#dlg'); d.replaceChildren(h('button', { class: 'x shut', 'aria-label': 'Cerrar', onclick: () => d.close() }, '✕'), ...kids);
  if (!d.open) d.showModal(); d.scrollTop = 0; return d;
}
export const field = (id, label, at = {}, small) => h('label', { class: 'fld' }, label, at.rows ? h('textarea', { id, ...at }) : h('input', { type: 'text', id, ...at }), small ? h('small', {}, small) : null);

/* ---- patrones ---- */
export const wheelName = p => Core.wheelLabel(p).label;
export const studioURL = p => 'studio/index.html#t=' + btoa(JSON.stringify({ n: p.n, d: p.d, cycle: p.cycle, en: Core.toAscii(p.nombre || p.en || '').slice(0, 17) })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function downloadYC(p) {
  const y = { zh: '', en: Core.toAscii(p.nombre || 'TRIGGER').slice(0, 17), n: p.n, d: p.d, freq: 10, volt: 1.25 };
  const a = h('a', { href: URL.createObjectURL(new Blob([Core.serializeYC(y)], { type: 'text/plain' })), download: Core.fileNameYC(y) });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// dónde se probó cada patrón de la biblioteca: solo lo que se comprobó de verdad
const TESTED = { '4afe': 'Probado en banco con la ECU Toyota 89661-02170 (4A-FE).', gdi16: 'Probado en una ECU real: da RPM y no marca códigos de leva.' };
export const BASE = LIBRARY.map(l => {
  const g = Core.generate(l.cfg), v = DE[l.id], rueda = Core.wheelLabel({ n: g.n, d: g.d, cycle: l.cfg.cycle }).label, o = { marca: '', motor: '', modelo: '', anio: '', ...v, rueda, generica: !v };
  return { ...o, ficha: ficha(o), pruebas: TESTED[l.id] ? 1 : 0, slug: 'base-' + l.id.replace('+', '-'), base: true, nombre: l.name, titulo: l.title, nota: l.note, n: g.n, d: g.d, cycle: l.cfg.cycle, tipo: l.cat, probado: TESTED[l.id] || '' };
});

const runs = (p, ch) => { const o = []; let s = -1; for (let i = 0; i <= p.n; i++) { const b = i < p.n && Core.bit(p.d[i], ch); if (b && s < 0) s = i; if (!b && s >= 0) { o.push([s, i]); s = -1; } } return o; };
export const signals = p => Core.senales(p), parecido = (a, b) => Core.parecido(a, b);
const NS = 'http://www.w3.org/2000/svg';
const S = (t, a) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
// La rueda de un patrón: corona = cigüeñal, anillos interiores = levas. Es su «cara» en toda la web.
export function wheelSVG(p, size = 200) {
  const s = S('svg', { viewBox: '-100 -100 200 200', width: size, height: size, class: 'wheel', role: 'img', 'aria-label': 'Rueda ' + wheelName(p) });
  const sg = signals(p), rev = sg.length < 2 && p.cycle === 360 ? 1 : p.cycle / 360, one = Core.wheelLabel(p).label.includes('/720') ? 1 : rev;
  const pt = (r, a) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
  const gear = (list, n, r0, r1) => {
    let d = `M${pt(r0, 0)}`;
    for (const [a, b] of list) { const A = a / n * 2 * Math.PI, B = b / n * 2 * Math.PI, e = (B - A) * 0.12, L = +(B - A > Math.PI); d += `A${r0} ${r0} 0 ${+(A > Math.PI)} 1 ${pt(r0, A)}`; d += `L${pt(r1, A + e)}A${r1} ${r1} 0 ${L} 1 ${pt(r1, B - e)}L${pt(r0, B)}`; }
    return d;
  };
  const arcTo = (r, f) => `A${r} ${r} 0 1 1 ${pt(r, Math.PI)}A${r} ${r} 0 1 1 ${pt(r, 2 * Math.PI)}` + (f || '');
  if (sg[0]) {
    // cigüeñal: se dibuja una sola vuelta si la señal da dos por ciclo
    // En muchas Hall el diente baja la señal: si el tramo más largo está en alto, lo que se dibuja como diente es lo bajo.
    const seg = p.n / one, en = i => Core.bit(p.d[i % p.n], sg[0]) ? 1 : 0, largo = [0, 0]; for (let i = 0, k = 0; i < 2 * seg; i++) { k = i && en(i) === en(i - 1) ? k + 1 : 1; largo[en(i)] = Math.max(largo[en(i)], k); }
    const di = largo[1] > largo[0] * 1.5 ? 0 : 1; let ini = 0; while (ini < seg && !(en(ini) !== di && en(ini + p.n - 1) === di)) ini++;   // se empieza donde termina un diente, para no partirlo
    if (ini >= seg) ini = 0;
    const list = []; for (let i = 0, k = -1; i <= seg; i++) { const v = i < seg && en(i + ini) === di; if (v && k < 0) k = i; if (!v && k >= 0) { list.push([k, i]); k = -1; } }
    let d = '', last = 0; const r0 = 84, r1 = 97; d = `M${pt(r0, 0)}`;
    for (const [a, b] of list) {
      const A = a / seg * 2 * Math.PI, B = Math.min(b / seg * 2 * Math.PI, 2 * Math.PI), e = (B - A) * 0.1;
      d += `A${r0} ${r0} 0 ${+(A - last > Math.PI)} 1 ${pt(r0, A)}L${pt(r1, A + e)}A${r1} ${r1} 0 ${+(B - A > Math.PI)} 1 ${pt(r1, B - e)}L${pt(r0, B)}`; last = B;
    }
    d += `A${r0} ${r0} 0 ${+(2 * Math.PI - last > Math.PI)} 1 ${pt(r0, 2 * Math.PI)}Z` + `M${pt(68, 0)}${arcTo(68)}Z`;
    s.append(S('path', { d, class: 'wk', 'fill-rule': 'evenodd', transform: `rotate(${(ini / seg * 360).toFixed(2)})` }));
  }
  sg.slice(1).forEach((c, i) => {
    const r = 54 - i * 22;
    s.append(S('circle', { r, class: 'wt' }));
    for (const [a, b] of runs(p, c)) { const A = a / p.n * 2 * Math.PI, B = b / p.n * 2 * Math.PI; s.append(S('path', { d: `M${pt(r, A)}A${r} ${r} 0 ${+(B - A > Math.PI)} 1 ${pt(r, B)}`, class: 'wc' + i })); }
  });
  s.append(S('circle', { r: sg.length > 2 ? 10 : 14, class: 'wh' }));
  return s;
}
// la misma señal, estirada
export function stripSVG(p, H = 26) {
  const sg = signals(p), hh = sg.length * H, s = S('svg', { viewBox: `0 0 ${p.n} ${hh}`, preserveAspectRatio: 'none', class: 'strip', 'aria-hidden': 'true' });
  s.style.height = hh + 'px';
  sg.forEach((c, i) => {
    const y1 = i * H + 4, y0 = (i + 1) * H - 4; let d = `M0 ${Core.bit(p.d[0], c) ? y1 : y0}`;
    for (let k = 1; k < p.n; k++) if (Core.bit(p.d[k], c) !== Core.bit(p.d[k - 1], c)) d += `H${k}V${Core.bit(p.d[k], c) ? y1 : y0}`;
    s.append(S('path', { d: d + `H${p.n}`, class: 's' + i }));
  });
  return s;
}
