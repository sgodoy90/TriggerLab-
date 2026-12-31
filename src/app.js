/* SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy */
'use strict';
/* ===================== utilidades ===================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const EN = false, es = s => s;   /* la versión en inglés la arma web/build.mjs; es() marca un dato que queda igual en los dos idiomas */
const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('es-CR');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CH_COL = ['#ffb020', '#38d4e8', '#9be15d', '#ff7a3d', '#e86cf0', '#6aa8ff'];
const CH_KIND = ch => Core.CHANNELS[ch - 1].kind;
const CH_NAME = ch => `CH${ch}`;
const CH_DESC = ch => (CH_KIND(ch) === 'hall' ? 'Hall' : 'Magnético') + ' · ' + Core.CHANNELS[ch - 1].role;
const LS = { user: 'yc600s.user', sent: 'yc600s.sent', queue: 'yc600s.queue' };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('No se pudo guardar en el navegador: ' + e.message, 'bad'); } },
};
const glyphsFor = () => ({});
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clonePat = p => ({ zh: '', en: p.en || '', n: p.n, d: p.d.slice(0, p.n), freq: p.freq || 10, volt: p.volt ?? 1.25,
  flags: (p.flags || [true, true, true, true, true, true]).slice(), cycle: p.cycle || Core.guessCycle(p) });
const patName = p => p.en || '(sin nombre)';
const _wl = new Map();
function wheelOf(p) { // descripción de rueda (misma lógica que la pantalla del equipo), con caché
  const k = p.cycle + ':' + p.n + ':' + p.d.slice(0, p.n).join(',');
  if (!_wl.has(k)) { if (_wl.size > 400) _wl.clear(); _wl.set(k, Core.wheelLabel({ n: p.n, d: p.d, cycle: p.cycle }).label); }
  return _wl.get(k);
}

function toast(msg, kind = 'ok', ms = 3400) {
  const t = h('div', { class: 'toast ' + kind }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), ms);
}

function dialog(title, body, buttons = [{ label: 'Aceptar', value: true, pri: true }]) {
  const d = $('#dlg');
  $('#dlgT').textContent = title;
  const b = $('#dlgB'); b.innerHTML = '';
  if (typeof body === 'string') b.innerHTML = body; else b.append(body);
  const a = $('#dlgA'); a.innerHTML = '';
  return new Promise(res => {
    for (const bt of buttons) a.append(h('button', { class: 'btn' + (bt.pri ? ' pri' : ''), onclick: () => { d.close(); res(bt.value); } }, bt.label));
    d.onclose = () => { if (!d.open) res(null); };   /* el «close» de un diálogo anterior llega tarde: no es de este */
    d.showModal();
    const inp = b.querySelector('input'); if (inp) { inp.focus(); inp.select?.(); }
  });
}

function download(name, text) {
  const blob = new Blob([text], { type: 'application/octet-stream' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ===================== dibujo de formas de onda ===================== */
function runsOf(d, n, ch) {
  const runs = [];
  for (let i = 0; i < n; i++) {
    const v = Core.bit(d[i], ch);
    if (runs.length && runs[runs.length - 1].v === v) runs[runs.length - 1].len++;
    else runs.push({ v, start: i, len: 1 });
  }
  return runs;
}

function drawWave(ctx, d, n, ch, x0, y0, w, hgt, color, opt = {}) {
  const sw = w / n, hi = y0 + hgt * 0.2, lo = y0 + hgt * 0.8, mid = (hi + lo) / 2, amp = (lo - hi) / 2;
  ctx.fillStyle = color + '1f';
  for (let i = 0; i < n; i++) if (Core.bit(d[i], ch)) ctx.fillRect(x0 + i * sw, hi, sw, lo - hi);
  ctx.strokeStyle = color; ctx.lineWidth = opt.lw || 1.6; ctx.lineJoin = 'round';
  ctx.beginPath();
  if (CH_KIND(ch) === 'hall' || opt.square) {
    let prev = null;
    for (let i = 0; i < n; i++) {
      const y = Core.bit(d[i], ch) ? hi : lo, x = x0 + i * sw;
      if (prev === null) ctx.moveTo(x, y); else if (y !== prev) { ctx.lineTo(x, prev); ctx.lineTo(x, y); }
      prev = y;
    }
    ctx.lineTo(x0 + n * sw, prev);
  } else {
    const runs = runsOf(d, n, ch);
    let prevHigh = runs.length > 1 && runs[runs.length - 1].v ? runs[runs.length - 1].len : 0;
    ctx.moveTo(x0, mid);
    for (const r of runs) {
      const xs = x0 + r.start * sw;
      if (r.v) {
        const seg = Math.max(6, Math.round(r.len * sw / 2));
        for (let k = 0; k <= seg; k++) { const t = k / seg; ctx.lineTo(xs + t * r.len * sw, mid - amp * Math.sin(Math.PI * t)); }
        prevHigh = r.len;
      } else {
        const L = Math.min(r.len, prevHigh || 0);
        if (L > 0) {
          const seg = Math.max(6, Math.round(L * sw / 2));
          for (let k = 0; k <= seg; k++) { const t = k / seg; ctx.lineTo(xs + t * L * sw, mid + amp * Math.sin(Math.PI * t)); }
        }
        ctx.lineTo(xs + r.len * sw, mid);
        prevHigh = 0;
      }
    }
  }
  ctx.stroke();
}

function usedChannels(p) {
  const out = [];
  for (let ch = 1; ch <= 6; ch++) if (p.d.slice(0, p.n).some(v => Core.bit(v, ch))) out.push(ch);
  return out;
}

// Solo cambia el tamaño del canvas si de verdad cambió: reasignarlo en cada cuadro obliga a Chrome a recalcular
// la página 60 veces por segundo (en Windows eso cierra los desplegables y devuelve el scroll).
function sizeCanvas(cv, w, hgt) {
  const dpr = window.devicePixelRatio || 1, W = Math.round(w * dpr), H = Math.round(hgt * dpr), sw = w + 'px', sh = hgt + 'px';
  const ctx = cv.getContext('2d');
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  else if (ctx.reset) ctx.reset(); else { cv.width = W; }
  if (cv.style.width !== sw) cv.style.width = sw;
  if (cv.style.height !== sh) cv.style.height = sh;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}
// escribir en la página solo si el valor cambió (las actualizaciones periódicas no deben tocar el DOM por nada)
function setT(el, v) { if (el && el.textContent !== v) el.textContent = v; }
function setH(el, v) { if (el && el._h !== v) { el._h = v; el.innerHTML = v; } }
function setC(el, v) { if (el && el.className !== v) el.className = v; }

// Vista previa compacta con los canales usados
function drawPreview(cv, p, opt = {}) {
  cv.style.width = '100%';                       /* medir el lugar disponible, no el ancho del dibujo anterior */
  const w = cv.clientWidth || cv.parentElement.clientWidth || 400;
  const chs = opt.channels || usedChannels(p);
  const laneH = opt.laneH || 40, top = 18;
  const hgt = Math.max(60, top + chs.length * laneH + 4);
  const ctx = sizeCanvas(cv, w, hgt);
  ctx.fillStyle = '#0a0d11'; ctx.fillRect(0, 0, w, hgt);
  const x0 = 54, ww = w - x0 - 8;
  ctx.font = '11px Segoe UI, sans-serif'; ctx.fillStyle = '#6b7788';
  const C = p.cycle || 720;
  for (let k = 0; k <= 8; k++) {
    const x = x0 + ww * k / 8;
    ctx.fillStyle = '#1c232d'; ctx.fillRect(Math.round(x), top, 1, hgt - top);
    ctx.fillStyle = '#6b7788'; ctx.textAlign = k === 8 ? 'right' : k ? 'center' : 'left';
    ctx.fillText(Math.round(C * k / 8) + '°', x, 12);
  }
  if (!chs.length) { ctx.fillStyle = '#6b7788'; ctx.textAlign = 'center'; ctx.fillText('Sin señales', w / 2, hgt / 2 + 8); return; }
  chs.forEach((ch, i) => {
    const y = top + i * laneH;
    ctx.fillStyle = CH_COL[ch - 1]; ctx.textAlign = 'left'; ctx.font = '600 12px Segoe UI, sans-serif';
    ctx.fillText(CH_NAME(ch), 6, y + laneH / 2 + 4);
    drawWave(ctx, p.d, p.n, ch, x0, y, ww, laneH, CH_COL[ch - 1], { lw: 1.3 });
  });
}

function drawThumb(cv, p) {
  const w = 260, hgt = 18;
  const ctx = sizeCanvas(cv, cv.clientWidth || w, hgt);
  const W = cv.clientWidth || w;
  const chs = usedChannels(p);
  if (!chs.length) return;
  const lh = hgt / chs.length, sw = W / p.n;
  chs.forEach((ch, i) => {
    ctx.fillStyle = CH_COL[ch - 1];
    for (let s = 0; s < p.n; s++) if (Core.bit(p.d[s], ch)) ctx.fillRect(s * sw, i * lh + 0.5, Math.max(sw - (sw > 3 ? 0.6 : 0), 0.7), lh - 1);
  });
}

function drawLCD(cv, p) {
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#bfe3f2'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#10233a';
  ctx.font = 'bold 14px Consolas, monospace'; ctx.textBaseline = 'top';
  let x = 4;
  for (const c of p.en || '') { ctx.fillText(c, x, 5); x += 8; }
}

/* ===================== biblioteca ===================== */
function inferCycle(p) {
  if ([2, 3, 5, 6].some(ch => p.d.some(v => Core.bit(v, ch)))) return 720;
  const ch = p.d.some(v => Core.bit(v, 1)) ? 1 : 4;
  const rises = [];
  for (let i = 0; i < p.n; i++) if (Core.bit(p.d[i], ch) && !Core.bit(p.d[(i - 1 + p.n) % p.n], ch)) rises.push(i);
  if (rises.length < 4) return 720;
  const iv = rises.map((r, i) => (i + 1 < rises.length ? rises[i + 1] : rises[0] + p.n) - r);
  const m = [...iv].sort((a, b) => a - b)[Math.floor(iv.length * 0.35)];
  const gaps = iv.filter(v => v > 1.5 * m).length;
  return gaps === 1 ? 360 : 720;
}

const Lib = {
  items: [], cat: 'Todos', q: '', selId: null,
  CATS: ['Todos', 'Comunidad', 'Mis patrones', 'Cigüeñal', 'Cigüeñal + leva', 'Distribuidor', 'Carpeta'],
  init() {
    const std = LIBRARY.map(pr => {
      const r = Core.generate(pr.cfg);
      return { id: 'p_' + pr.id, src: 'std', cat: pr.cat, zh: '', en: pr.name, n: r.n, d: r.d, freq: 10, volt: 1.25,
        flags: [true, true, true, true, true, true], cycle: pr.cfg.cycle, note: pr.title + ' — ' + pr.note, presetId: pr.id };
    });
    this.items = [...this.loadUser(), ...std];
    $('#libSearch').addEventListener('input', e => { this.q = e.target.value; if (this.cat === 'Comunidad') Com.luego(); else this.render(); });
    this.render();
  },
  loadUser() { return store.get(LS.user, []).map(u => ({ ...u, src: 'user', cat: 'Mis patrones' })); },
  saveUser() {
    store.set(LS.user, this.items.filter(i => i.src === 'user').map(({ src, cat, ...rest }) => rest));
  },
  get(id) { return this.items.find(i => i.id === id); },
  upsertUser(p, id) {
    let it = id && this.get(id);
    if (it && it.src === 'user') Object.assign(it, clonePat(p), { updated: Date.now() });
    else { it = { id: 'u' + uid(), src: 'user', cat: 'Mis patrones', ...clonePat(p), updated: Date.now() }; this.items.unshift(it); }
    this.saveUser(); this.render();
    return it;
  },
  remove(id) { this.items = this.items.filter(i => i.id !== id); this.saveUser(); this.render(); },
  matches(it, q) {
    if (!q) return true;
    const name = (patName(it) + ' ' + (it.file || '') + ' ' + it.cat).toLowerCase();
    const terms = q.toLowerCase().trim().split(/\s+/);
    return terms.every(t => {
      if (name.includes(t)) return true;
      const m = t.match(/^(\d+)-(\d+)$/); // 36-2 ⇄ 34+2
      if (m) return name.includes(`${+m[1] - +m[2]}+${m[2]}`);
      const m2 = t.match(/^(\d+)\+(\d+)$/); // notación del YC600 original: 58+2 = 60-2
      if (m2) return name.includes(`${+m2[1] + +m2[2]}-${m2[2]}`);
      return name.replace(/[\s-]/g, '').includes(t.replace(/[\s-]/g, ''));
    });
  },
  render() {
    const chips = $('#libChips'); chips.innerHTML = '';
    for (const c of this.CATS) {
      if (c === 'Comunidad') { if (Com.on) chips.append(h('button', { class: 'chip' + (this.cat === c ? ' on' : ''), title: 'Triggers que subió la gente, por marca y motor', onclick: () => { this.cat = c; this.render(); Com.busca(); } }, `Comunidad ${Com.total}`)); continue; }
      const n = c === 'Todos' ? this.items.length : this.items.filter(i => i.cat === c).length;
      if (c === 'Carpeta' && !n) continue;
      chips.append(h('button', { class: 'chip' + (this.cat === c ? ' on' : ''), onclick: () => { this.cat = c; this.render(); } }, `${c} ${n}`));
    }
    const list = $('#libList'); list.innerHTML = '';
    const com = this.cat === 'Comunidad', vis = com ? Com.items : this.items.filter(i => (this.cat === 'Todos' || i.cat === this.cat) && this.matches(i, this.q));
    if (!vis.length) { list.append(h('div', { class: 'lib-empty' }, com ? Com.nota : this.cat === 'Mis patrones' && !this.q ? 'Todavía no hay patrones propios. Créelos en el editor, el generador o desde una captura.' : 'Sin resultados.')); return; }
    let lastCat = null;
    const thumbs = [];
    for (const it of vis) {
      const grupo = com ? it.grupo : it.cat;
      if ((com || this.cat === 'Todos') && grupo !== lastCat) { list.append(h('div', { class: 'lib-grp' }, grupo)); lastCat = grupo; }
      const cv = h('canvas');
      const qa = h('div', { class: 'qa' },
        h('button', { class: 'btn ic', title: 'Guardar en el YC600', onclick: e => { e.stopPropagation(); sendToDevice(it); } }, '↥'),
        h('button', { class: 'btn ic', title: 'Descargar .yc', onclick: e => { e.stopPropagation(); download(Core.fileNameYC(it), Core.serializeYC(it)); } }, '⤓'),
        it.src === 'user' ? h('button', { class: 'btn ic danger', title: 'Borrar', onclick: async e => {
          e.stopPropagation();
          if (await dialog('Borrar patrón', h('p', {}, `¿Borrar “${patName(it)}” de Mis patrones?`), [{ label: 'Cancelar', value: false }, { label: 'Borrar', value: true, pri: true }])) this.remove(it.id);
        } }, '✕') : null);
      const chs = usedChannels(it).map(CH_NAME).join(' ');
      const el = h('div', { class: 'lib-item' + (this.selId === it.id ? ' on' : ''), title: it.note || it.file || '', onclick: () => Ed.elige(it) },
        h('div', { class: 'nm' }, com ? it.nombre : it.en || '(sin nombre)'),
        qa,
        h('div', { class: 'mt' }, h('span', { class: 'wl' }, wheelOf(it)), com ? ` · ${it.estado}` : ` · ${it.n} pasos · ${it.cycle}°`),
        cv);
      list.append(el);
      thumbs.push([cv, it]);
    }
    if (com && Com.sigue) list.append(h('button', { class: 'btn', style: 'margin:12px', onclick: () => Com.busca(true) }, 'Ver más'));
    // solo se dibuja lo que se ve: con miles de patrones la lista sigue siendo inmediata
    if (this.io) this.io.disconnect();
    const by = new Map(thumbs);
    this.io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { this.io.unobserve(e.target); drawThumb(e.target, by.get(e.target)); } }), { root: list, rootMargin: '400px' });
    thumbs.forEach(([cv]) => this.io.observe(cv));
  },
};

/* ===================== editor ===================== */
const Ed = {
  p: null, srcId: null, srcKind: null, dirty: false, hist: [], fut: [], stepW: 10, laneH: 62, rulerH: 30, hover: null, drag: null, raf: 0,
  init() {
    const labels = $('#laneLabels');
    labels.append(h('div', { class: 'ruler' }, 'Paso / grados'));
    for (let ch = 1; ch <= 6; ch++) {
      labels.append(h('div', { class: 'lane-lab' },
        h('div', { class: 't' }, h('b', { style: `background:${CH_COL[ch - 1]}` }), CH_NAME(ch), h('span', {}, CH_DESC(ch)), h('button', { class: 'sw', role: 'switch', id: 'edSw' + ch, style: `--c:${CH_COL[ch - 1]}`, 'aria-label': `Canal ${ch}`, onclick: () => this.canal(ch) })),
        h('div', { class: 'a' },
          h('button', { class: 'btn ic', title: 'Mover un paso a la izquierda', onclick: () => this.chOp(ch, 'left') }, '◀'),
          h('button', { class: 'btn ic', title: 'Mover un paso a la derecha', onclick: () => this.chOp(ch, 'right') }, '▶'),
          h('button', { class: 'btn ic', title: 'Invertir (alto ⇄ bajo)', onclick: () => this.chOp(ch, 'inv') }, '⇅'),
          h('button', { class: 'btn ic', title: 'Copiar este canal a otro', onclick: () => this.copyCh(ch) }, '⧉'),))); 
    }
    const cv = $('#edCanvas');
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    cv.addEventListener('pointerup', () => this.up());
    cv.addEventListener('pointercancel', () => this.up());
    cv.addEventListener('pointerleave', () => { this.hover = null; this.schedule(); this.status(); });
    $('#edName').addEventListener('input', e => {
      const v = Core.toAscii(e.target.value).slice(0, Core.MAX_EN);
      if (v !== e.target.value) { const pos = e.target.selectionStart; e.target.value = v; e.target.setSelectionRange(pos, pos); }
      this.p.en = v; this.touch(false); this.fields();
    });
    $('#edFreq').addEventListener('change', e => { this.p.freq = clamp(parseInt(e.target.value, 10) || 10, 1, 8000); e.target.value = this.p.freq; this.touch(false); });
    $('#edCycle').addEventListener('change', e => { this.p.cycle = +e.target.value; this.touch(false); this.fields(); this.render(); });
    $('#edZoom').addEventListener('input', e => { this.stepW = +e.target.value; this.render(); });
    $('#btnFit').onclick = () => this.fit();
    $('#btnUndo').onclick = () => this.undo();
    $('#btnRedo').onclick = () => this.redo();
    $('#btnAllLeft').onclick = () => this.allOp('left');
    $('#btnAllRight').onclick = () => this.allOp('right');
    $('#btnDouble').onclick = () => this.allOp('double');
    $('#btnClearAll').onclick = () => this.allOp('clear');
    $('#btnResize').onclick = () => this.resize();
    $('#btnFault').onclick = () => this.fault();
    $('#btnSave').onclick = () => this.save();
    $('#btnDownload').onclick = () => { if (this.validate()) download(Core.fileNameYC(this.p), Core.serializeYC(this.p)); };
    $('#btnQueue').onclick = () => { if (this.validate()) sendToDevice({ ...clonePat(this.p) }); };
    $('#btnNew').onclick = () => { Gen.nueva(); View.show('gen'); $('#rTxt').focus(); $('#rTxt').select(); };
    window.addEventListener('resize', () => this.render());
    document.addEventListener('keydown', e => {
      if (View.cur !== 'editor' || e.target.matches('input,select,textarea')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.save(); }
    });
    window.addEventListener('beforeunload', e => { if (this.dirty) { e.preventDefault(); e.returnValue = ''; } });
  },
  async confirmLeave() {
    if (!this.dirty) return true;
    const r = await dialog('Cambios sin guardar', 'El patrón abierto tiene cambios sin guardar.', [
      { label: 'Cancelar', value: 'c' }, { label: 'Descartar', value: 'd' }, { label: 'Guardar', value: 's', pri: true }]);
    if (r === 's') return this.save();
    return r === 'd';
  },
  async open(item, opts = {}) {
    if (!opts.force && !(await this.confirmLeave())) return false;
    this.p = clonePat(item); this.elegido = !opts.inicio; this.apag = {};
    this.srcId = item.id || null; this.srcKind = item.src || null;
    Lib.selId = this.srcId; Lib.render();
    this.hist = []; this.fut = []; this.dirty = !!opts.dirty;
    if (!opts.quieto) View.show('editor');
    this.fields(); this.fit(); return true;
  },
  // elegido en la biblioteca: en «Probar en vivo» se queda ahí y, con el equipo conectado, sale de una vez, como con las flechas del YC600
  async elige(it) { const v = View.cur === 'live'; if (!await this.open(it, { quieto: v }) || !v) return; if (Live.connected) await Live.prueba(); else Live.show(); },
  async newBlank() {
    if (!(await this.confirmLeave())) return;
    this.open({ zh: '', en: 'NUEVO', n: 144, d: new Array(144).fill(0), freq: 10, volt: 1.25, cycle: 720 }, { force: true, dirty: true });
  },
  fields() {
    const p = this.p;
    if ($('#edName').value !== p.en) $('#edName').value = p.en;
    $('#edNameCnt').textContent = `${p.en.length}/17`;
    $('#edN').value = p.n; $('#edFreq').value = p.freq; $('#edCycle').value = String(p.cycle);
    $('#edRes').innerHTML = `${fmt(p.cycle / p.n, 2)}° por paso`;
    drawLCD($('#lcd'), p);
    $('#btnUndo').disabled = !this.hist.length; $('#btnRedo').disabled = !this.fut.length;
    $('#btnDouble').disabled = p.n * 2 > Core.MAX_STEPS || p.cycle !== 360;
    for (let ch = 1; ch <= 6; ch++) { const b = $('#edSw' + ch), on = usedChannels(p).includes(ch); b.setAttribute('aria-checked', String(on)); b.title = on ? 'Apagar este canal' : 'Prender este canal'; }
    this.stats();
    if (typeof Live !== 'undefined') Live.onPattern();
  },
  touch(render = true) { this.dirty = true; if (render) this.render(); },
  snap() { return { n: this.p.n, d: this.p.d.slice(), cycle: this.p.cycle }; },
  pushHist() { this.hist.push(this.snap()); if (this.hist.length > 200) this.hist.shift(); this.fut = []; },
  restore(s) { this.p.n = s.n; this.p.d = s.d.slice(); this.p.cycle = s.cycle; this.fields(); this.render(); },
  undo() { if (!this.hist.length) return; this.fut.push(this.snap()); this.restore(this.hist.pop()); this.dirty = true; },
  redo() { if (!this.fut.length) return; this.hist.push(this.snap()); this.restore(this.fut.pop()); this.dirty = true; },
  fit() {
    const avail = $('#laneScroll').clientWidth - 2;
    this.stepW = clamp(Math.floor(avail / this.p.n * 10) / 10, 3, 40);
    $('#edZoom').value = this.stepW;
    this.render();
  },
  schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); },
  render() {
    if (!this.p) return;
    const p = this.p, sw = this.stepW, W = Math.max(p.n * sw + 1, 50), H = this.rulerH + 6 * this.laneH;
    const cv = $('#edCanvas'), ctx = sizeCanvas(cv, W, H);
    ctx.fillStyle = '#0a0d11'; ctx.fillRect(0, 0, W, H);
    // regla
    ctx.fillStyle = '#0f1318'; ctx.fillRect(0, 0, W, this.rulerH);
    const every = [1, 2, 4, 5, 8, 10, 12, 20, 24, 30, 40, 48, 60, 120].find(k => k * sw >= 46) || 120;
    ctx.font = '10.5px Segoe UI, sans-serif'; ctx.textAlign = 'center';
    for (let i = 0; i <= p.n; i++) {
      const x = Math.round(i * sw) + 0.5;
      if (sw >= 6) { ctx.fillStyle = '#151b23'; ctx.fillRect(x - 0.5, this.rulerH, 1, H); }
      if (i % every === 0) {
        ctx.fillStyle = '#26303d'; ctx.fillRect(x - 0.5, this.rulerH - 6, 1, H);
        ctx.fillStyle = '#9aa6b6'; ctx.fillText(String(i), clamp(x, 8, W - 10), 11);
        ctx.fillStyle = '#6b7788'; ctx.fillText(fmt(i * p.cycle / p.n, 1) + '°', clamp(x, 14, W - 16), 24);
      }
    }
    if (p.cycle === 720 && p.n % 2 === 0) { // marca de 360°
      ctx.strokeStyle = '#ffb02055'; ctx.setLineDash([4, 4]); ctx.beginPath();
      ctx.moveTo(p.n / 2 * sw + 0.5, this.rulerH); ctx.lineTo(p.n / 2 * sw + 0.5, H); ctx.stroke(); ctx.setLineDash([]);
    }
    if (this.hover && this.hover.step >= 0) {
      ctx.fillStyle = '#ffffff10'; ctx.fillRect(this.hover.step * sw, 0, sw, H);
    }
    for (let ch = 1; ch <= 6; ch++) {
      const y = this.rulerH + (ch - 1) * this.laneH;
      ctx.fillStyle = '#1a2029'; ctx.fillRect(0, y + this.laneH - 1, W, 1);
      drawWave(ctx, p.d, p.n, ch, 0, y, p.n * sw, this.laneH, CH_COL[ch - 1]);
    }
    $('#laneLabels').style.setProperty('--laneH', this.laneH + 'px');
  },
  locate(e) {
    const r = $('#edCanvas').getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const step = Math.floor(x / this.stepW), lane = Math.floor((y - this.rulerH) / this.laneH);
    return { step: clamp(step, 0, this.p.n - 1), ch: y < this.rulerH ? 0 : clamp(lane + 1, 1, 6) };
  },
  setBit(step, ch, v) {
    const m = Core.mask(ch);
    this.p.d[step] = v ? this.p.d[step] | m : this.p.d[step] & ~m;
  },
  down(e) {
    if (e.button !== 0) return;
    const L = this.locate(e); if (!L.ch) return;
    this.pushHist();
    const val = e.shiftKey ? 0 : Core.bit(this.p.d[L.step], L.ch) ? 0 : 1;
    this.setBit(L.step, L.ch, val);
    this.drag = { ch: L.ch, val, last: L.step };
    $('#edCanvas').setPointerCapture(e.pointerId);
    this.dirty = true; this.schedule();
  },
  move(e) {
    const L = this.locate(e);
    this.hover = L;
    if (this.drag) {
      const a = Math.min(this.drag.last, L.step), b = Math.max(this.drag.last, L.step);
      for (let i = a; i <= b; i++) this.setBit(i, this.drag.ch, this.drag.val);
      this.drag.last = L.step;
    }
    this.schedule(); this.status();
  },
  up() { if (this.drag) { this.drag = null; this.fields(); } },
  status() {
    const L = this.hover, p = this.p;
    if (!L) { $('#edHover').textContent = 'Pase el cursor sobre la forma de onda'; return; }
    const deg = L.step * p.cycle / p.n;
    let s = `Paso <span class="kv">${L.step}</span> · <span class="kv">${fmt(deg, 2)}°</span> a <span class="kv">${fmt(deg + p.cycle / p.n, 2)}°</span>`;
    if (L.ch) s += ` · ${CH_NAME(L.ch)} <span class="kv">${Core.bit(p.d[L.step], L.ch) ? 'ALTO' : 'bajo'}</span>`;
    $('#edHover').innerHTML = s;
  },
  stats() {
    const p = this.p, box = $('#edStats'); box.innerHTML = '';
    for (let ch = 1; ch <= 6; ch++) {
      const rises = [];
      for (let i = 0; i < p.n; i++) if (Core.bit(p.d[i], ch) && !Core.bit(p.d[(i - 1 + p.n) % p.n], ch)) rises.push(i * p.cycle / p.n);
      if (!rises.length) continue;
      let t = `${CH_NAME(ch)}: ${rises.length} pulso${rises.length > 1 ? 's' : ''}`;
      const w = Core.detectWheel(rises, p.cycle);
      if (w && w.missing && Number.isInteger(w.perRev) && Number.isInteger(w.missingPerRev)) t += ` · rueda ${w.perRev}-${w.missingPerRev}`;
      box.append(h('span', { class: 'stat', style: `color:${CH_COL[ch - 1]}` }, t));
    }
  },
  // Canales a gusto: apagar guarda la señal para poder volver a prenderla; si no hay nada guardado, se toma la del canal gemelo (Hall ⇄ magnético)
  bitsDe(ch) { const a = this.apag[ch], g = ch > 3 ? ch - 3 : ch + 3; return usedChannels(this.p).includes(ch) ? 'on' : a && a.length === this.p.n ? a : usedChannels(this.p).includes(g) ? this.p.d.map(v => Core.bit(v, g)) : null; },
  canal(ch) {
    const p = this.p, m = Core.mask(ch), b = this.bitsDe(ch); if (!b) return toast(`El canal ${ch} no tiene señal: dibújela o copie otro canal con ⧉.`, 'warn');
    this.pushHist();
    if (b === 'on') { this.apag[ch] = p.d.map(v => Core.bit(v, ch)); p.d = p.d.map(v => v & ~m); } else p.d = p.d.map((v, i) => (b[i] ? v | m : v & ~m));
    this.touch(); this.fields();
  },
  chOp(ch, op) {
    const p = this.p, m = Core.mask(ch);
    this.pushHist();
    const bits = p.d.map(v => (v & m ? 1 : 0));
    let nb = bits;
    if (op === 'left') nb = [...bits.slice(1), bits[0]];
    if (op === 'right') nb = [bits[p.n - 1], ...bits.slice(0, -1)];
    if (op === 'inv') nb = bits.map(b => 1 - b);
    p.d = p.d.map((v, i) => (nb[i] ? v | m : v & ~m));
    this.touch(); this.fields();
  },
  async copyCh(ch) {
    const sel = h('select', {}, [1, 2, 3, 4, 5, 6].filter(c => c !== ch).map(c => h('option', { value: c }, `${CH_NAME(c)} (${CH_DESC(c)})`)));
    const body = h('div', {}, h('p', {}, `Copiar ${CH_NAME(ch)} sobre:`), sel, h('p', { class: 'small muted' }, 'Útil para tener el mismo cigüeñal en Hall (CH1) y magnético (CH4).'));
    if (!(await dialog('Copiar canal', body, [{ label: 'Cancelar', value: false }, { label: 'Copiar', value: true, pri: true }]))) return;
    const to = +sel.value, mf = Core.mask(ch), mt = Core.mask(to);
    this.pushHist();
    this.p.d = this.p.d.map(v => (v & mf ? v | mt : v & ~mt));
    this.touch(); this.fields();
  },
  allOp(op) {
    const p = this.p;
    this.pushHist();
    if (op === 'left') p.d = [...p.d.slice(1), p.d[0]];
    if (op === 'right') p.d = [p.d[p.n - 1], ...p.d.slice(0, -1)];
    if (op === 'clear') p.d = p.d.map(() => 0);
    if (op === 'double' && p.cycle === 360 && p.n * 2 <= Core.MAX_STEPS) { p.d = [...p.d, ...p.d]; p.n *= 2; p.cycle = 720; this.fit(); }
    this.touch(); this.fields();
  },
  async resize() {
    const inp = h('input', { type: 'number', min: 2, max: 240, value: this.p.n });
    const body = h('div', {}, h('p', {}, 'Nueva cantidad de pasos (2–240):'), inp,
      h('p', { class: 'small muted' }, '“Estirar” conserva la forma en grados (remuestrea). “Recortar o agregar” quita o agrega pasos al final.'));
    const r = await dialog('Cambiar pasos', body, [{ label: 'Cancelar', value: null }, { label: 'Recortar o agregar', value: 'cut' }, { label: 'Estirar', value: 'scale', pri: true }]);
    if (!r) return;
    const N = clamp(parseInt(inp.value, 10) || this.p.n, 2, 240), p = this.p;
    this.pushHist();
    if (r === 'scale') p.d = Array.from({ length: N }, (_, i) => p.d[Math.floor((i + 0.5) * p.n / N)]);
    else p.d = Array.from({ length: N }, (_, i) => (i < p.n ? p.d[i] : 0));
    p.n = N;
    this.fit(); this.touch(); this.fields();
  },
  async fault() {
    const p = this.p, step = p.cycle / p.n;
    const used = usedChannels(p);
    if (!used.length) return toast('El patrón está vacío.', 'warn');
    const camUsed = used.filter(c => Core.CHANNELS[c - 1].role === 'Leva');
    const kind = h('select', {},
      h('option', { value: 'shift' }, 'Desfasar la leva (cadena saltada / VVT)'),
      h('option', { value: 'drop' }, 'Quitar un diente (diente roto)'),
      h('option', { value: 'extra' }, 'Agregar un pulso falso (ruido / interferencia)'));
    const chBoxes = h('div', { class: 'row', style: 'gap:4px' }, used.map(ch => h('label', { class: 'chbox on', style: `color:${CH_COL[ch - 1]}` },
      h('input', { type: 'checkbox', value: ch, checked: camUsed.length ? camUsed.includes(ch) : true }), h('span', { class: 'dot' }), CH_NAME(ch))));
    chBoxes.addEventListener('change', e => e.target.parentElement.classList.toggle('on', e.target.checked));
    const deg = h('input', { type: 'number', value: Math.max(step, 10), step: step });
    const chSel = h('select', {}, used.map(ch => h('option', { value: ch }, `${CH_NAME(ch)} (${CH_DESC(ch)})`)));
    const tooth = h('input', { type: 'number', min: 1, value: 1 });
    const at = h('input', { type: 'number', value: 90, step: step });
    const fShift = h('div', {}, h('p', { class: 'small' }, 'Canales a mover:'), chBoxes,
      h('div', { class: 'row', style: 'margin-top:8px' }, 'Grados:', deg),
      h('p', { class: 'small muted' }, `Positivo = la leva llega antes (adelantada). Se redondea a pasos de ${fmt(step, 2)}°.`));
    const fDrop = h('div', { class: 'hidden' }, h('div', { class: 'row' }, 'Canal:', chSel), h('div', { class: 'row', style: 'margin-top:8px' }, 'Diente número (desde 0°):', tooth));
    const fExtra = h('div', { class: 'hidden' }, h('div', { class: 'row' }, 'Canal:', chSel.cloneNode(true)), h('div', { class: 'row', style: 'margin-top:8px' }, 'En el ángulo (°):', at));
    kind.onchange = () => { fShift.classList.toggle('hidden', kind.value !== 'shift'); fDrop.classList.toggle('hidden', kind.value !== 'drop'); fExtra.classList.toggle('hidden', kind.value !== 'extra'); };
    const body = h('div', {}, h('p', {}, 'Modifica el patrón para ver cómo reacciona la ECU (códigos de correlación, pérdida de sincronía, etc.). Puede deshacerlo con Ctrl+Z.'), kind, h('div', { style: 'margin-top:10px' }, fShift, fDrop, fExtra));
    if (!(await dialog('Simular falla', body, [{ label: 'Cancelar', value: false }, { label: 'Aplicar', value: true, pri: true }]))) return;
    this.pushHist();
    if (kind.value === 'shift') {
      const chs = $$('input', chBoxes).filter(i => i.checked).map(i => +i.value);
      const k = -Math.round((+deg.value || 0) / step);   /* + = adelantada, igual que en «Probar en vivo» */
      if (!k || !chs.length) { this.hist.pop(); return toast(`Desfase menor que un paso (${fmt(step, 2)}°): no hay cambio.`, 'warn'); }
      const m = chs.reduce((a, ch) => a | Core.mask(ch), 0);
      const old = p.d.slice();
      p.d = p.d.map((v, i) => (v & ~m) | (old[((i - k) % p.n + p.n) % p.n] & m));
      toast(`Leva ${k < 0 ? 'adelantada' : 'atrasada'} ${fmt(Math.abs(k * step), 2)}° (${Math.abs(k)} pasos) en ${chs.map(CH_NAME).join(', ')}.`);
    } else if (kind.value === 'drop') {
      const ch = +chSel.value, m = Core.mask(ch), want = Math.max(1, +tooth.value | 0);
      let count = 0, done = false;
      for (let i = 0; i < p.n && !done; i++) {
        if (Core.bit(p.d[i], ch) && (i === 0 || !Core.bit(p.d[i - 1], ch)) && ++count === want) {
          for (let j = i; j < p.n && Core.bit(p.d[j], ch); j++) p.d[j] &= ~m;
          done = true;
        }
      }
      if (!done) { this.hist.pop(); return toast(`${CH_NAME(ch)} no tiene el diente ${want}.`, 'warn'); }
      toast(`Diente ${want} de ${CH_NAME(ch)} eliminado.`);
    } else {
      const ch = +$('select', fExtra).value, i = ((Math.round((+at.value || 0) / step) % p.n) + p.n) % p.n;
      if (Core.bit(p.d[i], ch)) { this.hist.pop(); return toast('Ahí ya hay un pulso: elija un ángulo donde la señal esté baja.', 'warn'); }
      p.d[i] |= Core.mask(ch);
      toast(`Pulso falso agregado en ${CH_NAME(ch)} a ${fmt(i * step, 2)}°.`);
    }
    if (!/( FALLA| !)$/.test(p.en)) p.en = p.en.length <= 11 ? p.en + ' FALLA' : p.en.slice(0, 15) + ' !';
    this.touch(); this.fields();
  },
  validate() {
    if (!this.p.en.trim()) { toast('Escriba un nombre para el patrón.', 'warn'); $('#edName').focus(); return false; }
    if (!usedChannels(this.p).length) { toast('El patrón está vacío: dibuje al menos un canal.', 'warn'); return false; }
    return true;
  },
  save() {
    if (!this.validate()) return false;
    const it = Lib.upsertUser(this.p, this.srcKind === 'user' ? this.srcId : null);
    this.srcId = it.id; this.srcKind = 'user'; this.dirty = false;
    Lib.selId = it.id; Lib.render();
    toast(`Guardado en Mis patrones: ${patName(it)}`); Com.ofrece(it);
    return true;
  },
};

/* ===================== vistas ===================== */
const View = {
  cur: 'editor',
  show(v) {
    this.cur = v;
    $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.v === v));
    $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
    if (v === 'editor') Ed.render();
    if (v === 'gen') Gen.compute();
    if (v === 'cap') Cap.layout();
    if (v === 'dev') Dev.render();
    if (v === 'live') Live.show();
  },
};

/* ===================== crear una rueda ===================== */
// Un solo lugar para hacer una rueda, en el orden en que se piensa: la rueda, la leva y guardar. Lo demás (ciclo, canales, resolución)
// se decide solo; quien lo necesite lo encuentra en «Más opciones».
const LEVAS = [['cam', 2], ['cam2', 3]];
const Gen = {
  cfg: null, res: null, userN: null, preset: null, mano: false,
  init() {
    const sel = $('#gPreset');
    sel.append(h('option', { value: '' }, 'Elegir…'));
    LIBRARY.forEach(p => sel.append(h('option', { value: p.id }, `${p.cat}: ${p.title}`)));
    sel.onchange = () => sel.value && this.load(sel.value);
    const chips = (box, chs, key, t) => {
      box.append(h('span', { class: 'small muted' }, t));
      for (const ch of chs) box.append(h('label', { class: 'chbox', style: `color:${CH_COL[ch - 1]}` }, h('input', { type: 'checkbox', 'data-ch': ch, 'data-k': key }), h('span', { class: 'dot' }), `${CH_NAME(ch)} ${CH_KIND(ch) === 'hall' ? 'Hall' : 'Mag.'}`));
    };
    chips($('#gCrankCh'), [1, 4, 2, 5], 'crank', 'El cigüeñal sale por'); chips($('#gCamCh'), [2, 3, 5, 6], 'cam', 'La leva sale por');
    $$('#v-gen .chbox input').forEach(i => (i.onchange = () => { this.cfg[i.dataset.k].channels = $$(`#v-gen .chbox input[data-k=${i.dataset.k}]`).filter(x => x.checked).map(x => +x.dataset.ch); this.cambio(); }));
    $('#rChips').append(...['60-2', '36-1', '36-2', '36-2-2-2', '24-1', '12-1', '4+1', '24+4+1'].map(v => h('button', { class: 'btn sm', onclick: () => { this.texto(v); this.write(); } }, v)));
    const t = $('#rTxt'); t.oninput = () => this.texto(t.value); t.onblur = () => { if (this.cfg && !this.mal) this.write(); }; t.onkeydown = e => { if (e.key === 'Enter') t.blur(); };
    $$('#rRot button').forEach(b => (b.onclick = () => { this.cfg.crank.rot = +b.dataset.v; this.cambio(); }));
    $$('#v-gen .pasos .seg[data-sen=crank] button').forEach(b => (b.onclick = () => { this.sensor('crank', 1, b.dataset.v); }));
    $$('#rLev button').forEach(b => (b.onclick = () => this.cuantos('cam', +b.dataset.v)));
    $('#gDuty').onchange = e => { this.cfg.crank.duty = clamp(+e.target.value || 50, 5, 95); this.cambio(); };
    $('#gPhase').onchange = e => { this.cfg.crank.phase = +e.target.value || 0; this.cambio(); };
    $('#gN').onchange = () => { this.userN = +$('#gN').value || null; this.compute(); };
    $('#gName').oninput = e => { const v = Core.toAscii(e.target.value).slice(0, 17); if (v !== e.target.value) e.target.value = v; this.mano = !!v; };
    $('#gToEditor').onclick = () => this.res && Ed.open({ ...this.pattern() }, { dirty: true });
    $('#gSave').onclick = () => { if (!this.res) return; const it = Lib.upsertUser(this.pattern()); toast(`Guardado en Mis patrones: ${patName(it)}`); Com.ofrece(it); };
    $('#gDownload').onclick = () => this.res && download(Core.fileNameYC(this.pattern()), Core.serializeYC(this.pattern()));
    const medir = id => () => { View.show('cap'); $(id).click(); }; $('#nrRec').onclick = medir('#capRecFile'); $('#nrImg').onclick = medir('#capImgFile'); $('#nrBlank').onclick = () => Ed.newBlank();
    this.arrastre(); this.nueva();
  },
  nueva() { this.preset = null; this.cfg = null; this.mano = false; this.userN = null; Wheel.live = false; this.texto('60-2'); this.write(); $('#gPreset').value = ''; $('#gNote').classList.add('hidden'); },
  load(id) {
    const pr = LIBRARY.find(p => p.id === id); if (!pr) return;
    this.preset = pr; this.cfg = JSON.parse(JSON.stringify(pr.cfg)); this.userN = null; this.mal = ''; this.mano = true; $('#gName').value = pr.name;
    $('#gNote').textContent = pr.note; $('#gNote').classList.remove('hidden'); this.cambio();
  },
  // lo escrito manda sobre la rueda; la leva ya puesta se conserva, salvo que se escriba otra (60-2+1)
  texto(txt) {
    try {
      const r = Core.parseRueda(txt).cfg, v = this.cfg, conLeva = /\d\s*\+/.test(txt); this.mal = '';
      if (!v) this.cfg = r;
      else {
        v.crank = { ...r.crank, rot: conLeva || r.crank.missing ? r.crank.rot : v.crank.rot, duty: v.crank.duty, phase: v.crank.phase, channels: v.crank.channels };
        if (conLeva) { v.cam = { ...r.cam, channels: v.cam.channels, low: false }; v.cam2 = r.cam2; }
      }
      this.cambio(true);
    } catch (e) { this.mal = e.message; this.compute(); }
  },
  // la rueda dicha como en el taller: dientes que tendría y cada hueco
  nombre() {
    const c = this.cfg.crank, g = c.gaps ? new Set(c.gaps) : null, f = [];
    if (g) for (let i = 0; i < c.teeth; i++) if (g.has(i) && !g.has((i + c.teeth - 1) % c.teeth)) { let k = 0; while (g.has((i + k) % c.teeth) && k < c.teeth) k++; f.push(k); } else; else if (c.missing) f.push(c.missing);
    return [c.teeth, ...f].join('-');
  },
  sensor(k, base, v) { this.cfg[k].channels = v === 'hall' ? [base] : v === 'ind' ? [base + 3] : [base, base + 3]; this.cambio(); },
  queSensor(c, base) { const s = [...c.channels].sort().join(); return s === `${base}` ? 'hall' : s === `${base + 3}` ? 'ind' : s === `${base},${base + 3}` ? 'dos' : ''; },
  cuantos(k, n) {
    const c = this.cfg, l = c[k] || (c[k] = { on: false, pulses: [], channels: k === 'cam' ? [2, 5] : [3, 6] });
    if (!n) l.on = false;
    else {
      const pr = Core.parseRueda('60-2+' + n).cfg.cam.pulses;
      if (!l.tocada || !l.pulses.length) l.pulses = pr; else { if (l.pulses.length > n) l.pulses.length = n; while (l.pulses.length < n) this.otro(l); }
      l.on = true;
    }
    this.cambio();
  },
  // un pulso más, en el medio del tramo libre más largo
  otro(l) {
    const C = 720, p = [...l.pulses].sort((a, b) => a.start - b.start); let best = [0, C];
    if (p.length) { best = [0, 0]; p.forEach((x, i) => { const a = x.start + x.width, b = (p[i + 1] ? p[i + 1].start : p[0].start + C); if (b - a > best[1]) best = [a, b - a]; }); }
    const w = Math.max(3, Math.min(60, best[1] / 3)); l.pulses.push({ start: Math.round(best[0] + best[1] / 2 - w / 2) % C, width: Math.round(w) });
  },
  // después de cualquier cambio: el ciclo sale solo (con leva o distribuidor son dos vueltas)
  cambio(escribiendo) {
    const c = this.cfg; c.cycle = c.cam.on || (c.cam2 && c.cam2.on) || c.crank.rot === 720 ? 720 : 360; this.userN = null;
    if (!this.mano) $('#gName').value = Core.toAscii([this.nombre(), ...LEVAS.filter(([k]) => c[k] && c[k].on).map(([k]) => c[k].pulses.length)].join('+')).slice(0, 17);
    this.write(escribiendo); this.compute();
  },
  write(escribiendo) {
    const c = this.cfg, pon = (id, v) => $$(id + ' button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v))));
    if (!escribiendo) { $('#rTxt').value = this.nombre(); this.mal = ''; }
    pon('#rRot', c.crank.rot); pon('#v-gen .seg[data-sen=crank]', this.queSensor(c.crank, 1)); pon('#rLev', c.cam.on ? c.cam.pulses.length : 0);
    $('#gDuty').value = c.crank.duty; $('#gPhase').value = c.crank.phase;
    $$('#v-gen .chbox input').forEach(i => { i.checked = c[i.dataset.k].channels.includes(+i.dataset.ch); i.parentElement.classList.toggle('on', i.checked); });
    this.levas();
  },
  levas() {
    const c = this.cfg, box = $('#rCam'), dos = c.cam2 && c.cam2.on, seg = (lab, l, v, f) => h('div', { class: 'seg', role: 'group', 'aria-label': lab }, l.map(([k, t]) => h('button', { 'aria-pressed': String(k === v), 'data-v': k, onclick: () => f(k) }, t)));
    const onda = b => { const s = h('span', { 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 44 16" fill="none" stroke="currentColor" stroke-width="2"><path d="${b ? 'M1 2h14v12h14V2h14' : 'M1 14h14V2h14v12h14'}"/></svg>`; return s; };
    box.replaceChildren(); if (!c.cam.on) return;
    LEVAS.forEach(([k, base], q) => {
      const l = c[k]; if (!l || !l.on) return;
      const num = (v, i, f) => h('input', { type: 'number', step: 'any', value: +(+v).toFixed(1), 'aria-label': f === 'a' ? `Pulso ${i + 1}: desde` : `Pulso ${i + 1}: hasta`, onchange: e => {
        const p = l.pulses[i], C = 720, x = (((+e.target.value || 0) % C) + C) % C, fin = (p.start + p.width) % C; l.tocada = true;
        if (f === 'a') { p.width = ((fin - x) % C + C) % C || 3; p.start = x; } else p.width = ((x - p.start) % C + C) % C || 3; this.cambio(); } });
      box.append(h('div', { class: 'lv', 'data-k': k },
        dos ? h('div', { class: 'op' }, h('b', {}, `Leva ${q + 1}`), q ? h('button', { class: 'btn sm', onclick: () => { l.on = false; this.cambio(); } }, 'Quitar') : null) : null,
        h('div', { class: 'op' }, h('span', {}, 'En el osciloscopio'), seg('En el osciloscopio', [['sube', h('span', { title: 'Está abajo y en cada pulso sube' }, onda(0))], ['baja', h('span', { title: 'Está arriba y en cada pulso baja' }, onda(1))]], l.low ? 'baja' : 'sube', v => { l.low = v === 'baja'; this.cambio(); })),
        h('div', { class: 'op' }, h('span', {}, 'El sensor es'), seg('Sensor de la leva', [['hall', 'Hall'], ['ind', 'Inductivo'], ['dos', 'No sé']], this.queSensor(l, base), v => this.sensor(k, base, v))),
        l.pulses.map((p, i) => h('div', { class: 'pul' }, h('span', {}, l.low ? 'Baja de' : 'Sube de'), num(p.start, i, 'a'), '° a', num((p.start + p.width) % 720, i, 'b'), '°', h('span', { class: 'spacer' }), l.pulses.length > 1 ? h('button', { class: 'btn ic danger', 'aria-label': `Quitar el pulso ${i + 1}`, onclick: () => { l.pulses.splice(i, 1); l.tocada = true; this.cambio(); } }, '✕') : null)),
        h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn sm', onclick: () => { this.otro(l); l.tocada = true; this.cambio(); } }, '+ Otro pulso'), !dos ? h('button', { class: 'btn sm', onclick: () => this.cuantos('cam2', 1) }, '+ Segunda leva') : null)));
    });
    box.append(h('p', { class: 'ayuda' }, (c.crank.missing ? '0° es el primer diente después del hueco. ' : '0° es el primer diente. ') + 'Una vuelta del cigüeñal son 360°. También puede arrastrar la leva en el dibujo.'));
  },
  pattern() {
    return { zh: '', en: $('#gName').value.trim() || 'MI PATRON', n: this.res.n, d: this.res.d.slice(), freq: this.preset?.freq || 10, volt: 1.25, flags: [true, true, true, true, true, true], cycle: this.cfg.cycle };
  },
  compute() {
    if (!this.cfg) return;
    const c = this.cfg, st = $('#gStat'), bot = ['#gToEditor', '#gSave', '#gDownload'];
    try {
      if (this.mal) throw new Error(this.mal);
      if (!c.crank.channels.length) throw new Error('Elija al menos un canal de salida.');
      this.res = Core.generate({ ...c, n: this.userN || undefined });
      const base = this.userN ? Core.generate({ ...c }) : this.res, cr = c.crank, L = LEVAS.filter(([k]) => c[k] && c[k].on).map(([k]) => c[k].pulses.length), n = L.reduce((a, b) => a + b, 0);
      st.className = 'estado';
      st.textContent = `${cr.teeth - cr.missing} dientes${cr.missing ? ` y ${cr.missing} ${cr.missing === 1 ? 'faltante' : 'faltantes'}` : ' iguales'} por vuelta ${cr.rot === 720 ? 'del distribuidor' : 'del cigüeñal'}${L.length > 1 ? `, y dos levas de ${L[0]} y ${L[1]}` : n ? `, y leva de ${n} ${n === 1 ? 'pulso' : 'pulsos'}` : ''}. ${this.res.err > 1e-6 ? `Error máximo de ${fmt(this.res.err, 1)}°.` : 'Queda exacta.'}`;
      const sel = $('#gN'); sel.innerHTML = '';
      const list = (base.list || []).filter(o => o.err < 1e-6).slice(0, 40);
      if (!list.find(o => o.N === this.res.n)) list.unshift({ N: this.res.n, err: this.res.err });
      for (const o of list) sel.append(h('option', { value: o.N }, `${o.N} pasos (${fmt(c.cycle / o.N, 2)}°/paso)${o.err < 1e-6 ? '' : ' · error ' + fmt(o.err, 2) + '°'}`));
      sel.value = this.res.n;
      const chs = l => [...l].sort().map(x => 'CH' + x + (CH_KIND(x) === 'hall' ? ' (Hall)' : ' (inductivo)')).join(' o ');
      $('#rCon').textContent = 'Conecte a la ECU: ' + [['Cigüeñal', cr], ...LEVAS.filter(([k]) => c[k] && c[k].on).map(([k], i) => [i ? 'Leva 2' : 'Leva', c[k]])].map(([t, l]) => `${t} en ${chs(l.channels) || '—'}`).join('. ') + '.';
      bot.forEach(b => ($(b).disabled = false)); Wheel.changed();
    } catch (e) { this.res = null; st.className = 'estado mal'; st.textContent = e.message; $('#rCon').textContent = ''; bot.forEach(b => ($(b).disabled = true)); }
    this.dibuja();
  },
  // la señal tal como se ve en el osciloscopio; los pulsos de leva se arrastran, y también sus bordes
  X0: 10, LH: 92,
  dibuja() {
    const cv = $('#gPrev'), c = this.cfg, C = c.cycle, W = cv.parentElement.clientWidth - 30, L = [['crank', 'Cigüeñal'], ...LEVAS.filter(([k]) => c[k] && c[k].on).map(([k], i) => [k, i ? 'Leva 2' : 'Leva'])]; if (W < 100) return;
    cv.style.width = '100%'; const H = 24 + L.length * this.LH, ctx = sizeCanvas(cv, W, H), X = this.X0, w = W - 2 * X; this.W = w; this.filas = L.map(l => l[0]);
    ctx.fillStyle = '#0a0d11'; ctx.fillRect(0, 0, W, H); ctx.font = '12px Segoe UI, sans-serif';
    for (let k = 0; k <= 8; k++) { const x = X + w * k / 8; ctx.fillStyle = k === 4 && C === 720 ? '#3a4454' : '#1c232d'; ctx.fillRect(Math.round(x), 20, 1, H); if (w < 460 && k % 2) continue; ctx.fillStyle = '#8894a4'; ctx.textAlign = k === 8 ? 'right' : k ? 'center' : 'left'; ctx.fillText(C * k / 8 + '°', x, 14); }
    if (!this.res) return;
    L.forEach(([k, t], i) => {
      const l = c[k], y = 24 + i * this.LH, ch = [...l.channels].sort()[0]; ctx.textAlign = 'left'; ctx.fillStyle = '#c5ccd6'; ctx.font = '600 12.5px Segoe UI, sans-serif'; ctx.fillText(t, X, y + 13); if (!ch) return;
      if (k !== 'crank') for (const [j, p] of l.pulses.entries()) for (const o of [0, -C]) {
        const a = Math.max(0, p.start + o), b = Math.min(C, p.start + p.width + o); if (b <= a) continue; const on = this.d && this.d.k === k && this.d.i === j;
        ctx.fillStyle = CH_COL[ch - 1] + (on ? '3d' : '1c'); ctx.fillRect(X + a / C * w, y + 20, (b - a) / C * w, this.LH - 26);
      }
      drawWave(ctx, this.res.d, this.res.n, ch, X, y + 14, w, this.LH - 14, CH_COL[ch - 1], { lw: 1.8 });
      if (k !== 'crank') for (const p of l.pulses) for (const g of [p.start, (p.start + p.width) % C]) { const x = X + g / C * w; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y + 14 + (this.LH - 14) / 2, 5, 0, 7); ctx.fill(); }
    });
    if (this.d) { const p = c[this.d.k].pulses[this.d.i], t = `${fmt(p.start, 1)}° a ${fmt((p.start + p.width) % C, 1)}°`, y = 24 + this.filas.indexOf(this.d.k) * this.LH; ctx.font = '600 13px Segoe UI, sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.fillText(t, X + w, y + 13); }
  },
  // al arrastrar, se pega a donde caen los pasos del equipo: así la rueda queda exacta
  pega(v) { const c = this.cfg, C = c.cycle; let s = c.crank.rot / c.crank.teeth / 2; while (s > 1 && C / (s / 2) <= Core.MAX_STEPS && Number.isInteger(C / (s / 2))) s /= 2; if (s > 15) s = 7.5; return ((Math.round(v / s) * s) % C + C) % C; },
  arrastre() {
    const cv = $('#gPrev'), en = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left - this.X0) / this.W * (this.cfg.cycle), e.clientY - b.top, this.cfg.cycle / this.W]; };
    const toca = e => {
      if (!this.res) return null; const [g, y, gp] = en(e), k = this.filas[Math.floor((y - 24) / this.LH)], l = k && k !== 'crank' && this.cfg[k]; if (!l) return null; const C = this.cfg.cycle, cerca = (a, b) => { const d = Math.abs(((a - b) % C + C) % C); return Math.min(d, C - d); }; let m = null;
      l.pulses.forEach((p, i) => { for (const [q, v] of [['b', p.start + p.width], ['a', p.start]]) { const d = cerca(g, v) / gp; if (d < 13 && (!m || d < m.dist)) m = { k, i, q, dist: d }; } });
      if (!m) { const i = l.pulses.findIndex(p => ((g - p.start) % C + C) % C <= p.width); if (i >= 0) m = { k, i, q: 'm' }; } return m && { ...m, g, p0: { ...l.pulses[m.i] } };
    };
    cv.onpointerdown = e => { const m = toca(e); if (!m) return; this.d = m; cv.setPointerCapture(e.pointerId); e.preventDefault(); this.dibuja(); };
    cv.onpointermove = e => {
      const d = this.d; if (!d) { const m = toca(e); cv.style.cursor = !m ? '' : m.q === 'm' ? 'grab' : 'ew-resize'; return; }
      const C = this.cfg.cycle, l = this.cfg[d.k], p = l.pulses[d.i], v = en(e)[0] - d.g, fin = d.p0.start + d.p0.width;
      if (d.q === 'm') p.start = this.pega(d.p0.start + v); else if (d.q === 'a') { const a = this.pega(d.p0.start + v), w = ((fin - a) % C + C) % C; if (w > 1) { p.start = a; p.width = w; } } else { const w = ((this.pega(fin + v) - p.start) % C + C) % C; if (w > 1) p.width = w; }
      l.tocada = true; this.userN = null; this.compute();
    };
    cv.onpointerup = cv.onpointercancel = () => { if (this.d) { this.d = null; this.levas(); this.dibuja(); } };
    new ResizeObserver(() => View.cur === 'gen' && this.cfg && this.dibuja()).observe(cv.parentElement);
  },
};

/* ===================== rueda: diseñador circular, gira con el equipo ===================== */
const Wheel = {
  cd: 0, last: 0, drag: null, live: false,
  init() {
    const cv = $('#wCanvas');
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    window.addEventListener('pointerup', () => { if (this.drag) { this.drag = null; Gen.levas(); } });
    $('#wGaps').onclick = () => { if (!Gen.cfg) return; const cr = Gen.cfg.crank; if (cr.missing0 != null) cr.missing = cr.missing0; cr.gaps = null; cr.extra = null; cr.missing0 = null; Gen.cambio(); };
    $('#wLive').onclick = () => this.toDevice();
    requestAnimationFrame(t => this.frame(t));
  },
  geo() { const S = this.S; return { c: S / 2, R1: S * 0.42, R0: S * 0.355, r1: S * 0.28, r0: S * 0.225 }; },
  // ángulo de la rueda (en grados de la propia rueda) para un ángulo de cigüeñal
  wa(cd, rot) { return cd * 360 / rot; },
  gaps(cr) { return cr.gaps || Array.from({ length: cr.missing || 0 }, (_, i) => cr.teeth - 1 - i); },
  frame(ts) {
    const dt = this.last ? Math.min(0.1, (ts - this.last) / 1000) : 0; this.last = ts;
    if (View.cur === 'gen' && Gen.cfg) {
      const sp = $('#wSpeed').value, C = Gen.cfg.cycle, rpm = Live.rpm || 0;
      if (sp === 'slow') this.cd = (this.cd + dt * rpm * 6 / 40) % C;            // 1/40 de la velocidad real
      else if (sp === 'sync') { const lp = Live.cur(); if (lp) this.cd = ((Live.phase % lp.n) + lp.n) % lp.n * lp.cycle / lp.n % C; }
      this.draw();
    }
    requestAnimationFrame(t => this.frame(t));
  },
  draw() {
    const cv = $('#wCanvas'), S = this.S = Math.min(560, Math.max(280, (cv.parentElement.clientWidth || 560) - 32)), cfg = Gen.cfg;
    const ctx = sizeCanvas(cv, S, S), g = this.geo(), C = cfg.cycle;
    ctx.fillStyle = '#1c1f23'; ctx.fillRect(0, 0, S, S);
    const rad = d => d * Math.PI / 180;
    const scr = (phi, wa) => rad(-90 - (phi - wa));            // ángulo en pantalla de un punto de la rueda
    const sector = (r0, r1, a0, a1) => { ctx.beginPath(); ctx.arc(g.c, g.c, r1, a0, a1); ctx.arc(g.c, g.c, r0, a1, a0, true); ctx.closePath(); };
    // marcas fijas de grados de cigüeñal alrededor (0° = sensor, arriba)
    ctx.strokeStyle = '#2b333b'; ctx.lineWidth = 1;
    for (let k = 0; k < 72; k++) { const a = rad(-90 + k * 5), r = g.R1 + 6, L = k % 6 ? 4 : 9; ctx.beginPath(); ctx.moveTo(g.c + Math.cos(a) * r, g.c + Math.sin(a) * r); ctx.lineTo(g.c + Math.cos(a) * (r + L), g.c + Math.sin(a) * (r + L)); ctx.stroke(); }
    // rueda del cigüeñal
    const cr = cfg.crank, crCh = (cr.channels && cr.channels[0]) || 1, crCol = CH_COL[crCh - 1];
    let under = -1;
    if (cr.on) {
      const wa = this.wa(this.cd, cr.rot), pitch = 360 / cr.teeth, ph = cr.phase * 360 / cr.rot, gaps = new Set(this.gaps(cr));
      ctx.fillStyle = '#181c20'; ctx.beginPath(); ctx.arc(g.c, g.c, g.R0, 0, 7); ctx.fill();
      const rel = ((wa - ph) % 360 + 360) % 360; under = Math.floor(rel / pitch) % cr.teeth;
      for (let i = 0; i < cr.teeth; i++) {
        const p0 = ph + i * pitch, p1 = p0 + pitch * cr.duty / 100;
        sector(g.R0, g.R1, scr(p1, wa), scr(p0, wa));
        if (gaps.has(i)) { ctx.setLineDash([3, 3]); ctx.strokeStyle = '#3a4047'; ctx.stroke(); ctx.setLineDash([]); }
        else { ctx.fillStyle = i === under ? '#ffffff' : crCol; ctx.globalAlpha = i === under ? 1 : 0.85; ctx.fill(); ctx.globalAlpha = 1; }
      }
      for (const x of cr.extra || []) { sector(g.R0, g.R1, scr(ph + (x.start + x.width) * 360 / cr.rot, wa), scr(ph + x.start * 360 / cr.rot, wa)); ctx.fillStyle = crCol; ctx.fill(); }
      // tooth 1 marker
      const a1 = scr(ph + pitch * cr.duty / 200, wa); ctx.fillStyle = '#ebe8e3'; ctx.font = '600 11px Bahnschrift, Segoe UI, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('1', g.c + Math.cos(a1) * (g.R0 - 12), g.c + Math.sin(a1) * (g.R0 - 12) + 4);
    }
    // rueda de leva (gira a media vuelta por ciclo de 720°)
    const drawCam = (cam, rr0, rr1, chDef) => {
      if (!cam || !cam.on) return;
      const ch = (cam.channels && cam.channels[0]) || chDef, col = CH_COL[ch - 1], wa = this.wa(this.cd, C);
      Core.levaAltos(cam, C).forEach((p, i) => {
        const a0 = scr(p.start * 360 / C + p.width * 360 / C, wa), a1 = scr(p.start * 360 / C, wa);
        sector(rr0, rr1, a0, a1); ctx.fillStyle = col; ctx.globalAlpha = this.drag && this.drag.cam === cam && (cam.low || this.drag.i === i) ? 1 : 0.85; ctx.fill(); ctx.globalAlpha = 1;
      });
    };
    ctx.fillStyle = '#15181b'; ctx.beginPath(); ctx.arc(g.c, g.c, g.r0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#2c3137'; ctx.beginPath(); ctx.arc(g.c, g.c, g.r0, 0, 7); ctx.stroke();
    drawCam(cfg.cam, g.r0, g.r1, 2);
    drawCam(cfg.cam2, g.r0 - 22, g.r0 - 6, 3);
    // sensores arriba
    const tri = (r, col, lab) => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(g.c, g.c - r + 2); ctx.lineTo(g.c - 7, g.c - r - 11); ctx.lineTo(g.c + 7, g.c - r - 11); ctx.closePath(); ctx.fill();
      ctx.font = '11.5px Bahnschrift, Segoe UI, sans-serif'; ctx.fillStyle = '#a9adb3'; ctx.textAlign = 'left'; ctx.fillText(lab, g.c + 11, g.c - r - 3); };
    if (cr.on) tri(g.R1 + 18, '#ebe8e3', 'CKP');
    if (cfg.cam && cfg.cam.on) tri(g.r1 + 6, '#ebe8e3', 'CMP');
    // centro: lectura
    ctx.textAlign = 'center'; ctx.fillStyle = '#ebe8e3'; ctx.font = `600 ${Math.round(S * 0.05)}px Bahnschrift, Segoe UI, sans-serif`;
    ctx.fillText(Gen.res ? wheelOf({ n: Gen.res.n, d: Gen.res.d, cycle: C }) : '—', g.c, g.c - 4);
    ctx.font = `${Math.round(S * 0.032)}px Bahnschrift, Segoe UI, sans-serif`; ctx.fillStyle = '#a9adb3';
    ctx.fillText(`${fmt(this.cd, 0)}° de ${C}°${under >= 0 ? ' · diente ' + (under + 1) : ''}`, g.c, g.c + S * 0.05);
  },
  hit(e) {
    const cv = $('#wCanvas'), b = cv.getBoundingClientRect(), g = this.geo();
    const x = e.clientX - b.left - g.c, y = e.clientY - b.top - g.c, r = Math.hypot(x, y), a = Math.atan2(y, x) * 180 / Math.PI;
    return { r, a, g };
  },
  phiAt(a, wa) { return ((wa - a - 90) % 360 + 360) % 360; },   // inverso de scr()
  down(e) {
    if (!Gen.cfg) return;
    const { r, a, g } = this.hit(e), cfg = Gen.cfg, cr = cfg.crank, C = cfg.cycle;
    if (cr.on && r >= g.R0 - 8 && r <= g.R1 + 10) {
      const wa = this.wa(this.cd, cr.rot), pitch = 360 / cr.teeth, ph = cr.phase * 360 / cr.rot;
      const i = Math.floor((((this.phiAt(a, wa) - ph) % 360) + 360) % 360 / pitch) % cr.teeth;
      const gaps = new Set(this.gaps(cr)); gaps.has(i) ? gaps.delete(i) : gaps.add(i);
      if (gaps.size >= cr.teeth) return;
      if (cr.missing0 == null) cr.missing0 = cr.missing;
      cr.gaps = [...gaps].sort((x, y) => x - y); cr.missing = cr.gaps.length; Gen.mal = '';
      Gen.cambio(); return;
    }
    for (const [cam, rr0, rr1] of [[cfg.cam, g.r0, g.r1], [cfg.cam2, g.r0 - 22, g.r0 - 6]]) {
      if (!cam || !cam.on || r < rr0 - 8 || r > rr1 + 8) continue;
      const phi = this.phiAt(a, this.wa(this.cd, C)) * C / 360;
      const i = cam.pulses.findIndex(p => { const d = ((phi - p.start) % C + C) % C; return d <= p.width; });
      if (i >= 0) { this.drag = { cam, i, phi0: phi, s0: cam.pulses[i].start }; $('#wCanvas').setPointerCapture?.(e.pointerId); }
      return;
    }
  },
  move(e) {
    if (!this.drag) return;
    const { a } = this.hit(e), C = Gen.cfg.cycle, phi = this.phiAt(a, this.wa(this.cd, C)) * C / 360;
    let d = phi - this.drag.phi0; if (d > C / 2) d -= C; if (d < -C / 2) d += C;
    const p = this.drag.cam.pulses[this.drag.i];
    p.start = Gen.pega(this.drag.s0 + d); this.drag.cam.tocada = true;
    Gen.userN = null; Gen.compute();
  },
  changed() {
    if (Gen.res) $('#wInfo').textContent = `${Gen.res.n} pasos · ${fmt(Gen.cfg.cycle / Gen.res.n, 2)}° por paso`;
    if (this.live && Live.connected && Gen.res) { clearTimeout(this._t); this._t = setTimeout(() => this.push(), 250); }
  },
  async push() { await Ed.open({ ...Gen.pattern() }, { force: true, dirty: true }); View.show('gen'); await Live.sendPattern(); },
  async toDevice() {
    if (!Gen.res) return; if (!Live.connected) return Live.conecta(() => this.toDevice());
    await Ed.open({ ...Gen.pattern() }, { dirty: true }); View.show('gen');
    if (Ed.p.n !== Gen.res.n) return;           // canceló el aviso de cambios sin guardar
    this.live = true; Live.follow = true;
    await Live.sendPattern(); await Live.cmd('R ' + (Live.rpm || 800)); await Live.cmd('G'); Live.running = true; Live.ui();
    toast('El YC600 genera esta rueda. Los cambios que haga aquí se envían al instante.');
  },
};

/* ===================== captura (imagen / grabación) ===================== */
const { pct } = Captura;
const Cap = {
  src: null, traces: [], a: 0, b: 0, mode: 'idle', zoom: 1, scale: 1, sel: -1, drag: null, res: null, userN: null, gapsPerRev: 1,
  init() {
    $('#capImg').onclick = () => $('#capImgFile').click();
    $('#capRec').onclick = () => $('#capRecFile').click();
    $('#capImgFile').onchange = e => { const f = e.target.files[0]; if (f) this.loadImageFile(f); e.target.value = ''; };
    $('#capRecFile').onchange = e => { const f = [...e.target.files]; if (f.length) this.loadRecFile(f); e.target.value = ''; };
    $('#capZoom').oninput = e => { this.zoom = +e.target.value; this.layout(); };
    $('#capAddTrace').onclick = () => this.startAdd();
    $('#capRecCol').onchange = e => { if (e.target.value !== '') this.addRecTrace(+e.target.value); e.target.value = ''; e.target.classList.add('hidden'); };
    $('#capCycle').onchange = () => this.compute();
    $('#capSnap').onchange = () => { this.userN = null; this.compute(); };
    $('#capN').onchange = e => { this.userN = +e.target.value; this.compute(); };
    $('#capAutoGap').onclick = () => this.autoGap();
    $('#capAutoPulse').onclick = () => this.autoPulse();
    $('#capToEditor').onclick = () => this.toEditor();
    $('#capName').addEventListener('input', e => { const v = Core.toAscii(e.target.value).slice(0, 17); if (v !== e.target.value) e.target.value = v; });
    const cv = $('#capCanvas');
    cv.addEventListener('pointerdown', e => this.down(e));
    cv.addEventListener('pointermove', e => this.move(e));
    cv.addEventListener('pointerup', e => this.up(e));
    const stage = $('#capStage');
    stage.addEventListener('dragover', e => { e.preventDefault(); stage.classList.add('drag'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('drag'));
    stage.addEventListener('drop', e => {
      e.preventDefault(); stage.classList.remove('drag');
      const f = [...e.dataTransfer.files]; if (!f.length) return;
      if (f[0].type.startsWith('image/')) this.loadImageFile(f[0]); else this.loadRecFile(f);
    });
    document.addEventListener('paste', e => {
      if (View.cur !== 'cap') return;
      const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
      if (it) { e.preventDefault(); this.loadImageFile(it.getAsFile()); }
    });
    window.addEventListener('resize', () => View.cur === 'cap' && this.layout());
  },
  reset() { this.traces = []; this.sel = -1; this.res = null; this.userN = null; this.mode = 'idle'; },
  loadImageFile(f) {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));   // fotos de teléfono: con esto sobra
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
      this.reset();
      this.src = { kind: 'image', img, w: c.width, h: c.height, pix: x.getImageData(0, 0, c.width, c.height).data, name: f.name || 'captura' };
      this.a = 0; this.b = c.width;
      $('#capDrop').classList.add('hidden');
      $('#capRecCol').classList.add('hidden');
      $('#capAddTrace').disabled = false;
      this.src.im = { data: this.src.pix, width: c.width, height: c.height };
      this.renderTraces(); this.layout(); URL.revokeObjectURL(img.src);
      // las señales se buscan solas; si no aparecen, se marcan a mano
      const l = Captura.leerImagen(this.src.im).sort((a, b) => (a.role < b.role ? -1 : 1));
      if (!l.length) {
        const q = Captura.buscarRueda(this.src.im);
        if (q && q.puntos > 0.72 && q.posiciones <= 120) {
          const g = Core.generate({ cycle: 360, crank: { on: true, teeth: q.posiciones, missing: 0, gaps: q.huecos, rot: 360, duty: 50, phase: 0, channels: [1, 4] }, cam: { on: false, pulses: [], channels: [2, 5] } }), p = { zh: '', n: g.n, d: g.d, freq: 10, volt: 1.25, cycle: 360 }; p.en = Core.wheelLabel(p).label;
          dialog('Parece una rueda fónica', h('div', {}, h('p', {}, `Se cuentan ${q.posiciones - q.huecos.length} dientes y ${q.huecos.length} faltantes: ${p.en}.`), h('p', { class: 'small muted' }, 'Cuente los dientes en la rueda antes de usarla. Una foto no dice hacia dónde gira.')), [{ label: 'Marcar señales a mano', value: false }, { label: 'Abrir en el editor', value: true, pri: true }]).then(ok => { if (ok) Ed.open(p, { dirty: true }); });
        }
        this.startAdd(); return this.hint('No se reconocieron señales. Arrastre un rectángulo alrededor de una, de la parte alta a la baja.'); }
      l.forEach(s => { const cam = s.role !== 'ckp'; this.newTrace({ ...s.box, color: s.color, sig: s.sig, bits: s.bits, flat: s.flat, cuad: s.cuad, role: cam ? 'cam' : 'crank', name: cam ? 'Leva' : 'Cigüeñal', chs: cam ? [2, 5] : [1, 4] }); }); this.traces.forEach(t => this.salidas(t));
      this.renderTraces(); this.compute(); const ok = this.autoCycle();
      this.hint(Captura.finura(l) < (ok ? 8 : 10) ? 'Los dientes se ven muy juntos y el hueco se puede contar mal: haga zoom en el osciloscopio hasta ver dos o tres vueltas, o use el archivo.' : ok ? 'Se encontraron las señales y el ciclo. Revise que el recuadro de cada una sea el correcto.' : 'Se encontraron señales, pero no dónde se repite el ciclo: arrastre las líneas 0° y fin.');
    };
    img.onerror = () => toast('No se pudo abrir la imagen', 'bad');
    img.src = URL.createObjectURL(f);
  },
  async loadRecFile(f) {
    f = [].concat(f); this.hint('Leyendo la grabación…'); await new Promise(r => setTimeout(r, 30));
    try {
      const cols = await Captura.readFile(f);
      this.reset();
      const len = cols[0].vals.length;
      cols.forEach(c => { c.lo = pct(c.vals.length > 200000 ? c.vals.filter((_, i) => i % 7 === 0) : c.vals, 0.01); c.hi = pct(c.vals.length > 200000 ? c.vals.filter((_, i) => i % 7 === 0) : c.vals, 0.99); });
      this.src = { kind: 'rec', cols, len, dt: cols.dt, name: f[0].name };
      this.a = 0; this.b = len;
      $('#capDrop').classList.add('hidden');
      $('#capAddTrace').disabled = false;
      this.renderTraces(); this.layout();
      toast(`${cols.length} señal(es) y ${len.toLocaleString('es-CR')} muestras cargadas`);
      // el cigüeñal es la señal con más flancos; las que no se mueven se dejan fuera
      const vivas = Captura.elige(cols.map((c, i) => ({ i, name: c.name, ...Captura.binarize(Captura.normalize(c.vals)) })));
      vivas.sort((a, b) => a.role < b.role ? -1 : 1).slice(0, 3).forEach(x => this.addRecTrace(x.i, x.role === 'ckp' ? 'crank' : 'cam'));
      if (!vivas.length) return this.hint('Ninguna señal del archivo tiene altos y bajos.');
      this.autoCycle();
      this.hint((cols.nota ? cols.nota + ' ' : '') + (cols.length > 3 ? 'Se tomaron las que parecen de cigüeñal y leva. Puede quitarlas o agregar otra.' : 'Revise cuál es cada señal y el ciclo (paso 2).'));
    } catch (e) { this.hint('No se pudo leer: ' + e.message); toast('No se pudo leer la grabación: ' + e.message, 'bad', 7000); }
  },
  hint(t) { $('#capHint').textContent = t; },
  startAdd() {
    if (!this.src) return;
    if (this.src.kind === 'image') {
      this.mode = 'rect';
      this.hint('Arrastre un rectángulo alrededor de UNA señal (por ejemplo la del cigüeñal). Incluya la parte alta y la baja.');
      $('#capCanvas').style.cursor = 'crosshair';
    } else {
      const s = $('#capRecCol'); s.innerHTML = '';
      s.append(h('option', { value: '' }, 'Elija la columna…'));
      this.src.cols.forEach((c, i) => s.append(h('option', { value: i }, c.name)));
      s.classList.remove('hidden'); s.focus();
      this.hint('Elija qué columna de la grabación quiere convertir.');
    }
  },
  // ---- geometría ----
  layout() {
    const cv = $('#capCanvas'), sc = $('#capScroll');
    if (!this.src) { sizeCanvas(cv, 10, 10); return; }
    const avail = sc.clientWidth - 2;
    if (this.src.kind === 'image') {
      const fit = Math.min(2, avail / this.src.w);
      this.scale = fit * this.zoom;
      this.W = Math.round(this.src.w * this.scale); this.H = Math.round(this.src.h * this.scale);
    } else {
      this.W = Math.round(avail * this.zoom); this.laneH = 90; this.H = 24 + this.src.cols.length * this.laneH;
      this.scale = this.W / this.src.len;
    }
    sizeCanvas(cv, this.W, this.H);
    this.draw();
  },
  X(xd) { return xd * this.scale; },
  Xd(px) { return px / this.scale; },
  pos(e) { const r = $('#capCanvas').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; },
  draw() {
    const cv = $('#capCanvas'), ctx = cv.getContext('2d'), W = this.W, H = this.H, s = this.src;
    if (!s) return;
    ctx.clearRect(0, 0, W, H);
    if (s.kind === 'image') {
      ctx.imageSmoothingEnabled = this.scale < 1.5;
      ctx.drawImage(s.img, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#0a0d11'; ctx.fillRect(0, 0, W, H);
      s.cols.forEach((c, i) => {
        const y0 = 24 + i * this.laneH, lh = this.laneH, span = (c.hi - c.lo) || 1;
        ctx.fillStyle = '#1a2029'; ctx.fillRect(0, y0 + lh - 1, W, 1);
        ctx.fillStyle = '#9aa6b6'; ctx.font = '12px Segoe UI, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(c.name, 6, y0 + 14);
        ctx.strokeStyle = '#8fa3bd'; ctx.lineWidth = 1; ctx.beginPath();
        const n = c.vals.length, per = n / W;
        for (let x = 0; x < W; x++) {
          const i0 = Math.floor(x * per), i1 = Math.max(i0 + 1, Math.floor((x + 1) * per));
          let mn = Infinity, mx = -Infinity;
          for (let k = i0; k < i1 && k < n; k++) { const v = c.vals[k]; if (v < mn) mn = v; if (v > mx) mx = v; }
          const Y = v => y0 + lh - 8 - ((v - c.lo) / span) * (lh - 24);
          ctx.moveTo(x + 0.5, Y(mn)); ctx.lineTo(x + 0.5, Y(mx) - 0.5);
        }
        ctx.stroke();
      });
    }
    // trazos
    this.traces.forEach((t, i) => {
      const col = CH_COL[(t.chs[0] || 1) - 1];
      let y0, y1;
      if (s.kind === 'image') { y0 = t.y0 * this.scale; y1 = t.y1 * this.scale; }
      else { y0 = 24 + t.col * this.laneH + 4; y1 = y0 + this.laneH - 12; }
      const x0 = this.X(t.x0), x1 = this.X(t.x1);
      ctx.strokeStyle = col; ctx.lineWidth = i === this.sel ? 2 : 1.2; ctx.setLineDash(i === this.sel ? [] : [5, 3]);
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0); ctx.setLineDash([]);
      // señal digitalizada
      if (t.bits) {
        ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.globalAlpha = 0.95; ctx.beginPath();
        const yh = y0 + 3, yl = y1 - 3, n = t.bits.length;
        let prev = null;
        const stepPx = Math.max(1, Math.floor(n / Math.max(1, x1 - x0)));
        for (let k = 0; k < n; k += stepPx) {
          const x = this.X(t.x0 + k), y = t.bits[k] ? yh : yl;
          if (prev === null) ctx.moveTo(x, y); else if (y !== prev) { ctx.lineTo(x, prev); ctx.lineTo(x, y); }
          prev = y;
        }
        ctx.lineTo(x1, prev); ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.font = '600 11px Segoe UI, sans-serif';
      const tag = `${t.name} → ${t.chs.map(CH_NAME).join('+') || 'sin canal'}`;
      const tw = ctx.measureText(tag).width + 10;
      ctx.fillStyle = col; ctx.fillRect(x0, y0 - 16 < 0 ? y1 : y0 - 16, tw, 16);
      ctx.fillStyle = '#111'; ctx.textAlign = 'left'; ctx.fillText(tag, x0 + 5, (y0 - 16 < 0 ? y1 : y0 - 16) + 12);
    });
    // marcadores de ciclo
    if (this.traces.length) {
      const xa = this.X(this.a), xb = this.X(this.b);
      ctx.fillStyle = '#000000a0'; ctx.fillRect(0, 0, xa, H); ctx.fillRect(xb, 0, W - xb, H);
      const C = +$('#capCycle').value;
      [[xa, '#3ccf7a', '0°'], [xb, '#ff5d5d', C + '°']].forEach(([x, c, l]) => {
        ctx.fillStyle = c; ctx.fillRect(Math.round(x) - 1, 0, 2, H);
        ctx.font = '700 12px Segoe UI, sans-serif'; const tw = ctx.measureText(l).width + 12;
        ctx.fillRect(clamp(x - tw / 2, 0, W - tw), 0, tw, 18);
        ctx.fillStyle = '#111'; ctx.textAlign = 'center'; ctx.fillText(l, clamp(x, tw / 2, W - tw / 2), 13);
      });
    }
    if (this.drag?.kind === 'rect') {
      const r = this.drag;
      ctx.strokeStyle = '#ffb020'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
      ctx.strokeRect(Math.min(r.x0, r.x1), Math.min(r.y0, r.y1), Math.abs(r.x1 - r.x0), Math.abs(r.y1 - r.y0)); ctx.setLineDash([]);
    }
  },
  // ---- ratón ----
  nearMarker(px) {
    if (!this.traces.length) return null;
    if (Math.abs(px - this.X(this.a)) < 8) return 'a';
    if (Math.abs(px - this.X(this.b)) < 8) return 'b';
    return null;
  },
  down(e) {
    if (!this.src) return;
    const p = this.pos(e);
    $('#capCanvas').setPointerCapture(e.pointerId);
    if (this.mode === 'pick') { this.pickColor(p); return; }
    const m = this.nearMarker(p.x);
    if (m && this.mode !== 'rect') { this.drag = { kind: 'marker', m }; return; }
    if (this.mode === 'rect') { this.drag = { kind: 'rect', x0: p.x, y0: p.y, x1: p.x, y1: p.y }; return; }
    // seleccionar trazo
    const i = this.traces.findIndex(t => {
      const x0 = this.X(t.x0), x1 = this.X(t.x1);
      const [y0, y1] = this.src.kind === 'image' ? [t.y0 * this.scale, t.y1 * this.scale] : [24 + t.col * this.laneH, 24 + (t.col + 1) * this.laneH];
      return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    });
    if (i >= 0) { this.sel = i; this.renderTraces(); this.draw(); }
  },
  move(e) {
    if (!this.src) return;
    const p = this.pos(e), cv = $('#capCanvas');
    if (!this.drag) {
      cv.style.cursor = this.mode === 'rect' || this.mode === 'pick' ? 'crosshair' : this.nearMarker(p.x) ? 'ew-resize' : 'default';
      return;
    }
    if (this.drag.kind === 'marker') {
      const xd = clamp(this.Xd(p.x), 0, this.src.kind === 'image' ? this.src.w : this.src.len);
      if (this.drag.m === 'a') this.a = Math.min(xd, this.b - 2); else this.b = Math.max(xd, this.a + 2);
      this.compute(true);
    } else if (this.drag.kind === 'rect') { this.drag.x1 = p.x; this.drag.y1 = p.y; this.draw(); }
  },
  up() {
    const d = this.drag; this.drag = null;
    if (!d) return;
    if (d.kind === 'rect') {
      const x0 = Math.round(this.Xd(Math.min(d.x0, d.x1))), x1 = Math.round(this.Xd(Math.max(d.x0, d.x1)));
      const y0 = Math.round(Math.min(d.y0, d.y1) / this.scale), y1 = Math.round(Math.max(d.y0, d.y1) / this.scale);
      if (x1 - x0 < 20 || y1 - y0 < 6) { this.draw(); toast('Rectángulo muy pequeño: encierre la señal completa.', 'warn'); return; }
      this.mode = 'idle'; $('#capCanvas').style.cursor = 'default';
      this.addImageTrace({ x0: clamp(x0, 0, this.src.w - 1), x1: clamp(x1, 1, this.src.w), y0: clamp(y0, 0, this.src.h - 1), y1: clamp(y1, 1, this.src.h) });
    }
    if (d.kind === 'marker') this.compute();
  },
  // ---- trazos ----
  // por dónde sale cada señal: si la forma dice qué sensor es, solo por esas salidas; si no, por las dos
  salidas(t) { const b = t.role === 'crank' ? 1 : this.traces.filter(x => x.role === 'cam').indexOf(t) > 0 ? 3 : 2, s = Captura.sensor(t); t.chs = s === 'hall' ? [b] : s === 'vr' ? [b + 3] : [b, b + 3]; },
  newTrace(extra) {
    const role = this.traces.some(t => t.role === 'crank') ? 'cam' : 'crank';
    const t = { id: uid(), name: role === 'crank' ? 'Cigüeñal' : 'Leva', role, chs: role === 'crank' ? [1, 4] : [2, 5], thr: 0.5, inv: false, tol: 70, ...extra };
    if (role === 'cam' && this.traces.filter(x => x.role === 'cam').length) t.chs = [3, 6];
    this.traces.push(t); this.sel = this.traces.length - 1;
    if (this.traces.length === 1) { this.a = t.x0; this.b = t.x1; }
    return t;
  },
  addImageTrace(r) {
    const t = this.newTrace({ ...r });
    this.autoColor(t); this.extract(t); this.binarize(t);
    this.renderTraces(); this.compute();
    this.hint(this.traces.length === 1 ? 'Listo. Si hay señal de leva, use “+ Marcar una señal” otra vez. Luego ajuste el ciclo (paso 2).' : 'Ajuste el ciclo (paso 2) y revise el resultado (paso 3).');
  },
  addRecTrace(col, role) {
    const c = this.src.cols[col];
    const t = this.newTrace({ col, x0: 0, x1: this.src.len, ...(role ? { role, name: role === 'crank' ? 'Cigüeñal' : 'Leva', chs: role === 'crank' ? [1, 4] : [2, 5] } : {}) });
    if (c.name !== t.name) t.name += ` (${c.name})`;
    const span = (c.hi - c.lo) || 1;
    t.sig = Float32Array.from(c.vals, v => (v - c.lo) / span);
    this.binarize(t); this.salidas(t); this.renderTraces(); this.compute();
  },
  autoColor(t) { t.color = Captura.lineColor(this.src.im, t); },
  extract(t) { const e = Captura.extract(this.src.im, t, t.color, t.tol); t.sig = e.sig; t.coverage = e.seen; },
  binarize(t) { Object.assign(t, Captura.binarize(t.sig, t)); },
  // flancos en coordenadas del dominio (x = índice de columna/muestra donde cambia)
  rises(t) { return Captura.rises(t.bits, t.x0); },
  marcas(t, pulses, C) { const f = Captura.flancos(t).fin; return pulses.map(p => (f ? p.fall % C : p.rise)).sort((a, b) => a - b); },
  // los grados se cuentan con los dientes del cigüeñal cuando se puede; si no, por tiempo
  regla(C) {
    const ck = this.traces.find(t => t.role === 'crank' && !t.flat && t.bits); if (!ck) return null;
    const r = this._regla; if (r && r.bits === ck.bits && r.a === this.a && r.b === this.b && r.C === C) return r.f;
    const f = Captura.mapa(Captura.flancos(ck).r, this.a, this.b, C); this._regla = { bits: ck.bits, a: this.a, b: this.b, C, f }; return f;
  },
  pulsesDeg(t, C) { return Captura.pulsesDeg(t.bits, t.x0, this.a, this.b, C, this.regla(C)); },
  pickColor(p) {
    const t = this.traces[this.sel]; if (!t) return;
    const x = Math.floor(p.x / this.scale), y = Math.floor(p.y / this.scale), o = (y * this.src.w + x) * 4, P = this.src.pix;
    t.color = [P[o], P[o + 1], P[o + 2]];
    this.mode = 'idle'; $('#capCanvas').style.cursor = 'default';
    this.extract(t); this.binarize(t); this.salidas(t); this.renderTraces(); this.compute();
    this.hint('Color de la señal actualizado.');
  },
  renderTraces() {
    const box = $('#capTraces'); box.innerHTML = '';
    this.traces.forEach((t, i) => {
      const chips = h('div', { class: 'row', style: 'gap:4px' }, [1, 2, 3, 4, 5, 6].map(ch => {
        const on = t.chs.includes(ch);
        return h('label', { class: 'chbox' + (on ? ' on' : ''), style: `color:${CH_COL[ch - 1]}`, title: CH_DESC(ch), onclick: e => {
          e.preventDefault(); t.chs = on ? t.chs.filter(c => c !== ch) : [...t.chs, ch].sort(); this.renderTraces(); this.compute();
        } }, h('span', { class: 'dot' }), CH_NAME(ch));
      }));
      const role = h('select', { onchange: e => { t.role = e.target.value; this.salidas(t); this.renderTraces(); this.compute(); } },
        h('option', { value: 'crank', selected: t.role === 'crank' }, 'Cigüeñal / NE'), h('option', { value: 'cam', selected: t.role === 'cam' }, 'Leva / G'));
      const thr = h('input', { type: 'range', min: 0.1, max: 0.9, step: 0.01, value: t.thr, style: 'flex:1', oninput: e => { t.thr = +e.target.value; this.binarize(t); this.compute(true); }, onchange: () => this.renderTraces() });
      const inv = h('label', { class: 'row small', style: 'gap:4px' }, h('input', { type: 'checkbox', checked: t.inv, onchange: e => { t.inv = e.target.checked; this.binarize(t); this.renderTraces(); this.compute(); } }), 'Invertir');
      const extras = [];
      if (this.src.kind === 'image') {
        extras.push(h('div', { class: 'row', style: 'gap:6px' },
          h('button', { class: 'btn sm' + (this.mode === 'pick' && this.sel === i ? ' on' : ''), title: 'Haga clic sobre la línea de la señal en la imagen', onclick: () => { this.sel = i; this.mode = 'pick'; this.hint('Haga clic exactamente sobre la línea de la señal.'); this.renderTraces(); } }, 'Elegir color'),
          h('span', { class: 'small muted' }, 'Tolerancia'),
          h('input', { type: 'range', min: 20, max: 160, value: t.tol, style: 'flex:1', onchange: e => { t.tol = +e.target.value; this.extract(t); this.binarize(t); this.renderTraces(); this.compute(); } })));
      }
      const C = +$('#capCycle').value;
      const pulses = this.pulsesDeg(t, C);
      let info = t.flat ? '<span style="color:var(--bad)">No se ve una señal con altos y bajos: elija otro color o agrande el rectángulo.</span>' : `<b>${pulses.length}</b> pulso${pulses.length === 1 ? '' : 's'} dentro del ciclo`;
      if (!t.flat && t.role === 'crank' && pulses.length >= 6) {
        const w = Core.detectWheel(this.marcas(t, pulses, C), C);
        if (w) info += w.missing ? ` · rueda <b>${fmt(w.perRev, 1)}-${fmt(w.missingPerRev, 1)}</b> detectada` : ` · <b>${fmt(w.positions, 0)}</b> dientes iguales en ${C}°`;
      }
      const card = h('div', { class: 'trace' + (i === this.sel ? ' sel' : ''), onclick: () => { if (this.sel !== i) { this.sel = i; this.renderTraces(); this.draw(); } } },
        h('div', { class: 'hd' },
          h('span', { class: 'sw', style: `background:${t.color ? `rgb(${t.color})` : CH_COL[(t.chs[0] || 1) - 1]}` }),
          h('input', { type: 'text', value: t.name, oninput: e => { t.name = e.target.value; this.draw(); } }),
          h('button', { class: 'btn ic danger', title: 'Quitar', onclick: e => { e.stopPropagation(); this.traces.splice(i, 1); this.sel = Math.min(this.sel, this.traces.length - 1); this.renderTraces(); this.compute(); } }, '✕')),
        h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'small muted' }, 'Es'), role),
        chips,
        h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'small muted' }, 'Umbral'), thr, inv),
        ...extras);
      const infoEl = h('div', { class: 'info' }); infoEl.innerHTML = info; card.append(infoEl);
      box.append(card);
    });
    const has = this.traces.length > 0;
    $('#capAutoGap').disabled = !this.traces.some(t => t.role === 'crank');
    $('#capAutoPulse').disabled = !this.traces.some(t => t.role === 'cam');
    $('#capToEditor').disabled = !has;
  },
  // Busca dónde se repite el ciclo con todas las señales (lo mismo que hace la web).
  autoCycle() {
    const ck = this.traces.find(t => t.role === 'crank' && !t.flat), cams = this.traces.filter(t => t !== ck && !t.flat), c = Captura.findCycle(ck, cams);
    if (!c || c.sure === false) return false;
    this.a = c.a; this.b = c.b; $('#capCycle').value = c.C; this.userN = null; this.compute();
    $('#capCycleInfo').textContent = c.how; return true;
  },
  autoGap() {
    if (this.autoCycle()) return;
    const t = this.traces.find(x => x.role === 'crank'); if (!t) return;
    const C = +$('#capCycle').value, need = Math.round(C / 360) * this.gapsPerRev;
    const r = this.rises(t);
    if (r.length < 6) return toast('Muy pocos dientes visibles.', 'warn');
    const iv = r.slice(1).map((x, i) => x - r[i]);
    const m = [...iv].sort((a, b) => a - b)[Math.floor(iv.length * 0.35)];
    const gaps = iv.map((v, i) => (v > 1.5 * m ? i : -1)).filter(i => i >= 0);
    if (gaps.length < need + 1) {
      toast(`Se necesitan ${need + 1} huecos visibles para encerrar ${C}° y hay ${gaps.length}. Arrastre los marcadores a mano, o capture más tiempo.`, 'warn', 6000);
      return;
    }
    this.a = r[gaps[0] + 1]; this.b = r[gaps[need] + 1];
    this.userN = null; this.compute();
    $('#capCycleInfo').textContent = `Ciclo desde el primer diente después del hueco (${need} hueco${need > 1 ? 's' : ''} por ciclo).`;
  },
  autoPulse() {
    const t = this.traces.find(x => x.role === 'cam'); if (!t) return;
    const r = this.rises(t);
    if (r.length < 2) return toast('Se necesitan dos pulsos de leva visibles para medir un ciclo.', 'warn', 5000);
    this.a = r[0] - 0.5; this.b = r[1] - 0.5;
    this.userN = null; this.compute();
    $('#capCycleInfo').textContent = 'Ciclo medido entre dos subidas consecutivas de la leva (la leva queda en 0°).';
  },
  compute(fast) {
    if (!this.src) return;
    const C = +$('#capCycle').value;
    const tr = this.traces.filter(t => t.bits && !t.flat).map(t => ({ t, pulses: this.pulsesDeg(t, C) })).filter(x => x.pulses.length);
    if (!fast) this.renderTraces();
    this.draw();
    const info = $('#capResInfo'), nSel = $('#capN');
    if (!tr.length || this.b - this.a < 4) { this.res = null; info.textContent = ''; nSel.innerHTML = ''; drawPreview($('#capPrev'), { n: 2, d: [0, 0], cycle: C }); return; }
    const crank = tr.find(x => x.t.role === 'crank');
    let wheel = null, ideal = null;
    if (crank && crank.pulses.length >= 6) wheel = Core.detectWheel(this.marcas(crank.t, crank.pulses, C), C);
    const snap = $('#capSnap').checked && wheel && wheel.positions * 2 <= Core.MAX_STEPS;
    let options = [];
    if (snap) {
      ideal = Core.idealWheel(crank.pulses, C, wheel, crank.t.cuad, Captura.flancos(crank.t).fin);
      for (let k = Math.floor(Core.MAX_STEPS / wheel.positions); k >= 2; k--) {
        const N = wheel.positions * k;
        const others = tr.filter(x => x !== crank || wheel.extra);
        if (!others.every(x => Core.quantOK(x.pulses, N, C))) continue;
        const err = Math.max(0, ...others.map(x => Core.edgeError(x.pulses, N, C)));
        options.push({ N, err });
      }
    } else {
      options = Core.candidates(tr.map(x => ({ pulses: x.pulses, exact: false })), C).map(o => ({ N: o.N, err: o.err }));
    }
    if (!options.length) { this.res = null; info.innerHTML = '<span style="color:var(--bad)">No cabe en 240 pasos con esta resolución. Pruebe sin “ajustar rueda” o con ciclo de 360°.</span>'; return; }
    let pick = options.find(o => o.N === this.userN);
    if (!pick) pick = options.reduce((b, o) => (o.err + 0.0015 * o.N * (C / 720) < b.err + 0.0015 * b.N * (C / 720) ? o : b), options[0]);
    const N = pick.N;
    const traces = tr.map(x => ({ channels: x.t.chs, pulses: snap && x === crank ? Core.wheelFromIdeal(ideal, wheel.positions, N, C) : x.pulses }));
    const d = Core.rasterize(traces, N, C);
    this.res = { n: N, d, cycle: C };
    nSel.innerHTML = '';
    const shown = [...options].sort((a, b) => b.N - a.N).filter((o, i, arr) => o.N === N || i < 30 || o.err < 0.01);
    for (const o of shown) nSel.append(h('option', { value: o.N }, `${o.N} pasos (${fmt(C / o.N, 2)}°/paso) · error ${fmt(o.err, 2)}°`));
    nSel.value = N;
    let txt = `<span class="kv">${N}</span> pasos · <span class="kv">${fmt(C / N, 2)}°</span> por paso · error máx. <span class="kv">${fmt(pick.err, 2)}°</span>`;
    if (wheel && wheel.missing) txt += `<br>Cigüeñal: rueda <b style="color:var(--ok)">${fmt(wheel.perRev, 1)}-${fmt(wheel.missingPerRev, 1)}</b>${snap ? ' (dientes igualados)' : ''}`;
    else if (wheel && wheel.extra) txt += `<br>Cigüeñal: rueda <b style="color:var(--ok)">${wheel.perRev}+${wheel.extra.length * 360 / C}</b>${snap ? ' (dientes igualados)' : ''}`;
    else if (wheel) txt += `<br>Cigüeñal: ${wheel.positions} dientes iguales en ${C}°${snap ? ' (igualados)' : ''}`;
    const rpm = Captura.rpmOf(this.a, this.b, C, this.src.dt);
    if (rpm > 20 && rpm < 20000) txt += `<br>La grabación se hizo a unas <b>${Math.round(rpm / 10) * 10} rpm</b>`;
    info.innerHTML = txt;
    drawPreview($('#capPrev'), this.res, { laneH: 34 });
  },
  toEditor() {
    if (!this.res) return toast('Todavía no hay un resultado válido.', 'warn');
    const name = $('#capName').value.trim() || Core.toAscii((this.src.name || 'CAPTURA').replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ')).trim().slice(0, 17).toUpperCase();
    Ed.open({ zh: '', en: name, n: this.res.n, d: this.res.d, freq: 10, volt: 1.25, cycle: this.res.cycle }, { dirty: true });
  },
};

/* ===================== equipo (USB / Web Serial) ===================== */
const Dev = {
  port: null, reader: null, writer: null, buf: [], connected: false, busy: false, stop: false,
  queue: store.get(LS.queue, []).map(q => ({ ...q, status: 'pend', msg: '' })),
  sent: store.get(LS.sent, {}),
  init() {
    if (!('serial' in navigator)) {
      $('#dNote').className = 'note bad';
      $('#dNote').innerHTML = 'Este navegador no permite acceder al USB. Abra este archivo con <b>Google Chrome</b> o <b>Microsoft Edge</b>. Mientras tanto puede crear patrones y descargarlos como .yc para el programa original.';
    }
    $('#dSend').onclick = () => (this.busy ? (this.stop = true) : this.sendAll());
    $('#dClear').onclick = () => { if (this.busy) return; this.queue = []; this.persist(); this.render(); };
    $('#dAddCur').onclick = () => { if (Ed.p && Ed.validate()) this.askQueue(clonePat(Ed.p)); };
    $('#dLogClr').onclick = () => ($('#dLog').textContent = '');
    $('#dLogCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#dLog').textContent); toast('Registro copiado. Péguelo en el chat.'); } catch { toast('No se pudo copiar; seleccione el texto a mano.', 'warn'); } };
    this.render();
  },
  log(s) { const el = $('#dLog'); el.textContent += `[${new Date().toLocaleTimeString('es-CR')}] ${s}\n`; el.scrollTop = el.scrollHeight; },
  hex(a, max = 40) { const s = a.slice(0, max).map(b => b.toString(16).padStart(2, '0')).join(' '); return a.length > max ? `${s} … ${a.slice(-4).map(b => b.toString(16).padStart(2, '0')).join(' ')} (${a.length} bytes)` : s; },
  persist() { store.set(LS.queue, this.queue.map(({ status, msg, ...q }) => q)); },
  pill() {
    Link.ui();
    const n = this.queue.filter(q => q.status !== 'ok').length;
    $('#qBadge').textContent = n; $('#qBadge').classList.toggle('hidden', !n);
  },
  suggestSlot() {
    const used = new Set([...Object.keys(this.sent).map(Number), ...this.queue.map(q => q.slot)]);
    const hi = Math.max(0, ...used);
    if (hi && hi < 99) return hi + 1;
    for (let s = 80; s <= 99; s++) if (!used.has(s)) return s;
    return 99;
  },
  async askQueue(p) {
    const inp = h('input', { type: 'number', min: 1, max: 99, value: this.suggestSlot() });
    const body = h('div', {},
      h('p', {}, `¿En qué posición del YC600 guardar “${patName(p)}”?`),
      h('div', { class: 'row' }, 'Posición (1–99):', inp),
      h('p', { class: 'small muted' }, 'La posición es el número de la lista en la pantalla del equipo. Si ya hay un patrón ahí, se reemplaza. Las de fábrica suelen ocupar las primeras posiciones: use una libre.'));
    const r = await dialog('Agregar a la cola de envío', body, [{ label: 'Cancelar', value: false }, { label: 'Agregar', value: true, pri: true }]);
    if (!r) return;
    const slot = clamp(parseInt(inp.value, 10) || 1, 1, 99);
    this.queue = this.queue.filter(q => q.slot !== slot);
    this.queue.push({ id: uid(), slot, p: clonePat(p), status: 'pend', msg: '' });
    this.queue.sort((a, b) => a.slot - b.slot);
    this.persist(); this.render();
    toast(`“${patName(p)}” agregado a la cola para un YC600 con firmware de fábrica (posición ${slot}). Se envía al conectarlo.`);
  },
  render() {
    const tb = $('#dQueue'); tb.innerHTML = '';
    for (const q of this.queue) {
      const st = { pend: ['Pendiente', ''], run: ['Enviando…', 'run'], ok: ['Guardado', 'ok'], bad: ['Error', 'bad'] }[q.status];
      tb.append(h('tr', {},
        h('td', {}, h('input', { type: 'number', min: 1, max: 99, value: q.slot, disabled: this.busy, onchange: e => { q.slot = clamp(parseInt(e.target.value, 10) || 1, 1, 99); this.persist(); this.render(); } })),
        h('td', {}, patName(q.p)),
        h('td', { class: 'muted' }, q.p.n),
        h('td', {}, h('span', { class: 'st ' + st[1], title: q.msg || '' }, st[0])),
        h('td', {}, h('button', { class: 'btn ic danger', disabled: this.busy, onclick: () => { this.queue = this.queue.filter(x => x !== q); this.persist(); this.render(); } }, '✕'))));
    }
    $('#dQEmpty').classList.toggle('hidden', !!this.queue.length);
    const slots = $('#dSlots'); slots.innerHTML = '';
    for (let s = 1; s <= 99; s++) {
      const q = this.queue.find(x => x.slot === s), k = this.sent[s];
      slots.append(h('div', { class: 'slot' + (q ? ' q' : ''), title: k ? `Enviado ${new Date(k.t).toLocaleString('es-CR')}` : '' }, h('b', {}, String(s).padStart(2, '0')), h('span', { class: q || k ? '' : 'muted' }, q ? patName(q.p) : k ? k.name : '—')));
    }
    $('#dSend').disabled = !this.connected || !this.queue.length;
    $('#dSend').textContent = this.busy ? 'Detener' : 'Enviar al equipo';
    if (this.busy) $('#dSend').disabled = false;
    this.pill();
  },
  attach() { this.port = Link.port; this.writer = Link.writer; this.buf = []; this.connected = true; this.log('YC600 con firmware de fábrica conectado.'); this.render(); },
  detach() { this.connected = false; this.busy = false; this.port = null; this.writer = null; this.render(); },
  async xfer(bytes, timeout) {
    this.buf = [];
    await this.writer.write(new Uint8Array(bytes));
    this.log('→ ' + this.hex(bytes));
    const t0 = performance.now();
    while (performance.now() - t0 < timeout) {
      await sleep(15);
      const r = Core.parseReply(this.buf);
      if (r) { this.log('← ' + this.hex(this.buf) + `  (${r.kind})`); return r; }
    }
    if (this.buf.length) this.log('← ' + this.hex(this.buf) + '  (incompleto)');
    return null;
  },
  async disconnect() { await Link.disconnect(); },
  async sendAll() {
    if (!this.connected || this.busy) return;
    this.busy = true; this.stop = false; this.render();
    let ok = 0, bad = 0;
    for (const q of this.queue) {
      if (q.status === 'ok') continue;
      if (this.stop) break;
      q.status = 'run'; this.render();
      let frame;
      try { frame = Core.buildDownloadFrame(q.p, q.slot, glyphsFor(q.p)); } catch (e) { q.status = 'bad'; q.msg = e.message; bad++; continue; }
      this.log(`Enviando “${patName(q.p)}” a la posición ${q.slot}…`);
      let done = false;
      for (let attempt = 1; attempt <= 3 && !done && !this.stop; attempt++) {
        const r = await this.xfer(frame, 2000);
        if (r && r.kind === 'saved') done = true;
        else if (r && r.kind === 'hello') { this.log('  el equipo respondió como saludo, no como guardado'); }
        else { this.log(`  intento ${attempt}: ${r ? (r.kind === 'rejected' ? 'el equipo rechazó la trama' : r.kind) : 'sin respuesta'}`); await sleep(400); }
      }
      if (done) { q.status = 'ok'; ok++; this.sent[q.slot] = { name: patName(q.p), n: q.p.n, t: Date.now() }; store.set(LS.sent, this.sent); }
      else { q.status = 'bad'; q.msg = 'Sin confirmación tras 3 intentos'; bad++; }
      this.render();
      await sleep(150);
    }
    this.busy = false;
    this.queue = this.queue.filter(q => q.status !== 'ok').concat(this.queue.filter(q => q.status === 'ok'));
    this.persist(); this.render();
    if (this.stop) toast('Envío detenido.', 'warn');
    else if (!bad) dialog('Envío completo', `Se guardaron <b>${ok}</b> patrón(es) en el YC600.<br><br>Apague y vuelva a encender el equipo para verlos en el menú.`);
    else toast(`Guardados: ${ok} · con error: ${bad}. Revise el registro.`, 'bad', 7000);
  },
};

/* ===================== en vivo: osciloscopio virtual, RPM, Arduino ===================== */
const Live = {
  rpm: 800, paused: false, phase: 0, last: 0, sweep: null, cal: store.get('yc600s.cal', null),
  port: null, reader: null, writer: null, connected: false, running: false, line: '', sendT: 0, rpmT: 0, closing: false,
  init() {
    const sl = $('#lvRpm'), nb = $('#lvRpmN');
    const manual = r => { this.mdUserT = performance.now(); this.poll(false); this.setRpm(r); };
    sl.oninput = () => manual(+sl.value);
    nb.onchange = () => manual(+nb.value);
    $$('[data-rpm]').forEach(b => (b.onclick = () => { this.sweep = null; this.setRpm(+b.dataset.rpm); }));
    $('#lvPause').onclick = () => { this.paused = !this.paused; $('#lvPause').textContent = this.paused ? 'Seguir' : 'Pausa'; };
    $('#lvSweep').onclick = () => {
      if (this.sweep) { this.sweep = null; $('#lvSweep').textContent = 'Iniciar barrido'; return; }
      this.sweep = { a: +$('#lvSwA').value || 800, b: +$('#lvSwB').value || 4000, T: Math.max(0.5, +$('#lvSwT').value || 10) * 1000, t0: performance.now() };
      $('#lvSweep').textContent = 'Detener barrido';
    };
    $('#lvCal').onclick = () => {
      const hz = +$('#lvCalHz').value, r = +$('#lvCalRpm').value, p = Ed.p;
      if (!(hz > 0 && r > 0 && p)) return toast('Escriba la frecuencia y las rpm medidas.', 'warn');
      this.cal = { k: this.sps(r, p) / hz, at: Date.now(), hz, rpm: r, n: p.n, cycle: p.cycle };
      store.set('yc600s.cal', this.cal); this.updateHz(); toast('Calibración guardada.');
    };
    $('#lvSetFreq').onclick = () => {
      const hz = Math.round(this.hz(this.rpm, Ed.p));
      if (!(hz >= 1 && hz <= 8000)) return toast('La frecuencia queda fuera del rango del YC600 (1–8000 Hz).', 'warn');
      Ed.p.freq = hz; Ed.dirty = true; Ed.fields(); toast(`Frecuencia inicial del patrón: ${hz} Hz`);
    };
    $('#lvSendYC').onclick = async () => {
      if (!Dev.connected) return toast('Conecte un YC600 con firmware de fábrica (botón Conectar, arriba).', 'warn');
      if (Dev.busy) return toast('El equipo está ocupado enviando.', 'warn');
      const hz = Math.round(this.hz(this.rpm, Ed.p)), slot = clamp(+$('#lvSlot').value || 1, 1, 99);
      if (!(hz >= 1 && hz <= 8000)) return toast('La frecuencia queda fuera del rango del YC600 (1–8000 Hz).', 'warn');
      const p = { ...clonePat(Ed.p), freq: hz };
      const r = await Dev.xfer(Core.buildDownloadFrame(p, slot, {}), 2000);
      if (r && r.kind === 'saved') {
        Dev.sent[slot] = { name: patName(p), n: p.n, t: Date.now() }; store.set(LS.sent, Dev.sent); Dev.render();
        toast(`Guardado en la posición ${slot} a ${hz} Hz (${this.rpm} rpm${this.cal ? '' : ', sin calibrar'}). Apague y prenda el equipo para aplicarlo.`, 'ok', 6000);
      } else toast('El equipo no confirmó el guardado.', 'bad');
    };
    $('#lvSendPat').onclick = $('#sbProbar').onclick = () => this.prueba();
    $('#mdLang').onchange = () => { if (this.connected && this.yc) this.cmd('LANG ' + $('#mdLang').value); };
    $('#mdHallCal').onclick = async () => {
      const v = parseFloat(String($('#mdHallReal').value).replace(',', '.'));
      if (!(v >= 0.5 && v <= 30)) return toast('Escriba el voltaje que marca el multímetro en el + de una salida Hall sin pulso (por ejemplo CH3).', 'warn', 6000);
      if (!this.connected || !this.yc) return;
      await this.cmd('HALLCAL ' + Math.round(v * 1000)); toast('Medición de la amplitud Hall corregida');
    };
    ['#mdIgf', '#mdIgfPh', '#mdIgfW', '#mdIgfInv'].forEach(q => ($(q).onchange = () => { if (this.igf && this.igf.cyl) this.igfSend(); }));   /* al ocultarse, un campo con foco también dispara «change» */
    for (const ch of [3, 6]) {
      $('#axM' + ch).onchange = () => this.axMode(ch, +$('#axM' + ch).value);
      const rd = q => parseFloat(String($(q).value).replace(',', '.')) || 0;
      $('#axP' + ch).onchange = () => this.axVal(ch, 0, rd('#axP' + ch));
      $('#axQ' + ch).onchange = () => this.axVal(ch, 1, rd('#axQ' + ch));
      $('#axG' + ch).oninput = () => this.axVal(ch, 0, this.axCurve(ch, +$('#axG' + ch).value));
      $('#axK' + ch).onchange = () => { const v = $('#axK' + ch).value, md = this.aux[ch].m; if (v) this.axVal(ch, md === 1 ? 1 : 0, +v); };
    }
    $('#mdVrb').onchange = () => { if (this.connected && this.yc) { this.cmd('VRB ' + ($('#mdVrb').checked ? 1 : 0)); toast($('#mdVrb').checked ? 'Salida magnética ±12 V (cruza por cero, como de fábrica)' : 'Salida magnética 0 / +12 V'); } };
    $$('[data-md]').forEach(b => (b.onclick = () => this.devMode(b.dataset.md)));
    $('#lvTdiv').addEventListener('change', () => { this.tdivUserT = performance.now(); if (this.connected && this.yc) this.cmd('TDIV ' + $('#lvTdiv').value); });
    $('#mdView').onchange = () => { this.tdivUserT = performance.now(); if (this.connected && this.yc) this.cmd('VIEW ' + $('#mdView').value); };
    for (const g of [0, 1]) {
      $('#phV' + (g + 1)).onchange = e => this.phSet(g, Math.round((parseFloat(String(e.target.value).replace(',', '.')) || 0) * 10));
      $('#phR' + (g + 1)).oninput = e => this.phSet(g, Math.round(+e.target.value * 10));
      $$(`[data-ph="${g}"]`).forEach(b => (b.onclick = () => this.phSet(g, this.ph[g] + +b.dataset.d * Math.round(+$('#phStep').value * 10))));
    }
    $('#phZero').onclick = () => { this.phSet(0, 0); this.phSet(1, 0); };
    $('#phFix').onclick = () => {
      if (!this.connected || !this.yc) return;
      const p = this.cur(), nm = p && !this.devPat ? patName(p).replace(/[^\x20-\x7e]/g, '?').slice(0, 16) : '';
      this.cmd(('PHFIX ' + nm).trim());
    };
    $('#phEd').onclick = () => {
      const p = this.cur(); if (!p) return;
      const t = [0, 1].map(g => this.ph[g] + this.pf[g]), r = Core.bakePhase(p, t);
      Ed.open({ ...clonePat(p), id: null, src: null, n: r.n, d: r.d }, { dirty: true });
      toast(r.err < 0.05 ? 'Patrón con el desfase incluido, abierto en el editor' : `Abierto en el editor. El .yc trabaja por pasos: la leva quedó a ${fmt(r.err, 1)}° de lo pedido. Para el valor exacto use «Fijar en el patrón».`, r.err < 0.05 ? 'ok' : 'warn', 7000);
    };
    $$('[data-fl]').forEach(c => (c.onchange = () => { this.flUserT = performance.now(); if (this.connected && this.yc) this.cmd(`FAULT ${c.dataset.fl} ${c.checked ? (c.dataset.fl === 'NOISE' ? 8 : 1) : 0}`); }));   /* 8 = «Bajo» en el menú del equipo */
    $('#flTooth').onchange = () => (this.flUserT = performance.now()) && this.connected && this.yc && this.cmd('FAULT TOOTH ' + Math.max(0, Math.round(+$('#flTooth').value || 0)));
    $('#flOff').onclick = () => { if (!this.connected || !this.yc) return; this.flUserT = performance.now(); this.cmd('FAULT OFF'); $$('[data-fl]').forEach(c => (c.checked = false)); $('#flTooth').value = 0; };
    $('#mdCalAuto').onclick = async () => {
      const c = this.calMed(); if (c === null) return;
      $('#mdCal').value = c; this.devCal = c; await this.cmd('CAL ' + c); await this.cmd('SAVE');
      toast(`Reloj calibrado y guardado: ${c > 0 ? '+' : ''}${c} ppm. Las RPM quedan corregidas.`, 'ok', 5000); this.calUi();
    };
    $('#mdSave').onclick = async () => {
      if (!this.connected || !this.yc) return toast('Conecte el YC600 con firmware Trigger Lab.', 'warn');
      const cal = Math.max(-50000, Math.min(50000, Math.round(+$('#mdCal').value || 0)));
      await this.cmd('CAL ' + cal); this.devCal = cal; await this.cmd('AUTORUN ' + ($('#mdAuto').checked ? 1 : 0)); await this.cmd('VIEW ' + $('#mdView').value);
      await this.cmd('TDIV ' + $('#lvTdiv').value); await this.cmd('LANG ' + $('#mdLang').value); await this.cmd('VRB ' + ($('#mdVrb').checked ? 1 : 0)); await this.cmd('SAVE');
      toast('Ajustes guardados en el equipo');
    };
    $('#lvRun').onclick = () => this.cmd('G').then(() => { this.running = true; this.ui(); });
    $('#lvStop').onclick = () => this.cmd('S').then(() => { this.running = false; this.ui(); });
    if (!('serial' in navigator)) this.log('Este navegador no permite USB: use Chrome o Edge.');
    const lb = $('#sbLeds');
    for (let ch = 1; ch <= 6; ch++) { if (ch === 4) lb.append(h('span', { class: 'grp' })); lb.append(h('span', { class: 'led', title: `CH${ch} ${ch <= 3 ? 'Hall' : 'VR'}` }, h('i', { id: 'led' + ch }), 'CH' + ch)); }
    requestAnimationFrame(t => this.frame(t));
  },
  // ---- señales auxiliares (firmware 1.6): CH3 y CH6 cuando el patrón no los usa. p y q van en las unidades del equipo ----
  // por modo: [etiqueta, unidad, mín, máx, escala, tope del deslizador] de p y de q
  AX: { 1: [['Velocidad', 'km/h', 0, 400, 1, 200], ['Pulsos', 'por km', 100, 60000, 1]], 2: [['Frecuencia', 'Hz', 0.1, 10000, 10, 10000], ['En alto', '%', 1, 99, 1]],
    3: [['Etanol', '%', 0, 100, 1, 100], ['Temp.', '°C', -40, 125, 1]], 4: [['Salida', '', 0, 1, 1, 1]] },
  AXK: { 1: [['2548', '4 pulsos por vuelta (japonés)'], ['5096', '8 pulsos por vuelta'], ['10192', '16 pulsos por vuelta'], ['2485', 'GM, 4000 por milla'], ['1243', 'GM, 2000 por milla']],
    2: [['159', 'MAP Ford, a nivel del mar'], ['95', 'MAP Ford, vacío de ralentí']] },
  aux: { 3: { m: 0, p: 0, q: 0, s: 0 }, 6: { m: 0, p: 0, q: 0, s: 0 } }, axOK: false,
  axMem: { 3: { 1: [60, 2548], 2: [1000, 50], 3: [10, 25], 4: [0, 0] }, 6: { 1: [60, 2548], 2: [1000, 50], 3: [10, 25], 4: [0, 0] } },
  axCurve(ch, x) { return this.aux[ch].m === 2 ? +(10 ** (x / 1000 * 4)).toPrecision(3) : x; },      /* 1 Hz a 10 kHz en escala logarítmica */
  axMode(ch, m) {
    if (!this.connected || !this.yc) return this.axUi();
    this.axUserT = performance.now();
    if (m === 5) { $('#mdIgf').value = $('#mdIgf').value || '4'; this.aux[3] = { m: 0, p: 0, q: 0, s: 0 }; this.igfSend(); toast('IGF: conecte CH3 + a la pata IGF de la ECU y deje la perilla Hall en unos 5 V', 'ok', 7000); return this.axUi(); }
    if (ch === 3 && this.igf && this.igf.cyl) this.igfSend(0);
    const [p, q] = m ? this.axMem[ch][m] : [0, 0]; this.aux[ch] = { m, p, q, s: m ? 1 : 0 };
    if (this.axOK) this.axSend(ch, 0);
    this.axUi();
  },
  axVal(ch, i, v) {
    const a = this.aux[ch], d = this.AX[a.m] && this.AX[a.m][i]; if (!d) return;
    a[i ? 'q' : 'p'] = Math.round(clamp(v, d[2], d[3]) * d[4]); this.axMem[ch][a.m] = [a.p, a.q];
    this.axUserT = performance.now(); this.axUi(); this.axSend(ch, 60);
  },
  axSend(ch, ms) { clearTimeout(this['_axT' + ch]); this['_axT' + ch] = setTimeout(() => { const a = this.aux[ch]; if (this.connected && this.yc) this.cmd(`AUX ${ch} ${a.m} ${a.p} ${a.q}`); }, ms); },
  // señal que está saliendo: { f: Hz, hi: fracción en alto } o { lvl: V }; null si no hay
  axSig(ch) {
    const a = this.aux[ch]; if (!this.connected || !this.running || !a.m || a.s === 2) return null;
    const neg = $('#mdVrb').checked ? -12 : 0;
    if (a.m === 4) return { lvl: a.p ? (ch === 3 ? this.hallV() : 12) : 0 };
    if (a.m === 1) return a.p ? { f: a.p * a.q / 3600, hi: 0.5, neg } : { lvl: ch === 3 ? this.hallV() : 0 };
    if (a.m === 2) return { f: a.p / 10, hi: a.q / 100, neg };
    const f = 50 + a.p; return { f, hi: 1 - (1 + (a.q + 40) * 4 / 165) / 1000 * f, neg };
  },
  axUi() {
    const old = !this.axOK; $('#axB6').classList.toggle('hidden', old);
    [...$('#axM3').options].forEach(o => { const h = old && +o.value > 0 && +o.value < 5; if (o.hidden !== h) { o.hidden = h; o.disabled = h; } });
    const igf = !!(this.igf && this.igf.cyl); $('#mdIgfRow').classList.toggle('hidden', !igf);
    for (const ch of [3, 6]) {
      const a = this.aux[ch], isIgf = ch === 3 && igf, D = isIgf ? null : this.AX[a.m], sel = $('#axM' + ch), M = String(isIgf ? 5 : a.m);
      if (document.activeElement !== sel || sel.value !== M) if (sel.value !== M) sel.value = M;
      ['p', 'q'].forEach((c, i) => {
        const d = D && D[i], row = $('#axR' + ch + c); row.classList.toggle('hidden', !d); if (!d) return;
        const el = $('#ax' + (i ? 'Q' : 'P') + ch), v = String(a[c] / d[4]);
        setT($('#axL' + ch + c), d[0]); setT($('#axU' + ch + c), a.m === 4 ? (a.p ? 'alto' : '0 V') : d[1]);
        if (el.min !== String(d[2])) { el.min = d[2]; el.max = d[3]; } el.step = a.m === 2 && !i ? 'any' : 1;
        el.setAttribute('aria-label', d[0] + ' del CH' + ch);
        if (document.activeElement !== el && el.value !== v) el.value = v;
      });
      if (D) { const g = $('#axG' + ch), mx = a.m === 2 ? '1000' : String(D[0][5]), v = String(a.m === 2 ? Math.round(Math.log10(Math.max(1, a.p / 10)) * 250) : a.p);
        if (g.max !== mx) { g.min = 0; g.max = mx; } if (g.value !== v) g.value = v;
        const k = $('#axK' + ch), L = this.AXK[a.m]; k.classList.toggle('hidden', !L);
        if (L && k._m !== a.m) { k._m = a.m; k.replaceChildren(h('option', { value: '' }, 'Valores conocidos'), ...L.map(o => h('option', { value: o[0] }, o[1]))); }
        const cv = String(a.m === 1 ? a.q : a.p / 10), kv = L && L.some(o => o[0] === cv) ? cv : ''; if (L && k.value !== kv) k.value = kv; }
      const t = $('#axT' + ch), s = this.axSig(ch); let tx = '', cl = 'small muted';
      if (isIgf) tx = '';
      else if (!a.m) tx = ch === 3 ? 'Apagado: el CH3 sigue el patrón como siempre.' : 'Apagado: el CH6 sigue el patrón como siempre.';
      else if (a.s === 2) { tx = `El patrón cargado usa el CH${ch}: la señal auxiliar espera hasta que cargue otro.`; cl = 'small badc'; }
      else if (!s) tx = 'El equipo está detenido: sale al pulsar Generar.';
      else if (s.lvl !== undefined) { tx = `CH${ch}: ${a.m === 1 ? 'vehículo quieto, sin pulsos' : s.lvl ? 'fijo en alto' : 'fijo en 0 V'}.`; cl = 'small okc'; }
      else { tx = `CH${ch}: ${fmt(s.f, s.f < 100 ? 2 : 1)} Hz, ${fmt(s.hi * 100, 0)} % en alto${ch === 3 && this.hallMv ? ` · amplitud ${fmt(this.hallMv / 1000, 1)} V` : ''}.`; cl = 'small okc'; }
      setC(t, cl); setT(t, tx);
    }
  },
  // ---- desfase de levas (firmware 1.5): ph = ajuste en vivo, pf = fijo con el patrón, en décimas de grado; + = adelantada ----
  ph: [0, 0], pf: [0, 0], phOK: false,
  phSet(g, v) {
    v = clamp(v, -3600, 3600); this.ph = this.ph.slice(); this.ph[g] = v; this.phUserT = performance.now(); this.phUi();
    if (!this.connected || !this.yc || !this.phOK) return;
    clearTimeout(this['_phT' + g]); this['_phT' + g] = setTimeout(() => this.cmd(`PH ${g + 1} ${this.ph[g]}`), 60);
  },
  phUi() {
    $('#phCard').classList.toggle('off', !this.phOK); setT($('#phOld'), this.phOK ? '' : ' Necesita el firmware 1.5: use «Actualizar», arriba.');
    const p = this.cur(), gr = p ? Core.camGroups(p) : [[], []];
    for (const g of [0, 1]) {
      const v = this.ph[g] / 10, n = $('#phV' + (g + 1)), r = $('#phR' + (g + 1)), dis = !this.phOK || !gr[g].length;
      [n, r, ...$$(`[data-ph="${g}"]`)].forEach(e => { if (e.disabled !== dis) e.disabled = dis; });
      if (document.activeElement !== n && n.value !== String(v)) n.value = v;
      if (+r.value !== clamp(v, -60, 60)) r.value = v;
      const f = this.pf[g] / 10; setT($('#phT' + (g + 1)), !gr[g].length ? 'este patrón no la usa' : gr[g].map(CH_NAME).join(' y ') + (f ? ` · fijo ${f > 0 ? '+' : ''}${fmt(f, 1)}°` : ''));
    }
    const any = this.ph.some(Boolean), all = any || this.pf.some(Boolean);
    $('#phFix').disabled = !this.phOK || !any; $('#phZero').disabled = !this.phOK || !any; $('#phEd').disabled = !this.phOK || !all;
  },
  // cuánto se corre un canal en el dibujo, en pasos (adelantar = ver lo que viene después)
  phSteps(p, ch) {
    if (!this.connected || !this.phOK || (p.igf && ch === 3)) return 0;
    p = p.base || p;                                                  /* los grupos de leva son los del patrón, no los que dejan las fallas */
    if (this._gd !== p.d) { this._gd = p.d; this._gr = Core.camGroups(p); }
    const g = this._gr[1].includes(ch) ? 1 : this._gr[0].includes(ch) ? 0 : -1;
    return g < 0 ? 0 : (this.ph[g] + this.pf[g]) / 10 * p.n / p.cycle;
  },
  // LED de cada canal: brillo = fracción del tiempo en alto durante el último cuadro (como un LED real a esa velocidad)
  leds(p, a, b) {
    const on = (this.connected ? this.running : !this.paused) && p && this.rpm > 0, on0 = this.connected && this.running;      /* sin equipo, los del dibujo siguen la simulación */
    for (let ch = 1; ch <= 6; ch++) {
      const el = $('#led' + ch); if (!el) continue;
      let duty = 0;
      if (on) {
        const n = p.n, span = b - a, o = this.phSteps(p, ch);
        if (span >= n) { let c = 0; for (let i = 0; i < n; i++) if (Core.bit(p.d[i], ch)) c++; duty = c / n; }
        else { let c = 0, k = 0; for (let x = Math.floor(a + o); x <= Math.floor(b + o); x++, k++) if (Core.bit(p.d[((x % n) + n) % n], ch)) c++; duty = k ? c / k : 0; }
      }
      const ax = (ch === 3 || ch === 6) && on0 ? this.axSig(ch) : null; if (ax) duty = ax.lvl !== undefined ? (ax.lvl ? 1 : 0) : ax.f < 12 ? (this.axT * ax.f % 1 < ax.hi ? 1 : 0) : ax.hi;
      // 6 niveles de brillo y solo se escribe si cambió: cada cambio de estilo hace recalcular la página
      let lv = duty <= 0.02 ? 0 : Math.min(5, 1 + Math.floor(duty * 1.6 * 5));
      if (el._sim !== lv) { el._sim = lv; Eq.led(ch, lv); }
      if (!this.connected) lv = 0;
      if (el._lv === lv) continue;
      el._lv = lv;
      const col = CH_COL[ch - 1];
      el.style.background = lv ? col : '#2a2f35';
      el.style.opacity = lv ? (0.35 + 0.13 * lv).toFixed(2) : '1';
      el.style.boxShadow = lv >= 2 ? `0 0 ${2 + 2 * lv}px ${col}` : 'none';
    }
  },
  sps(rpm, p) { return rpm / 60 * p.n * 360 / p.cycle; },          // pasos por segundo
  hz(rpm, p) { return this.sps(rpm, p) / (this.cal ? this.cal.k : 1); },
  setRpm(r) {
    this.rpm = clamp(Math.round(r) || 0, 0, 12000); this.rpmUserT = performance.now();
    $('#lvRpm').value = this.rpm; $('#lvRpmN').value = this.rpm;
    this.updateHz();
    if (this.connected && !Link.hold && performance.now() - this.rpmT > 60) { this.rpmT = performance.now(); this.cmd('R ' + this.rpm); }
    else if (this.connected) { clearTimeout(this.rpmTo); this.rpmTo = setTimeout(() => this.cmd('R ' + this.rpm), 70); }
  },
  updateHz() {
    const p = this.cur(); if (!p) return;
    const hz = this.hz(this.rpm, p);
    setT($('#lvHz'), `${fmt(hz, hz < 100 ? 1 : 0)} Hz`);
    setT($('#lvCalInfo'), this.cal
      ? `Calibrado: 1 Hz = ${fmt(this.cal.k, 3)} pasos por segundo (medido con ${this.cal.hz} Hz → ${this.cal.rpm} rpm).`
      : 'Sin calibrar: se asume 1 Hz = 1 paso por segundo. Calibre una vez para que el valor sea exacto.');
    const cyc = 60000 / this.rpm * p.cycle / 360;
    setT($("#lvInfo"), `${this.rpm ? `Un ciclo cada ${fmt(cyc, 1)} ms` : 'Motor quieto'} · ${fmt(this.sps(this.rpm, p), 0)} pasos/s`);
  },
  cur() { return (this.connected && this.devPat) || Ed.p; },
  // IGF simulado en CH3: el osciloscopio y los LED lo muestran como sale del equipo (misma cuenta que igf_build del firmware).
  // En el CH3 la salida queda en la amplitud Hall y baja a 0 V en cada pulso: en el dibujo, 1 = arriba.
  igfOver(p) {
    const g = this.igf;
    if (!p || !this.connected || !this.yc || !g || !g.cyl) return p;
    const key = [p.d.join(), p.n, p.cycle, g.cyl, g.ph, g.w, g.inv, this.igfHigh()].join('|');
    if (this._igf && this._igf.key === key) return this._igf.p;
    const n = p.n, per = Math.floor(7200 / g.cyl), st = Math.floor(p.cycle * 10 / n), wd = Math.max(g.w * 10, st), b = Core.mask(3), lock = this.igfHigh();
    const d = p.d.map((v, i) => {
      const a = Math.floor(i * p.cycle * 10 / n), pulse = ((a + 7200 - g.ph * 10) % per) < wd;
      const low = lock ? true : (pulse !== !!g.inv);                     /* bloqueado por amplitud alta: CH3 fijo en 0 V */
      return low ? (v & ~b) : (v | b);
    });
    const q = Object.assign({}, p, { d, igf: true });
    this._igf = { key, p: q };
    return q;
  },
  igfHigh() { return !!(this.igf && this.igf.cyl && this.hallMv > 7000); },
  igfSend(c) {
    const cyl = c === undefined ? +$('#mdIgf').value : c, ph = Math.max(0, Math.min(719, Math.round(+$('#mdIgfPh').value || 0))), w = Math.max(1, Math.min(180, Math.round(+$('#mdIgfW').value || 30))), inv = $('#mdIgfInv').checked ? 1 : 0;
    this.igf = { cyl, ph, w, inv }; this.axUserT = performance.now(); this.igfUi(); this.axUi();
    if (this.connected && this.yc) { clearTimeout(this._igfT); const go = () => this.cmd(`IGF ${cyl} ${ph} ${w} ${inv}`); if (c === undefined) this._igfT = setTimeout(go, 120); else go(); }
  },
  igfUi() {
    const g = this.igf || { cyl: 0 }, el = $('#mdIgfTxt'), mv = this.hallMv || 0;
    if (!g.cyl) return;
    const v = mv ? fmt(mv / 1000, 1) + ' V' : '—';
    if (mv > 7000) { setC(el, 'small badc'); setT(el, `Amplitud Hall ${v}: demasiado alta para la línea IGF (5 V). El CH3 queda en 0 V hasta que baje la perilla a unos 5 V.`); }
    else if (mv && mv < 3500) { setC(el, 'small accc'); setT(el, `Amplitud Hall ${v}: baja. Suba la perilla a unos 5 V para que la ECU vea el IGF.`); }
    else setC(el, 'small okc'), setT(el, `IGF activo en CH3: ${g.cyl} pulsos por vuelta de leva (720°), a ${g.ph}° del primer diente, ${g.w}° de ancho · amplitud ${v}.`);
  },
  show() { const p = this.cur(); $('#lvName').textContent = p ? patName(p) + (this.devPat && this.connected ? ' (en el equipo)' : '') : ''; this.updateHz(); },
  // --- forma de onda continua ---
  model(p) {
    if (this._m && this._m.src === p.d && this._m.n === p.n && this._m.key === p.d.join()) return this._m;
    const chs = usedChannels(p), per = {};
    for (const ch of chs) {
      const runs = runsOf(p.d, p.n, ch), info = new Array(p.n);
      let prevHigh = runs.length > 1 && runs[runs.length - 1].v ? runs[runs.length - 1].len : 0;
      for (const r of runs) {
        const eff = r.v ? r.len : Math.min(r.len, prevHigh);
        for (let k = 0; k < r.len; k++) info[r.start + k] = { v: r.v, u: k, eff };
        prevHigh = r.v ? r.len : 0;
      }
      per[ch] = info;
    }
    this._m = { src: p.d, n: p.n, key: p.d.join(), chs, per };
    return this._m;
  },
  value(m, ch, pos) {
    const n = m.n, i = ((Math.floor(pos) % n) + n) % n, f = pos - Math.floor(pos), it = m.per[ch][i];
    if (CH_KIND(ch) === 'hall') return it.v ? 1 : -1;
    if (!it.eff || it.u >= it.eff) return 0;
    return (it.v ? 1 : -1) * Math.sin(Math.PI * (it.u + f) / it.eff);
  },
  // ---- en fase con el equipo (firmware 1.6.3): cada estado trae la posición exacta y la hora del equipo en ese instante.
  // Los mensajes llegan con atrasos que varían (USB, navegador), nunca antes de tiempo: los más puntuales marcan cómo se
  // corresponden los dos relojes, y la pendiente, cuánto adelanta o atrasa el del equipo (su oscilador puede errar un 1 %).
  sync(at, t, rpm, len) {
    const h = performance.now() - len * 0.0868, a = this.ck && t >= this.ck.at(-1).t ? this.ck : (this.sy = null, this.ck = []);
    a.push({ h, t }); if (a.length > 90) a.shift();
    const o = this.sy, span = t - a[0].t, best = (l, k) => l.reduce((q, x) => (x.h - k * x.t < q.h - k * q.t ? x : q));
    let k = o ? o.k : store.get('tl.reloj', 1);
    if (span > 10000) for (let i = 0; i < 3; i++) {                     /* recta apoyada por debajo en los puntos del principio y del final */
      const u = best(a.filter(x => x.t < a[0].t + span / 3), k), v = best(a.filter(x => x.t > t - span / 3), k);
      k = clamp((v.h - u.h) / (v.t - u.t), 0.96, 1.04);
    }
    if (span > 30000 && Math.abs(k - store.get('tl.reloj', 1)) > 2e-4) store.set('tl.reloj', k);        /* la próxima vez arranca ya sabiendo cómo anda este reloj */
    const f = best(span > 10000 ? a : a.slice(-7), k), dt = o ? t - o.t : 0;
    this.sy = { at, t, k, off: f.h - k * f.t, rpm, acc: this.polling && this.devMode_ !== es('ARRANQUE') && dt > 0 && dt < 700 ? clamp((rpm - o.rpm) / dt, -60, 60) : 0, h: performance.now() };
  },
  // corrección del oscilador medida contra el reloj de la PC, en ppm (hace falta medio minuto de mensajes)
  calSecs() { return this.ck && this.ck.length ? (this.ck.at(-1).t - this.ck[0].t) / 1000 : 0; },
  calMed() { return this.sy && this.calSecs() >= 40 ? Math.round((1 / this.sy.k - 1) * 1e4) * 100 : null; },
  calUi() {
    const c = this.calMed(), sec = this.calSecs(), cur = this.devCal || 0, ok = c !== null && Math.abs(c - cur) >= 300;
    const b = $('#mdCalAuto'); if (b.disabled !== !ok) b.disabled = !ok;
    setT($('#mdCalT'), !this.connected || !this.yc ? '' : !this.sy ? 'necesita el firmware 1.6.3' : c === null ? `midiendo… faltan ${Math.max(1, Math.ceil(40 - sec))} s` : ok ? `las RPM salen un ${fmt(Math.abs(c - cur) / 1e4, 2)} % ${c > cur ? 'altas' : 'bajas'}` : 'bien calibrado');
  },
  // RPM y posición del equipo en el instante h
  devAt(h, p) {
    const s = this.sy, d = clamp((h - s.off) / s.k - s.t, -100, this.polling ? 600 : 5000), per = p.n * 360 / p.cycle / 60000 / (1 + (this.devCal || 0) / 1e6);
    const v = Math.max(0, s.rpm + s.acc * d);
    return { rpm: v, pos: s.at + (this.devFlt & 16 ? -1 : 1) * (s.rpm + v) / 2 * d * per };
  },
  // acerca la fase del dibujo a la medida, sin saltos; si está lejos (patrón nuevo, pausa), va directo
  near(pos, n, g) { let e = (pos - this.phase) % n; if (e > n / 2) e -= n; if (e < -n / 2) e += n; this.phase += Math.abs(e) > n / 6 ? e : e * g; },
  FL: { NOCAM: 1, NOCRANK: 2, TOOTH: 4, EXTRA: 8, REV: 16, DROP: 32, NOISE: 64 },
  // lo que de verdad sale: fallas e inversión sobre el patrón, con la misma cuenta que la interrupción del firmware
  faultOver(p) {
    const f = this.devFlt & ~16, inv = this.inv || 0;
    if (!p || !this.connected || !this.yc || !(f || inv)) return p;
    const cut = f & 32 && this.axT % 2 < 0.3, seed = f & 64 ? Math.floor(this.axT * 8) : 0;
    if (this._fo && this._fo.src === p.d && this._fo.key === [f, inv, this.devTooth, cut, seed].join()) return this._fo.p;
    const n = p.n, w = Core.wheelLabel(p).crank, used = usedChannels(p), B = ch => p.d.map(v => Core.bit(v, ch)), cr = w > 0 ? B(w) : null;
    const crank = used.filter(ch => cr && B(ch).every((v, i) => v === cr[i])), mk = crank.reduce((a, ch) => a | Core.mask(ch), 0), off = used.filter(ch => cut || (crank.includes(ch) ? f & 2 : f & 1));
    const d = p.d.slice(0, n), hi = i => cr[((i % n) + n) % n];
    if (cr) {
      if (f & 4) for (let i = 0, c = 0; i < n; i++) if (hi(i) && !hi(i - 1) && ++c === this.devTooth) { for (let j = i; hi(j) && j < i + n; j++) d[j % n] &= ~mk; break; }
      if (f & 8) { let best = 0, at = 0; for (let i = 0; i < n; i++) if (!hi(i) && hi(i - 1)) { let L = 0; while (L < n && !hi(i + L)) L++; if (L > best) { best = L; at = i; } } if (best >= 2) d[(at + (best >> 1)) % n] |= mk; }
      if (f & 64) for (let i = 0; i < n; i++) if (Math.random() < 8 / 256) d[i] ^= mk;
    }
    let mo = 0, mi = 0; for (const ch of off) mo |= Core.mask(ch); for (const ch of used) if (inv >> (ch - 1) & 1 && !(ch === 3 && this.igf && this.igf.cyl)) mi |= Core.mask(ch);
    const q = { ...p, d: d.map(v => (v & ~mo) ^ mi), base: p, chs: used, off };
    this._fo = { src: p.d, key: [f, inv, this.devTooth, cut, seed].join(), p: q };
    return q;
  },
  frame(ts) {
    const dt = this.last ? (ts - this.last) / 1000 : 0; this.last = ts;
    if (this.sweep) {
      const k = Math.min(1, (ts - this.sweep.t0) / this.sweep.T);
      this.setRpm(this.sweep.a + (this.sweep.b - this.sweep.a) * k);
      if (k >= 1) { this.sweep = null; $('#lvSweep').textContent = 'Iniciar barrido'; }
    }
    const p = this.igfOver(this.faultOver(this.cur())), ph0 = this.phase, dir = this.connected && this.devFlt & 16 ? -1 : 1;
    const moving = !this.connected || (this.running && this.rpm > 0);   /* equipo detenido o en 0 rpm: el osciloscopio también */
    if (p && !this.paused && moving) {
      const now = performance.now(), dn = Math.min(0.2, (now - (this.phT || now)) / 1000), synced = this.sy && this.connected && this.sy.h > (this.rpmUserT || 0) + 80 && now - this.sy.h < 3000, q = synced ? this.devAt(now, p) : null;
      if (q && this.polling) this.rpm = Math.round(q.rpm);
      this.phT = now;
      this.phase = (this.phase + dir * dn * this.sps(q ? q.rpm : this.rpm, p)) % (p.n * 1e6);
      if (q) this.near(q.pos, p.n, 0.25);
    }
    if (!this.paused) this.axT = ((this.axT || 0) + dt) % 3600;
    this.leds(p, Math.min(ph0, this.phase), Math.max(ph0, this.phase), dt);
    if (p && View.cur === 'live') { this.draw(p); Eq.cuadro(ts, p); }
    requestAnimationFrame(t => this.frame(t));
  },
  // --- señal real de un sensor inductivo (VR): v ∝ dΦ/dt. Cada flanco del diente es una campana gaussiana;
  //     el hueco (faltantes) da un pulso más grande, como en un osciloscopio real. Tabla por ciclo, en grados.
  vrTable(p, ch) {
    const key = p.n + ':' + p.cycle + ':' + ch + ':' + p.d.join();
    this._vr = this._vr || {};
    if (this._vr[ch] && this._vr[ch].key === key) return this._vr[ch];
    const n = p.n, C = p.cycle, N = 4096, v = new Float32Array(N), deg = C / n;
    const runs = runsOf(p.d, n, ch), hi = runs.filter(r => r.v).map(r => r.len), lo = runs.filter(r => !r.v).map(r => r.len);
    const minRun = Math.max(1, Math.min(...(hi.length ? hi : [n]), ...(lo.length ? lo : [n])));
    const sigma = Math.max(0.35 * minRun * deg, 2 * C / N), med = lo.length ? lo.slice().sort((a, b) => a - b)[lo.length >> 1] : 1;
    runs.forEach((r, k) => {
      if (runs.length < 2) return;
      const prev = runs[(k - 1 + runs.length) % runs.length], next = runs[(k + 1) % runs.length];
      // flanco al comienzo de este tramo: sube si el tramo está en alto
      const lowLen = r.v ? prev.len : r.len, mult = Math.min(2.2, Math.max(1, Math.sqrt(lowLen / med)));
      const th = r.start * deg, sg = r.v ? 1 : -1;
      const w = Math.ceil(4 * sigma / (C / N));
      const c0 = Math.round(th / C * N);
      for (let q = -w; q <= w; q++) {
        const idx = ((c0 + q) % N + N) % N, dth = q * C / N;
        v[idx] += sg * mult * Math.exp(-0.5 * (dth / sigma) ** 2);
      }
      void next;
    });
    return (this._vr[ch] = { key, v, sigma, N });
  },
  // tensión del canal (V) en la posición pos (en pasos), según la vista elegida
  hallV() { return this.connected && this.yc && this.hallMv > 500 ? this.hallMv / 1000 : 5; },      /* la amplitud que mide el equipo (perilla) */
  volts(p, m, ch, pos, look) {
    pos += this.phSteps(p, ch);
    const n = p.n, i = ((Math.floor(pos) % n) + n) % n, high = Core.bit(p.d[i], ch);
    const hall = CH_KIND(ch) === 'hall';
    if (p.off && p.off.includes(ch) && !(p.igf && ch === 3)) return hall && high ? (look === 'dev' ? this.hallV() : 5) : 0;      /* cortado: una salida magnética queda en 0 V, no en −12 */
    if (look === 'dev') return hall ? (high ? this.hallV() : 0) : (high ? 12 : ($('#mdVrb').checked ? -12 : 0));   // lo que sale del YC600: cuadradas (VR ±12 V como de fábrica)
    if (hall) return high ? 5 : 0;                                   // sensor Hall real: 0 / 5 V con su pull-up
    const t = this.vrTable(p, ch), x = (((pos % n) + n) % n) / n * t.N, k = Math.floor(x) % t.N, f = x - Math.floor(x);
    const a = t.v[k], b = t.v[(k + 1) % t.N], vpk = Math.min(120, 4.4e-4 * this.rpm * 6 / t.sigma);
    return (a + (b - a) * f) * vpk;
  },
  // La onda queda quieta: cada barrido empieza en el primer diente después del hueco (disparo). «Un ciclo» va en grados; «Tiempo», en ms/div.
  vista: 'ciclo',
  ventana(p) { return this.vista === 'ciclo' ? (this.rpm ? 60 / this.rpm * p.cycle / 360 : 0) : +$('#lvTdiv').value / 100; },      // segundos a lo ancho
  xPos(x, p) { const r = this.connected && this.devFlt & 16 ? -1 : 1; return r * x * (this.vista === 'ciclo' ? p.n : this.ventana(p) * this.sps(this.rpm, p)); },
  anchoGrados(p) { return this.vista === 'ciclo' ? p.cycle : this.ventana(p) * this.rpm * 6; },
  draw(p) {
    const cv = $('#lvScope'), box = $('#osc'), w = Math.max(200, box.clientWidth), H = box.clientHeight, m = this.model(p), base = p.base || p;
    const chs = [...new Set([...m.chs, ...(p.chs || [])])]; for (const c of [3, 6]) if (!chs.includes(c) && (this.axSig(c) || (this.connected && this.aux[c].m))) chs.push(c);
    Eq.cabezas(base, chs); if (!Eq.lan || !H) return;
    const look = $('#lvLook').value, ctx = sizeCanvas(cv, w, H), ciclo = this.vista === 'ciclo', win = this.ventana(p), top = 0;
    ctx.fillStyle = '#0b0d0f'; ctx.fillRect(0, 0, w, H);
    const div = ciclo ? p.cycle / 90 : 10; ctx.font = '12px Bahnschrift, Segoe UI, sans-serif';
    for (let k = 1; k < div; k++) { const x = Math.round(w * k / div) + 0.5; ctx.strokeStyle = ciclo && k === 4 ? '#3a434c' : '#1d2328'; ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x, H); ctx.stroke(); }
    const cur = this.rpm > 0 && (!this.connected || this.running), frac = ((this.phase % p.n) + p.n) % p.n / p.n, rev = this.connected && this.devFlt & 16;
    for (const L of Eq.lan) {
      const ch = L.ch, y0 = L.y, col = CH_COL[ch - 1]; ctx.strokeStyle = '#20252a'; ctx.beginPath(); ctx.moveTo(0, y0 + L.h - 0.5); ctx.lineTo(w, y0 + L.h - 0.5); ctx.stroke();
      if (!chs.includes(ch)) { ctx.strokeStyle = '#2a2f35'; ctx.beginPath(); ctx.moveTo(0, y0 + L.h / 2); ctx.lineTo(w, y0 + L.h / 2); ctx.stroke(); continue; }
      const hall = CH_KIND(ch) === 'hall', propio = m.chs.includes(ch) || (p.chs && p.chs.includes(ch)), ax = propio ? null : this.axSig(ch), off = p.off && p.off.includes(ch) && !(p.igf && ch === 3), bip = !hall && (look === 'real' || $('#mdVrb').checked);
      const hh = Math.min(L.h - 26, 120), yT = y0 + (L.h - hh) / 2, N = Math.min(Math.round(w * 2), 3600), vs = new Float32Array(N + 1); let vmax = 0;
      for (let k = 0; k <= N; k++) { const x = k / N; vs[k] = !propio && !ax ? 0 : ax ? (ax.lvl !== undefined ? ax.lvl : (x * win * ax.f % 1 < ax.hi ? (hall ? this.hallV() : 12) : hall ? 0 : ax.neg)) : this.volts(p, m, ch, this.xPos(x, p) + 1e-4, look); vmax = Math.max(vmax, Math.abs(vs[k])); }
      const top_ = look === 'real' || !hall ? vmax || 1 : Math.max(vmax, 1), z = bip ? yT + hh / 2 : yT + hh, esc = (bip ? hh / 2 : hh) / top_, Y = v => z - v * esc;
      if (bip) { ctx.strokeStyle = '#ffffff1a'; ctx.beginPath(); ctx.moveTo(0, z); ctx.lineTo(w, z); ctx.stroke(); }
      if (propio && this.devTooth && this.devFlt & 4 && this.connected && Core.wheelLabel(base).crank > 0) {      // el diente que falta, punteado
        ctx.setLineDash([3, 4]); ctx.strokeStyle = '#ff5d5d'; let on = null;
        for (let k = 0; k <= N; k++) { const i = ((Math.floor(this.xPos(k / N, p)) % p.n) + p.n) % p.n, f = Core.bit(base.d[i], ch) && !Core.bit(p.d[i], ch) && !off && !(this.inv >> (ch - 1) & 1) && k < N; if (f && on === null) on = k; if (!f && on !== null) { ctx.strokeRect(on / N * w, yT + 1, (k - on) / N * w, hh - 2); on = null; } }
        ctx.setLineDash([]);
      }
      const P = new Path2D(); let pv = null; for (let k = 0; k <= N; k++) { const x = w * k / N, y = Y(vs[k]); if (pv === null) P.moveTo(x, y); else if ((look === 'dev' || hall) && y !== pv) { P.lineTo(x, pv); P.lineTo(x, y); } else if (y !== pv || k === N || look === 'real') P.lineTo(x, y); pv = y; }
      const A = new Path2D(P); A.lineTo(w, z); A.lineTo(0, z); A.closePath(); ctx.fillStyle = col + '1c'; ctx.fill(A);
      ctx.strokeStyle = off ? col + '88' : col; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke(P); ctx.lineWidth = 1;
      setT(L.cv, off ? 'cortado por la falla' : !propio && ax ? ['', 'VSS', 'Frecuencia', 'Flex fuel', 'Nivel fijo'][this.aux[ch].m] : p.igf && ch === 3 ? 'IGF, 0 a ' + fmt(vmax, 1) + ' V' : bip ? `±${fmt(vmax, vmax < 10 ? 1 : 0)} V` : `0 a ${fmt(vmax, vmax < 10 ? 1 : 0)} V`);
    }
    if (cur && ciclo && !this.paused) {                                                                    // el rayo que recorre el ciclo: claro lo recién dibujado, más oscuro lo que está por salir
      const x = (rev ? 1 - frac : frac) * w; if (this.rpm < 1500) { const g = ctx.createLinearGradient(x, 0, x + w * 0.6, 0); g.addColorStop(0, 'rgba(11,13,15,.5)'); g.addColorStop(1, 'rgba(11,13,15,0)'); ctx.fillStyle = g; ctx.fillRect(x, 22, w * 0.6, H); ctx.fillStyle = '#ffffffb0'; ctx.fillRect(x - 0.75, 22, 1.5, H); }
    }
    ctx.fillStyle = '#7d858e'; ctx.textAlign = 'center'; for (let k = 1; k < div; k++) ctx.fillText(ciclo ? k * 90 + '°' : fmt(k * +$('#lvTdiv').value, 0) + (k === 1 ? ' ms' : ''), w * k / div, 15);
  },
  // --- Arduino "Studio Live" ---
  log(s) { const el = $('#lvLog'); el.textContent += s + '\n'; el.scrollTop = el.scrollHeight; },
  // El patrón abierto en el Studio, por las salidas del equipo. Un solo botón: si no hay equipo conectado, primero lo conecta.
  async prueba() {
    if (!this.connected) return this.conecta(() => this.prueba());
    if (Fw.updating) return;
    const p = Ed.p, igf = this.yc && this.igf && this.igf.cyl && p.d.some(v => Core.bit(v, 3)); View.show('live');
    this.follow = true; await this.sendPattern(); await this.cmd('R ' + this.rpm); await this.cmd('G'); this.running = true; this.ui();
    if (igf) toast('Este patrón usa el CH3, y ahí está saliendo el IGF. Apáguelo en el CH3 para que salga la señal del patrón.', 'warn', 8000); else toast(`El YC600 genera ${patName(p)}`);
  },
  conecta(f) { if ($('#connBtn').disabled) return toast('Este navegador no permite USB: abra el Studio con Chrome o Edge', 'warn'); this.pend = [f, performance.now()]; if (!Link.kind) $('#connBtn').click(); else toast('Para probar en vivo el YC600 necesita el firmware Trigger Lab.', 'warn'); },
  canalOff(p, ch) { const u = usedChannels(p); return !u.includes(ch) && (u.includes(ch > 3 ? ch - 3 : ch + 3) || (this.cur() === Ed.p && !!Ed.bitsDe(ch))); },
  // Prender o apagar un canal desde «Probar en vivo». Si suena un patrón guardado en el equipo, se trabaja sobre una copia: el guardado no se toca.
  async canal(ch) {
    const p = this.cur(), u = usedChannels(p); if (u.length === 1 && u[0] === ch) return toast('Es el único canal con señal: prenda otro antes de apagarlo.', 'warn');
    if (this.connected && this.devPat) {
      const t = [0, 1].map(g => this.ph[g] + this.pf[g]), r = t.some(Boolean) ? Core.bakePhase(p, t) : p;
      if (!await Ed.open({ ...clonePat(p), id: null, src: null, n: r.n, d: r.d }, { dirty: true, quieto: true })) return;
      this.follow = true; Ed.canal(ch); clearTimeout(this.sendT); return this.sendPattern();
    }
    Ed.canal(ch); if (this.connected) { clearTimeout(this.sendT); await this.sendPattern(); }
  },
  // ¿lo que genera el equipo es lo que está abierto en el Studio?
  esEse() { const a = this.devPat || this.env, p = Ed.p; return !!(a && p && a.n === p.n && a.cycle === p.cycle && a.d.length >= p.n && p.d.slice(0, p.n).every((v, i) => v === a.d[i])); },
  probarUi() {
    const p = Ed.p, igual = this.connected && this.esEse(), t = p ? `▶ Probar ${patName(p)}` : '', a = $('#lvSendPat'), b = $('#sbProbar');
    setT(a, t); setT(b, t); a.classList.toggle('hidden', !p || igual); a.classList.toggle('pri', !!Ed.elegido || !this.connected);
    b.classList.toggle('hidden', !p || igual || !Ed.elegido || ['live', 'gen', 'cap'].includes(View.cur) || $('#connBtn').disabled || ['boot', 'fab'].includes(Link.kind));
    $('#lvRun').classList.toggle('hidden', !this.connected); $('#lvStop').classList.toggle('hidden', !this.connected);
  },
  ui() {
    this.probarUi();
    $('#lvRun').disabled = !this.connected || this.running;
    $('#lvStop').disabled = !this.connected || !this.running;
  },
  attach(kind) {             // lo llama Link al reconocer el equipo
    this.yc = kind === 'tl'; this.connected = true; this.hello = true; this.follow = !this.yc; this.ui();
    $('#lvDevName').textContent = this.yc ? '· YC600 Trigger Lab' : '· Arduino Studio Live';
    $('#lvModes').style.display = this.yc ? '' : 'none'; $('#lvHelp').classList.add('hidden'); $('#lvSwRow').classList.toggle('hidden', this.yc); $('#v-live').classList.toggle('yc', this.yc); $('#v-live').classList.add('con'); Eq.olvidar(); Eq.modo(es('FIJO'));
    $('#lvHz').closest('.card').style.display = this.yc ? 'none' : '';   /* el cálculo de Hz es solo para el firmware de fábrica */
    if (this.yc) {
      this.getN = 0; this.cmd('CFG');                         /* lee escala, vista e idioma del equipo; no los pisa */
      clearInterval(this.syncT); this.syncT = setInterval(() => {
        // cuatro preguntas seguidas sin respuesta. No alcanza con el reloj: con la pestaña de fondo o un aviso abierto el navegador frena todo
        if (this.connected && !Link.hold && !Fw.updating && Link.kind === 'tl' && Link.miss >= 4 && performance.now() - (Link.lastRx || 0) > 2500) return Link.relink();
        if (this.connected && !this.polling && !Link.hold) this.askST();
      }, 700);
      this.cmd('ST'); const q = this.pend; this.pend = null; if (q && performance.now() - q[1] < 90000) setTimeout(q[0], 900);   /* venía de «Probar» */
    } else { this.sendPattern(); this.cmd('R ' + this.rpm); this.cmd('G'); this.running = true; this.ui(); }
  },
  detach() {
    $('#sbHall').textContent = '—'; $('#mdHall').textContent = '—'; $('#lvHelp').classList.remove('hidden');
    this.poll(false); clearInterval(this.syncT); this.ck = this.sy = this._fo = null; this.devFlt = this.devTooth = this.inv = 0; $('#lvModes').style.display = 'none'; $('#lvSwRow').classList.remove('hidden'); $('#v-live').classList.remove('yc', 'con'); $('#lvDevName').textContent = ''; Eq.olvidar();
    $('#lvHz').closest('.card').style.display = '';
    this.devPat = this.env = null; this.pid = null; this._m = null; this.follow = false; this.devRpm = null; this.igf = null; this._igf = null; this.axOK = false; this.aux = { 3: { m: 0, p: 0, q: 0, s: 0 }, 6: { m: 0, p: 0, q: 0, s: 0 } };
    this.ph = [0, 0]; this.pf = [0, 0]; this.phOK = false; this.phUi();
    this.connected = this.running = false; this.yc = false; this.axUi(); this.show();
    this.ui();
  },
  onLine(l) {
    let cf;
    if (l.startsWith('SCR ')) return Eq.onScr(l);
    if (l === 'ERR orden' && Eq.nuevo === null) { Eq.nuevo = false; return; }                     /* firmware anterior a 1.7 */
    if (l === 'OK KEY') return;
    if ((cf = l.match(/^CFG lang=(\d) auto=(\d) cal=(-?\d+) view=(\d) tdiv=(\d+)/))) {
      $('#mdLang').value = cf[1]; $('#mdAuto').checked = cf[2] === '1'; $('#mdCal').value = this.devCal = +cf[3]; $('#mdView').value = cf[4];
      if ([...$('#lvTdiv').options].some(o => o.value === cf[5])) $('#lvTdiv').value = cf[5];
      const vb = l.match(/vrb=(\d)/); if (vb) $('#mdVrb').checked = vb[1] === '1';
      const vi = l.match(/ inv=([0-9A-F]+)/); if (vi) this.inv = parseInt(vi[1], 16);
      const ig = l.match(/igf=(\d+),(\d+),(\d+),(\d)/);
      if (ig) { if (+ig[1]) $('#mdIgf').value = ig[1]; $('#mdIgfPh').value = ig[2]; $('#mdIgfW').value = ig[3]; $('#mdIgfInv').checked = ig[4] === '1'; this.igf = { cyl: +ig[1], ph: +ig[2], w: +ig[3], inv: +ig[4] }; this.igfUi(); }
      $('#axCard').classList.toggle('hidden', !ig); $('#v-live').classList.toggle('noaux', !ig); this.axUi();                /* firmware anterior a 1.4: sin IGF ni auxiliares */
      return;
    }
    if (l.startsWith('STUDIO-LIVE')) {
      this.hello = true;
      const m = l.match(/rpm=(\d+).*?mode=(\w+)/);
      // RPM real del equipo: en los modos de prueba siempre; en RPM fija también, salvo si el usuario la acaba de
      // cambiar aquí (así el Studio sigue los botones ◀ ▶ del equipo, incluido 0 rpm)
      // solo cuando la RPM del equipo cambió por su cuenta (botones ◀ ▶), no por diferir de la que pidió el Studio
      const devR = m ? +m[1] : null, devMoved = m && (this.devRpm == null || devR !== this.devRpm);   /* la primera vez: al conectar toma la del equipo */
      if (m) this.devRpm = devR;
      const follow = devMoved && this.yc && !this.polling && !this.sweep && performance.now() - (this.rpmUserT || 0) > 1500 && devR !== this.rpm;
      if (m && (this.polling || follow)) { this.rpm = +m[1]; if (+$('#lvRpm').value !== this.rpm) $('#lvRpm').value = this.rpm; if (document.activeElement !== $('#lvRpmN') && +$('#lvRpmN').value !== this.rpm) $('#lvRpmN').value = this.rpm; this.updateHz(); setT($('#mdNow'), `${MODO[m[2]] || m[2]} · ${m[1]} rpm`); }
      this.devMode_ = m ? m[2] : this.devMode_; if (m) Eq.modo(m[2]);
      const run = l.match(/run=(\d)/); if (run) { this.running = run[1] === '1'; this.ui(); }
      const ix = l.match(/idx=(\d+)/), pd = l.match(/pid=(\d+)/), sl = l.match(/slot=(\d+)/);
      if (this.yc && m && performance.now() - (this.mdUserT || 0) > 900) this.poll(m[2] !== es('FIJO'));     /* modo elegido con los botones del equipo */
      const at = l.match(/ at=(\d+) t=(\d+) r16=(\d+)/);
      this.calUi();
      if (at) this.sync(+at[1] / 100, +at[2], +at[3] / 16, l.length);
      else if (ix && this.stT) { const p = this.cur(); if (p) this.near(+ix[1] - 0.5 + (performance.now() - this.stT) / 2000 * this.sps(this.rpm, p), p.n, 0.4); }   /* firmware anterior a 1.6.3 */
      if (sl) this.devSlot = +sl[1];
      const hv = l.match(/hv=(\d+)/);
      if (hv) { this.hallMv = +hv[1]; const t = this.hallMv ? fmt(this.hallMv / 1000, 1) + ' V' : '—'; setT($('#sbHall'), t); setT($('#mdHall'), t); this.igfUi(); }
      const td = l.match(/tdiv=(\d+) view=(\d)/);
      if (td && performance.now() - (this.tdivUserT || 0) > 1500) {
        if (document.activeElement !== $('#lvTdiv') && $('#lvTdiv').value !== td[1] && [...$('#lvTdiv').options].some(o => o.value === td[1])) $('#lvTdiv').value = td[1];
        if (document.activeElement !== $('#mdView') && $('#mdView').value !== td[2]) $('#mdView').value = td[2];
      }
      const fm = l.match(/flt=([0-9A-F]+) cam=(-?\d+)/);
      if (fm) {
        this.devFlt = parseInt(fm[1], 16); this.devCam = +fm[2]; setT($('#flNow'), this.devFlt ? 'activas en el equipo' : '');
        this.devTooth = +((l.match(/ tooth=(\d+)/) || [])[1] || 0); const iv = l.match(/ inv=([0-9A-F]+)/); if (iv) this.inv = parseInt(iv[1], 16);
        if (performance.now() - (this.flUserT || 0) > 1500) {      /* las casillas siguen lo que se cambie en el equipo */
          $$('[data-fl]').forEach(c => { const on = !!(this.devFlt & this.FL[c.dataset.fl]); if (c.checked !== on) c.checked = on; });
          const t = $('#flTooth'); if (document.activeElement !== t && +t.value !== this.devTooth) t.value = this.devTooth;
        }
      }
      const pm = l.match(/ ph=(-?\d+),(-?\d+) pf=(-?\d+),(-?\d+)/);
      if (pm) { this.phOK = true; this.pf = [+pm[3], +pm[4]]; if (performance.now() - (this.phUserT || 0) > 1500) this.ph = [+pm[1], +pm[2]]; }
      this.phUi();
      const am = l.match(/ aux=(\d),(-?\d+),(-?\d+),(\d)\/(\d),(-?\d+),(-?\d+),(\d)/);
      if (am) {
        this.axOK = true; const idle = performance.now() - (this.axUserT || 0) > 1500;
        [3, 6].forEach((ch, i) => { const [m, p, q, s] = am.slice(1 + 4 * i, 5 + 4 * i).map(Number), a = this.aux[ch]; if (idle) { this.aux[ch] = { m, p, q, s }; if (m) this.axMem[ch][m] = [p, q]; } else if (a.m === m) a.s = s; });
        const ig = l.match(/ igf=(\d)/); if (idle && ig && this.igf && this.igf.cyl !== +ig[1]) this.cmd('CFG');       /* el IGF cambió en el equipo */
      }
      if (fm) this.axUi();
      if (pd && this.yc) { const k = +pd[1]; if (this.pid !== k) { this.pid = k; this.getN = (this.getN || 0) + 1; this.cmd('GET'); } }
      if (m || ix) return;
    }
    let mm;
    if ((mm = l.match(/^OK PHFIX (\d+)/))) { this.pid = null; this.phUserT = 0; toast(`Desfase fijado. Quedó en Mis patrones, posición ${mm[1]}.`, 'ok', 5000); Fw.readPats(); return; }
    if ((mm = l.match(/^ERR PHFIX (.*)/))) { toast('No se pudo fijar: ' + mm[1], 'bad', 6000); return; }
    if ((mm = l.match(/^OK P \d+ pid=(\d+)/))) { this.pid = +mm[1]; this.devPat = null; this._m = null; this.show(); }
    if ((mm = l.match(/^PAT (\d+) (\d+) ([0-9A-Fa-f]+)/))) {
      if (!this.getN) return;                   /* respuesta a GETS (un patrón guardado que se abre en el editor): no es lo que genera el equipo */
      this.getN--;
      const cyc = +mm[1], n = +mm[2], hx = mm[3], d = [];
      for (let i = 0; i < n; i++) { const c = parseInt(hx.substr(i * 2, 2), 16); d.push(((c & 7) << 3) | ((c >> 3) & 7)); }
      this._pendingPat = { zh: '', en: '', n, d, cycle: cyc, freq: 10, volt: 1.25 };
      return;
    }
    if ((mm = l.match(/^NAME (.*)\|(.*)$/)) && this._pendingPat) {
      const p = this._pendingPat; this._pendingPat = null;
      p.en = mm[1].trim();
      const ed = Ed.p, same = ed && ed.n === p.n && ed.cycle === p.cycle && ed.d.slice(0, ed.n).join() === p.d.join();
      this.devPat = same ? null : p; this._m = null; this.show();
      if (!same) this.log(`El equipo cambió a: ${p.en} (${mm[2]}).`);
      return;
    }
    if (!l.startsWith('OK R')) this.log('← ' + l);
  },
  devMode(md) {
    this.stT = performance.now();
    if (!this.connected || !this.yc) return;
    const v = id => Math.max(0, Math.round(+$(id).value || 0));
    const c = { ramp: `RAMP ${v('#mdRampT')} ${v('#mdRampR')}`, sweep: `SWEEP ${v('#mdSwA')} ${v('#mdSwB')} ${v('#mdSwR')}`,
      idle: `IDLE ${v('#mdIdC')} ${v('#mdIdA')} ${Math.round((+$('#mdIdT').value || 2) * 1000)}`, crank: `CRANK ${v('#mdCrR')} ${v('#mdCrC')}`, fix: `R ${this.rpm}` }[md];
    this.sweep = null;
    this.cmd(c);
    this.mdUserT = performance.now(); this.poll(md !== 'fix');
  },
  // en los modos de prueba la RPM cambia sola: se pregunta 4 veces por segundo
  poll(on) {
    if (on === !!this.polling) return;
    clearInterval(this.pollT); this.polling = on;
    if (on) this.pollT = setInterval(() => { if (this.connected && !Link.hold) this.askST(); }, 250); else setT($('#mdNow'), '');
  },
  askST() { this.stT = performance.now(); Link.miss++; this.cmd('ST'); },
  async cmd(c) {
    if (!this.connected) return;
    try { await Link.write(c + '\n'); if (!/^(R|SCR|KEY) /.test(c) && !['ST', 'GET'].includes(c)) this.log('→ ' + (c.length > 60 ? c.slice(0, 60) + '…' : c)); }
    catch (e) { this.log('Error al escribir: ' + e.message); }
  },
  async sendPattern(p = Ed.p) {
    if (!p || !this.connected) return;
    // El firmware usa orden de canal (bit0 = CH1 … bit5 = CH6) para sacar CH1..CH6 por D2..D7
    const hex = p.d.slice(0, p.n).map(v => { let o = 0; for (let ch = 1; ch <= 6; ch++) if (Core.bit(v, ch)) o |= 1 << (ch - 1); return o.toString(16).padStart(2, '0'); }).join('');
    await this.cmd(`P ${p.cycle} ${p.n} ${hex}`);
    this.devPat = null; this._m = null; this.env = { n: p.n, cycle: p.cycle, d: p.d.slice(0, p.n) };
  },
  onPattern() {
    this._m = null;
    if (View.cur === 'live') this.show();
    if (!this.connected || !$('#lvAuto').checked || !this.follow) return;
    clearTimeout(this.sendT); this.sendT = setTimeout(() => this.sendPattern(), 250);
  },
  async disconnect() { await Link.disconnect(); },
};

/* ===================== laboratorio: investigar el YC600 ===================== */
const STM32_PID = {
  0x410: 'STM32F103 densidad media (o GD32F103 / CH32F103 compatible)', 0x412: 'STM32F103 baja densidad', 0x414: 'STM32F103 alta densidad',
  0x418: 'STM32F105/107', 0x420: 'STM32F100 (value line)', 0x428: 'STM32F100 alta densidad', 0x430: 'STM32F103 XL',
  0x440: 'STM32F030x8 / F051 (el YC600 usa STM32F030C8T6)', 0x444: 'STM32F030x4/x6', 0x445: 'STM32F042 / F070x6', 0x448: 'STM32F070xB / F072', 0x442: 'STM32F030xC / F09x',
  0x422: 'STM32F302/303', 0x432: 'STM32F373', 0x438: 'STM32F334', 0x439: 'STM32F301',
  0x413: 'STM32F405/407', 0x419: 'STM32F42x/43x', 0x423: 'STM32F401xB/C', 0x433: 'STM32F401xD/E', 0x431: 'STM32F411',
  0x466: 'STM32G030/031/041', 0x460: 'STM32G070/071/081', 0x468: 'STM32G431', 0x415: 'STM32L4',
};
const FLASH_SIZE_REG = pid => ([0x410, 0x412, 0x414, 0x418, 0x420, 0x428, 0x430].includes(pid) ? 0x1FFFF7E0
  : [0x440, 0x444, 0x445, 0x448, 0x442, 0x422, 0x432, 0x438, 0x439].includes(pid) ? 0x1FFFF7CC
  : [0x413, 0x419, 0x423, 0x433, 0x431].includes(pid) ? 0x1FFF7A22 : 0x1FFF75E0);

const Lab = {
  port: null, rx: [], reader: null, writer: null, seq: null, pid: null, busy: false, closing: false,
  init() {
    $('#labChip').onclick = () => this.run(() => this.chip());
    $('#labReset').onclick = () => this.run(() => this.resetLine());
    $$('[data-rst]').forEach(b => (b.onclick = () => this.log(`Observación del usuario en la prueba de reset: ${b.dataset.rst}`)));
    $('#labHotA').onclick = () => this.run(() => this.hot(+$('#labHzA').value), true);
    $('#labHotB').onclick = () => this.run(() => this.hot(+$('#labHzB').value), true);
    $$('[data-hot]').forEach(b => (b.onclick = () => this.log(`Observación del usuario tras la recarga en caliente: ${b.dataset.hot.toUpperCase()}`)));
    $('#labAccept').onchange = e => ($('#labScanGo').disabled = !e.target.checked);
    $('#labScanGo').onclick = () => this.run(() => this.scan(), true);
    $('#labCopy').onclick = async () => { try { await navigator.clipboard.writeText($('#labLog').textContent); toast('Informe copiado. Péguelo en el chat.'); } catch { toast('Seleccione el texto a mano.', 'warn'); } };
    $('#labClr').onclick = () => ($('#labLog').textContent = '');
    if (!('serial' in navigator)) { $('#labChip').disabled = true; this.log('Este navegador no permite USB: use Chrome o Edge.'); }
  },
  log(s) { const el = $('#labLog'); el.textContent += s + '\n'; el.scrollTop = el.scrollHeight; },
  hex: a => a.map(b => b.toString(16).padStart(2, '0')).join(' '),
  // usesDev = la prueba usa la conexión normal de la pestaña "Enviar al YC600" (no abrir ni cerrar puerto propio)
  async run(fn, usesDev = false) {
    if (this.busy) return toast('Espere a que termine la prueba en curso.', 'warn');
    this.busy = true;
    try { await fn(); } catch (e) { this.log('ERROR: ' + e.message); toast(e.message, 'bad', 6000); }
    finally { this.busy = false; if (!usesDev) await this.close(); }
  },
  // ---- puerto propio (para el modo bootloader 8E1) ----
  async pickPort() {
    await Link.disconnect();
    const known = await navigator.serial.getPorts();
    const ch340 = known.filter(p => (p.getInfo?.().usbVendorId) === 0x1a86);
    return ch340.length === 1 ? ch340[0] : known.length === 1 ? known[0] : navigator.serial.requestPort({ filters: [{ usbVendorId: 0x1a86 }] });
  },
  async open(opts) {
    if (!this.port) this.port = await this.pickPort();
    await this.port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, bufferSize: 4096, ...opts });
    this.closing = false; this.rx = [];
    this.writer = this.port.writable.getWriter();
    (async () => {
      while (this.port && this.port.readable && !this.closing) {
        this.reader = this.port.readable.getReader(); let closed = false;
        try { for (;;) { const { value, done } = await this.reader.read(); if (done) { closed = true; break; } if (value) this.rx.push(...value); } }
        catch (e) { /* error de paridad u otro: se ignora */ } finally { try { this.reader.releaseLock(); } catch {} }
        if (closed || this.closing) break;
        await sleep(20);
      }
    })();
  },
  async close() {
    if (!this.port || !this.writer) return;
    this.closing = true;
    try { await this.reader?.cancel(); } catch {}
    try { this.writer.releaseLock(); } catch {}
    try { await this.port.close(); } catch {}
    this.writer = this.reader = null;
  },
  async send(bytes) { this.rx = []; await this.writer.write(new Uint8Array(bytes)); },
  async waitBytes(n, ms) { const t0 = performance.now(); while (performance.now() - t0 < ms) { if (this.rx.length >= n) return this.rx.slice(0, n); await sleep(5); } return this.rx.slice(); },
  async sig(o) { await this.port.setSignals(o); },
  // ---- 1. identificar el chip por el bootloader de fábrica ----
  SEQS: (() => {
    const out = [{ name: 'sin tocar DTR/RTS (por si ya está en modo cargador)', none: true }];
    for (const boot of ['requestToSend', 'dataTerminalReady']) for (const bootOn of [true, false]) for (const rstOn of [true, false]) {
      const rst = boot === 'requestToSend' ? 'dataTerminalReady' : 'requestToSend';
      out.push({ boot, bootOn, rst, rstOn, name: `${boot === 'requestToSend' ? 'RTS' : 'DTR'}=BOOT0(${bootOn ? 'activo' : 'invertido'}) · ${rst === 'requestToSend' ? 'RTS' : 'DTR'}=RESET(${rstOn ? 'activo' : 'invertido'})` });
    }
    return out;
  })(),
  async enter(q) {
    if (q.none) return;
    await this.sig({ [q.boot]: q.bootOn, [q.rst]: q.rstOn }); await sleep(120);
    await this.sig({ [q.rst]: !q.rstOn }); await sleep(250);
  },
  async leave(q) {
    if (!q || q.none) return;
    await this.sig({ [q.boot]: !q.bootOn, [q.rst]: q.rstOn }); await sleep(120);
    await this.sig({ [q.rst]: !q.rstOn }); await sleep(300);
  },
  async cmdBL(c, extraN, ms = 400) { // orden de bootloader con su complemento
    await this.send([c, c ^ 0xff]);
    return this.waitBytes(extraN, ms);
  },
  async chip() {
    $('#labChipRes').textContent = 'Probando…';
    this.log('=== 1. Identificar microcontrolador ===');
    await this.open({ parity: 'even' });
    let found = null;
    for (const q of this.SEQS) {
      await this.enter(q);
      await this.send([0x7f]);
      const r = await this.waitBytes(1, 200);
      this.log(`  ${q.name}: ${r.length ? this.hex(r) : 'sin respuesta'}`);
      if (r[0] === 0x79 || r[0] === 0x1f) { found = q; break; }
      await this.leave(q);
    }
    if (!found) {
      this.log('Resultado: el STM32 no entró a su cargador de fábrica por DTR/RTS: en esta placa esas líneas no parecen conectadas a BOOT0/RESET.');
      this.log('Opciones: (a) poner BOOT0 (pata 44 del STM32F030C8) en alto con 10 kΩ a 3,3 V al encender y repetir esta prueba; (b) usar un ST-Link por SWD (posiblemente el conector J2). Ver docs/INVESTIGACION.md.');
      $('#labChipRes').innerHTML = '<span style="color:var(--acc)">El cargador no se activó por USB.</span> Su YC600 lleva un STM32F030C8T6: se puede entrar con BOOT0 a mano o por SWD (vea la guía).';
      await this.restoreNormal(null);
      return;
    }
    this.seq = found;
    const id = await this.cmdBL(0x02, 5);
    this.log('  Get ID: ' + this.hex(id));
    const pid = id[0] === 0x79 && id[1] === 1 ? (id[2] << 8) | id[3] : null;
    this.pid = pid;
    const ver = await this.cmdBL(0x01, 5);
    this.log('  Versión del bootloader: ' + this.hex(ver));
    const get = await this.cmdBL(0x00, 16);
    this.log('  Órdenes soportadas: ' + this.hex(get));
    await this.send([0x11, 0xee]);
    const rd = await this.waitBytes(1, 300);
    const readable = rd[0] === 0x79;
    this.log('  Lectura de memoria: ' + (readable ? 'PERMITIDA (se puede respaldar el firmware original)' : 'BLOQUEADA (protección de lectura activa)'));
    if (readable) { await this.send([0x08, 0, 0, 0, 0x08]); await this.waitBytes(1, 300); await this.send([0x0f, 0xf0]); await this.waitBytes(17, 400); }
    const name = pid != null ? (STM32_PID[pid] || 'desconocido') : '¿?';
    this.log(`Resultado: PID 0x${pid != null ? pid.toString(16) : '??'} → ${name}. Arranque con: ${found.name}.`);
    $('#labChipRes').innerHTML = `Chip: <b style="color:var(--ok)">${name}</b> (PID 0x${pid != null ? pid.toString(16) : '??'})<br>Lectura del firmware: <b style="color:${readable ? 'var(--ok)' : 'var(--bad)'}">${readable ? 'permitida' : 'bloqueada'}</b>`;
    if (readable) {
      const b = h('button', { class: 'btn pri sm', style: 'margin-top:8px', onclick: () => this.run(() => this.backup()) }, 'Respaldar firmware original (.bin)');
      $('#labChipRes').append(h('br'), b);
    }
    await this.restoreNormal(found);
  },
  async restoreNormal(q) {
    await this.leave(q || this.SEQS[1]);
    try { await this.sig({ dataTerminalReady: false, requestToSend: false }); } catch {}
    await this.close();
    await sleep(300);
    await this.open({ parity: 'none' });
    await this.sig({ dataTerminalReady: false, requestToSend: false });
    await sleep(2500); // el YC600 tarda en arrancar (pantalla) después de un reset
    let ok = false;
    for (let k = 0; k < 8 && !ok; k++) { await this.send(Core.PROBE); const r = await this.waitBytes(11, 700); ok = !!(Core.parseReply(r) || {}).ok; }
    this.log(ok ? 'El YC600 volvió a su modo normal y responde.' : 'El YC600 no responde en modo normal: apáguelo y enciéndalo.');
    if (!ok) toast('Apague y encienda el YC600 para que vuelva a su modo normal.', 'warn', 7000);
  },
  async readMem(addr, n) {
    await this.send([0x11, 0xee]); if ((await this.waitBytes(1, 300))[0] !== 0x79) throw new Error('lectura rechazada');
    const a = [(addr >>> 24) & 255, (addr >>> 16) & 255, (addr >>> 8) & 255, addr & 255];
    await this.send([...a, a[0] ^ a[1] ^ a[2] ^ a[3]]); if ((await this.waitBytes(1, 300))[0] !== 0x79) throw new Error('dirección rechazada');
    await this.send([n - 1, (n - 1) ^ 0xff]);
    const r = await this.waitBytes(n + 1, 800);
    if (r[0] !== 0x79 || r.length < n + 1) throw new Error('lectura incompleta');
    return r.slice(1, n + 1);
  },
  async backup() {
    this.log('=== Respaldo del firmware original (solo lectura) ===');
    await this.open({ parity: 'even' });
    await this.enter(this.seq); await this.send([0x7f]); await this.waitBytes(1, 200);
    let kb = 64;
    try { const f = await this.readMem(FLASH_SIZE_REG(this.pid), 2); kb = f[0] | (f[1] << 8); } catch (e) { this.log('  No se pudo leer el tamaño de flash; se asumen 64 KB.'); }
    if (!(kb > 0 && kb <= 2048)) kb = 64;
    this.log(`  Flash: ${kb} KB`);
    const total = kb * 1024, out = new Uint8Array(total);
    for (let off = 0; off < total; off += 256) {
      out.set(await this.readMem(0x08000000 + off, 256), off);
      if (off % 4096 === 0) $('#labChipRes').lastChild.textContent = `Leyendo… ${Math.round(off / total * 100)}%`;
    }
    const blob = new Blob([out], { type: 'application/octet-stream' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `yc600-firmware-original-${kb}KB.bin` }); document.body.append(a); a.click(); a.remove();
    $('#labChipRes').lastChild.textContent = 'Respaldo listo ✓ (descargado)';
    this.log(`  Listo: ${total} bytes guardados. Guarde este archivo en un lugar seguro: permite volver al firmware original.`);
    await this.restoreNormal(this.seq);
  },
  // ---- 1b. ¿qué línea (DTR o RTS) reinicia el micro? ----
  async resetLine() {
    this.log('=== 1b. ¿Qué línea reinicia el YC600? ===');
    this.log('Mire la pantalla del equipo: se avisará cuándo observar.');
    await this.open({ parity: 'none' });
    await this.sig({ dataTerminalReady: false, requestToSend: false });
    await sleep(2500);
    const alive = async () => { for (let k = 0; k < 3; k++) { await this.send(Core.PROBE); if ((Core.parseReply(await this.waitBytes(11, 500)) || {}).ok) return true; } return false; };
    if (!(await alive())) { this.log('El equipo no responde en modo normal: apáguelo, enciéndalo y repita.'); return; }
    const res = {};
    for (const [line, key] of [['DTR', 'dataTerminalReady'], ['RTS', 'requestToSend']]) {
      this.log(`  Activando solo ${line} durante 2 s… (¿se apagó o reinició la pantalla?)`);
      $('#labResetRes').textContent = `Probando ${line}: mire la pantalla del YC600…`;
      await this.sig({ [key]: true });
      await sleep(400);
      const during = await alive();
      await sleep(1600);
      await this.sig({ [key]: false });
      await sleep(2500);
      const after = await alive();
      res[line] = !during;
      this.log(`  ${line}: ${during ? 'el equipo siguió respondiendo (no es reset)' : 'el equipo dejó de responder mientras estaba activa → probablemente va al RESET'}${after ? '' : ' · después no respondió: apáguelo y enciéndalo'}`);
    }
    const r = Object.entries(res).filter(([, v]) => v).map(([k]) => k);
    const msg = r.length === 1 ? `${r[0]} parece estar conectado al RESET del micro.` : r.length ? 'Las dos líneas afectan al equipo.' : 'Ninguna línea reinicia el equipo.';
    this.log('Resultado: ' + msg);
    $('#labResetRes').innerHTML = `<b>${msg}</b> Marque abajo lo que vio en la pantalla.`;
  },
  // ---- 2. recarga en caliente ----
  async hot(hz) {
    if (!Dev.connected) throw new Error('Conecte primero el YC600 con firmware de fábrica (botón Conectar, arriba).');
    if (!Ed.p) throw new Error('No hay patrón en el editor.');
    const slot = clamp(+$('#labSlot').value || 1, 1, 99);
    const p = { ...clonePat(Ed.p), freq: clamp(Math.round(hz) || 10, 1, 8000) };
    this.log(`=== 2. Recarga en caliente: posición ${slot} con ${p.freq} Hz ===`);
    const r = await Dev.xfer(Core.buildDownloadFrame(p, slot, {}), 2000);
    this.log('  Respuesta: ' + (r ? r.kind : 'sin respuesta') + '. Observe el equipo y marque qué pasó.');
  },
  // ---- 3. buscar órdenes ocultas ----
  async scan() {
    if (!Dev.connected) throw new Error('Conecte primero el YC600 con firmware de fábrica (botón Conectar, arriba).');
    const mode = $$('input[name=labScan]').find(r => r.checked).value;
    const list = mode === 'hello'
      ? [{ cmd: 1, data: [] }, ...Array.from({ length: 16 }, (_, i) => ({ cmd: 1, data: [i] }))]
      : Array.from({ length: 64 }, (_, i) => i).filter(c => c !== 1 && c !== 6).map(cmd => ({ cmd, data: [0] }));
    this.log(`=== 3. Búsqueda de órdenes (${mode === 'hello' ? 'variantes del saludo' : 'órdenes 00–3F'}) ===`);
    const found = [];
    for (let i = 0; i < list.length; i++) {
      const { cmd, data } = list[i];
      $('#labScanProg').textContent = `${i + 1}/${list.length}`;
      const fr = Core.buildFrame(cmd, data);
      const r = await Dev.xfer(fr, 450);
      const tag = `orden ${cmd.toString(16).padStart(2, '0')} datos [${this.hex(data)}]`;
      const raw = r && r.frame ? r.frame : Dev.buf.slice();
      this.log(`  ${tag} → ${raw.length ? this.hex(raw) : 'sin respuesta'}`);
      if (raw.length && !(cmd === 1 && r && r.kind === 'hello' && data[0] === 1)) found.push(`${tag} → ${this.hex(raw)}`);
      if (i % 6 === 5 || i === list.length - 1) {
        const alive = await Dev.xfer(Core.PROBE, 700);
        if (!alive || alive.kind !== 'hello') { this.log(`  ¡El equipo dejó de responder después de “${tag}”! Apáguelo y enciéndalo y avise.`); break; }
      }
      await sleep(80);
    }
    this.log(`Resultado: ${found.length ? 'respuestas nuevas en: ' + found.join('; ') : 'ninguna orden nueva respondió.'}`);
    $('#labScanProg').textContent = 'terminado';
  },
};

/* ===================== firmware abierto YC600-OPEN (F0 Explorador) ===================== */
const FW_APP = (() => { const b64 = '__FWAPP__', ver = '__FWVER__'; if (b64.startsWith('__')) return null; const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return { bin: u, version: ver }; })();
const F0_PINS = [
  ['PA0', 10], ['PA1', 11], ['PA2', 12], ['PA3', 13], ['PA4', 14], ['PA5', 15], ['PA6', 16], ['PA7', 17], ['PA8', 29], ['PA11', 32], ['PA12', 33], ['PA15', 38],
  ['PB0', 18], ['PB1', 19], ['PB2', 20], ['PB3', 39], ['PB4', 40], ['PB5', 41], ['PB6', 42], ['PB7', 43], ['PB8', 45], ['PB9', 46], ['PB10', 21], ['PB11', 22],
  ['PB12', 25], ['PB13', 26], ['PB14', 27], ['PB15', 28], ['PC13', 2], ['PC14', 3], ['PC15', 4], ['PF0', 5], ['PF1', 6], ['PF6', 35], ['PF7', 36],
].sort((a, b) => a[1] - b[1]);
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return (c ^ 0xffffffff) >>> 0;
}
const Fw = {
  port: null, reader: null, writer: null, closing: false, buf: '', waiters: [], connected: false, mon: false,
  cls: {}, notes: store.get('yc600s.pinmap', {}),
  init() {
    const sel = $('#fwPin');
    F0_PINS.forEach(([n, l]) => sel.append(h('option', { value: n }, `${n} (pata ${l})`)));
    $('#fwConnect').onclick = e => (Link.kind ? Link.disconnect() : Link.connect({ all: e.shiftKey }));
    $('#fwOutTest').onclick = () => this.outTest();
    for (const [pin, leg] of [['PB1', 19], ['PB8', 45], ['PB9', 46]]) {
      const st = h('span', { class: 'kv small muted', id: 'aux' + pin }, '');
      const b = (lab, m) => h('button', { class: 'btn sm', 'data-aux': pin, onclick: async e => {
        const me = e.currentTarget, r = await this.cmd(`IO ${pin} ${m}`, /^(OK IO|ERR)/, 2000), ok = r.find(l => l.startsWith('OK IO'));
        st.textContent = ok ? `${lab.toLowerCase()} · lee ${ok.split('lee=')[1]}` : (r.at(-1) || 'sin respuesta');
        $$(`[data-aux=${pin}]`).forEach(x => x.classList.toggle('on', x === me && !!ok));
      } }, lab);
      $('#fwAux').append(h('div', { class: 'row', style: 'gap:6px' }, h('b', { style: 'width:110px' }, `${pin} (pata ${leg})`), b('Bajo', '0'), b('Alto', '1'), b('Libre', 'Z'), st));
    }
    $('#fwOutEnd').onclick = () => this.outEnd();
    $('#fwI2C').onclick = () => this.cmd('I2C', /^(OK I2C|ERR)/, 15000).then(r => this.log(r.at(-1)));
    $('#fwDump').onclick = () => this.dump();
    $('#fwScan').onclick = () => this.scan();
    $('#fwWalk').onclick = () => { this.send(`WALK ${Math.round((+$('#fwWalkS').value || 4) * 1000)}`); };
    $('#fwStop').onclick = () => { if (this.mon) this.toggleMon(); else this.send('STOP'); $('#fwWalkNow').textContent = ''; };
    $('#fwMon').onclick = () => this.toggleMon();
    $('#fwWiz').onclick = () => this.wizStart();
    $('#fwWizEnd').onclick = () => this.wizEnd();
    $('#fwWizOk').onclick = () => { const v = $('#fwWizTxt').value.trim(); if (v) { $('#fwWizTxt').value = ''; this.wizMark(v); } };
    $('#fwWizTxt').addEventListener('keydown', e => { if (e.key === 'Enter') $('#fwWizOk').click(); });
    const bb = $('#fwBtnBtns');
    ['Arriba', 'Abajo', 'Izquierda', 'Derecha', 'OK', 'Atrás', 'Menú', 'Inicio/Parar'].forEach(c => bb.append(h('button', { class: 'btn sm', onclick: () => this.btnMark('botón ' + c) }, c)));
    $('#fwBtnOk').onclick = () => { const v = $('#fwBtnTxt').value.trim(); if (v) { $('#fwBtnTxt').value = ''; this.btnMark('botón ' + v); } };
    $('#fwBtnTxt').addEventListener('keydown', e => { if (e.key === 'Enter') $('#fwBtnOk').click(); });
    const wb = $('#fwWizBtns');
    ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6'].forEach(c => wb.append(h('button', { class: 'btn sm', onclick: () => this.wizMark('salida ' + c) }, c)));
    wb.append(h('button', { class: 'btn sm', onclick: () => this.wizMark('LED') }, 'Solo un LED'));
    wb.append(h('button', { class: 'btn sm ghost', onclick: () => this.wizMark('') }, 'Nada'));
    $$('[data-pm]').forEach(b => (b.onclick = () => this.send(`P ${$('#fwPin').value} ${b.dataset.pm}`)));
    $('#fwTog').onclick = () => this.send(`T ${$('#fwPin').value} ${clamp(+$('#fwHz').value || 10, 1, 500)}`);
    $('#fwSend').onclick = () => { const v = $('#fwCmd').value.trim(); if (v) { this.send(v); $('#fwCmd').value = ''; } };
    $('#fwCmd').addEventListener('keydown', e => { if (e.key === 'Enter') $('#fwSend').click(); });
    $('#fwClr').onclick = () => ($('#fwLog').textContent = '');
    $('#fwPatsRead').onclick = () => this.readPats();
    $('#fwPutDest').onchange = () => ($('#fwPutNum').style.display = $('#fwPutDest').value === 'num' ? '' : 'none');
    $('#fwPatGo').onclick = async () => { if (this.psel) { const r = await this.cmd('SLOT ' + this.psel, /^(OK SLOT|ERR)/, 3000); toast(r.some(l => l.startsWith('OK')) ? 'El equipo está generando la posición ' + this.psel : 'No se pudo cargar', r.some(l => l.startsWith('OK')) ? 'ok' : 'bad'); } };
    $('#fwPatOpen').onclick = () => this.openPat();
    $('#fwPatDel').onclick = async () => {
      if (!this.psel || this.psel >= 301) return;
      if (!confirm(`¿Borrar la posición ${this.psel} del equipo?`)) return;
      const r = await this.cmd('DEL ' + this.psel, /^(OK DEL|ERR)/, 4000);
      toast(r.some(l => l.startsWith('OK')) ? 'Borrado' : 'No se pudo borrar', r.some(l => l.startsWith('OK')) ? 'ok' : 'bad'); this.readPats();
    };
    $('#fwPut').onclick = () => this.putPat();
    $('#fwUpd').onclick = async () => FW_APP ? await Com.puede() && this.update(FW_APP.bin, FW_APP.version) : toast('Este Studio no trae firmware incluido.', 'warn');
    $('#fwUpdFile').onclick = () => {
      const inp = h('input', { type: 'file', accept: '.bin' });
      inp.onchange = async () => { const f = inp.files[0]; if (f) this.update(new Uint8Array(await f.arrayBuffer()), f.name); };
      inp.click();
    };
    $('#fwExport').onclick = async () => {
      const t = ['| Pata | Nombre | Estado | Notas |', '|---|---|---|---|', ...F0_PINS.map(([n, l]) => `| ${l} | ${n} | ${this.cls[n] || ''} | ${this.notes[n] || ''} |`)].join('\n');
      try { await navigator.clipboard.writeText(t); toast('Mapa copiado. Péguelo en el chat o en docs/FIRMWARE.md.'); } catch { toast('No se pudo copiar.', 'warn'); }
    };
    if (!('serial' in navigator)) $('#fwConnect').disabled = true;
    this.renderPins(); this.head();
  },
  log(s) { const el = $('#fwLog'); el.textContent += s + '\n'; if (el.textContent.length > 60000) el.textContent = el.textContent.slice(-40000); el.scrollTop = el.scrollHeight; },
  ui() {
    this.head();
    ['#fwOutTest'].forEach(id => ($(id).disabled = !this.connected || this.inBoot || this.updating || this.outT));
    $$('[data-aux]').forEach(x => (x.disabled = !this.connected || this.inBoot || this.updating || Link.cmpVer(Link.ver, '1.1.1') < 0));
    $('#fwOutEnd').disabled = !this.outT;
    ['#fwI2C', '#fwDump', '#fwScan', '#fwWalk', '#fwStop', '#fwMon', '#fwTog', '#fwSend', '#fwWiz'].forEach(id => ($(id).disabled = !this.connected || this.inBoot || this.updating));
    ['#fwUpd', '#fwUpdFile'].forEach(id => ($(id).disabled = !this.connected || this.updating));
    ['#fwPatsRead', '#fwPut'].forEach(id => ($(id).disabled = !this.connected || this.inBoot || this.updating));
    $('#fwPatGo').disabled = $('#fwPatOpen').disabled = !this.connected || this.inBoot || !this.psel;
    $('#fwPatDel').disabled = !this.connected || this.inBoot || !this.psel || this.psel >= 301;
    $$('[data-pm]').forEach(b => (b.disabled = !this.connected));
    $('#fwMon').textContent = this.mon ? 'Dejar de vigilar' : 'Vigilar botones';
  },
  renderPins() {
    const tb = $('#fwPins'); tb.innerHTML = '';
    const col = { libre: 'var(--tx2)', alto: 'var(--info)', bajo: 'var(--acc)', raro: 'var(--bad)' };
    for (const [n, l] of F0_PINS) {
      const c = this.cls[n] || '';
      tb.append(h('tr', { id: 'fwrow-' + n },
        h('td', { class: 'kv' }, String(l)), h('td', { class: 'kv' }, n),
        h('td', {}, c ? h('span', { class: 'st', style: `color:${col[c]}` }, c) : h('span', { class: 'muted small' }, '—')),
        h('td', {}, h('input', { type: 'text', value: this.notes[n] || '', placeholder: n === 'PB10' || n === 'PB11' ? 'EEPROM' : '', style: 'width:100%',
          onchange: e => { this.notes[n] = e.target.value; store.set('yc600s.pinmap', this.notes); } }))));
    }
  },
  // cabecera de la pestaña: qué hay conectado y qué versión
  head() {
    const k = Link.kind, t = $('#fwTitle'), sub = $('#fwSub'), b = $('#fwConnect');
    setT(b, k ? 'Desconectar' : Link.connecting ? 'Buscando…' : 'Conectar'); setC(b, 'btn' + (k ? '' : ' pri'));
    const dis = Link.connecting || Fw.updating || !('serial' in navigator); if (b.disabled !== dis) b.disabled = dis;
    setT($('#fwId'), k === 'boot' || (k === 'tl' && !/^TRIGGER LAB [\d.]+$/.test(Link.id)) ? Link.id : '');
    const bv = FW_APP ? FW_APP.version.replace(/^\D+/, '') : null, box = $('#fwVerBox');
    if (sub.style.display !== (k ? 'none' : '')) sub.style.display = k ? 'none' : '';
    setH(t, !k ? (Link.connecting ? 'Buscando el equipo…' : 'Ningún equipo conectado')
      : k === 'tl' ? 'YC600 · Trigger Lab <span class="okc">' + Link.ver + '</span>'
      : k === 'boot' ? 'YC600 · <span class="accc">cargador</span> (modo actualización)'
      : k === 'fab' ? 'YC600 · firmware de fábrica' : 'Arduino Studio Live');
    if (box) {
      const st = k === 'tl' ? (Link.needsUpdate() ? `<span class="accc">Hay una versión nueva: ${bv}</span>` : '<span class="okc">Al día</span>')
        : k === 'boot' ? (Link.id.includes('app=1') ? 'En el cargador: hay firmware válido' : '<span class="badc">Sin firmware: instálelo</span>') : '';
      setH(box, `<span>Equipo: <b>${k === 'tl' ? Link.ver : k === 'boot' ? 'cargador' : '—'}</b> · Studio trae: <b>${bv || 'ninguno'}</b>${st ? ' · ' + st : ''}</span>`);
      const same = k === 'tl' && !Link.needsUpdate();
      setT($('#fwUpd'), (k === 'boot' ? 'Instalar firmware ' : same ? 'Volver a instalar ' : 'Actualizar a ') + (bv || '')); setC($('#fwUpd'), 'btn' + (same ? '' : ' pri'));
    }
  },
  attach(kind) { this.connected = true; this.inBoot = kind === 'boot'; this.buf = ''; this.waiters = []; this.ui(); },
  detach() { this.connected = false; this.inBoot = false; this.mon = false; this.updating = false; clearInterval(this.outT); this.outT = null; this.waiters.forEach(w => w.resolve(w.lines)); this.waiters = []; this.ui(); },
  // ---- prueba de salidas: CH1 → CH6, un segundo cada una ----
  async outTest() {
    if (!this.connected || this.inBoot) return;
    this.outPrev = { slot: Live.devSlot || 0, rpm: Live.rpm, run: Live.running, pat: Live.devPat };
    await this.cmd('P 360 6 010204081020', /^(OK P|ERR)/, 2000);
    Live.pid = null;                                            /* que «En vivo» vuelva a leer qué está saliendo */
    await this.cmd('R 10', /^(OK R|ERR)/, 2000); await this.cmd('G', /^(OK G|ERR)/, 2000);
    const t0 = performance.now();
    this.outT = setInterval(() => { const k = Math.floor((performance.now() - t0) / 1000) % 6; $('#fwOutNow').textContent = `Ahora: CH${k + 1} ${k < 3 ? '(Hall)' : '(VR)'}`; }, 200);
    this.ui(); toast('Prueba de salidas: CH1 → CH6, un segundo cada una');
  },
  async outEnd() {
    clearInterval(this.outT); this.outT = null; $('#fwOutNow').textContent = '';
    if (this.connected && this.outPrev) {
      const o = this.outPrev; this.outPrev = null;
      if (o.slot) await this.cmd('SLOT ' + o.slot, /^(OK SLOT|ERR)/, 3000);
      else await Live.sendPattern(o.pat || Ed.p);              /* el patrón venía del Studio (sin posición): se reenvía */
      await this.cmd('R ' + (o.rpm || 800), /^(OK R|ERR)/, 2000);
      await this.cmd(o.run ? 'G' : 'S', /^(OK G|OK S|ERR)/, 2000);
      Live.pid = null;
    }
    this.ui();
  },
  onLine(l) {
    for (const w of this.waiters) w.lines.push(l);
    this.waiters = this.waiters.filter(w => { if (w.until.test(l)) { w.resolve(w.lines); return false; } return true; });
    if (/^\w{4}:[0-9A-F]{64}$/.test(l)) return; // líneas del volcado: no ensuciar la terminal
    if (/^(STUDIO-LIVE|CFG |SCR |OK (R|ST|TDIV|VIEW|KEY)\b)/.test(l)) return; // estado periódico de «En vivo»
    this.log('← ' + l);
    let m;
    if ((m = l.match(/^WALK (P[A-F]\d+) (\d+) ?(\w*)/))) {
      $('#fwWalkNow').innerHTML = `<span>Ahora oscila: <b>${m[1]}</b> (pata ${m[2]}${m[3] ? ', ' + m[3] : ''})</span>`;
      $$('#fwPins tr').forEach(r => (r.style.outline = '')); const row = $('#fwrow-' + m[1]); if (row) { row.style.outline = '2px solid var(--acc)'; row.scrollIntoView({ block: 'nearest' }); }
    }
    if (l === 'WALK FIN') { $('#fwWalkNow').innerHTML = '<span>Recorrido terminado</span>'; $$('#fwPins tr').forEach(r => (r.style.outline = '')); }
    if ((m = l.match(/^MON (P[A-F]\d+) (\d+) ([01])/))) {
      const row = $('#fwrow-' + m[1]); if (row) { row.style.background = m[3] === '0' ? '#3a2a10' : ''; }
      if (m[3] === '0' && this.mon) { this.btnPin = m[1]; $('#fwBtnPin').innerHTML = `<span>Cambió <b>${m[1]}</b> (pata ${m[2]})${this.notes[m[1]] ? ' · ya anotado: ' + this.notes[m[1]] : ''}. ¿Qué botón fue?</span>`; }
    }
  },
  async send(t) { if (!Link.port) return; this.log('→ ' + t); try { await Link.write(t + '\n'); } catch (e) { this.log('Error al escribir: ' + e.message); } },
  cmd(t, until, timeout = 3000) {
    Link.hold++;                       // mientras espera respuesta, «En vivo» no pregunta el estado
    return new Promise(res => {
      const done = lines => { Link.hold = Math.max(0, Link.hold - 1); res(lines); };
      const w = { until, lines: [], resolve: done };
      this.waiters.push(w);
      setTimeout(() => { if (this.waiters.includes(w)) { this.waiters = this.waiters.filter(x => x !== w); done(w.lines); } }, timeout);
      this.send(t);
    });
  },
  async scan() {
    const r = await this.cmd('SCAN', /^OK SCAN|^ERR/, 8000);
    let n = 0;
    for (const l of r) { const m = l.match(/^(P[A-F]\d+) (\d+) (libre|alto|bajo|raro)/); if (m) { this.cls[m[1]] = m[3]; n++; } }
    this.renderPins();
    $('#fwScanInfo').textContent = n ? `${n} patas clasificadas` : '';
  },
  async dump() {
    const info = $('#fwDumpInfo'); info.textContent = 'Buscando la EEPROM…';
    const i2c = await this.cmd('I2C', /^(OK I2C|ERR)/, 15000);
    if (!i2c.some(l => l.startsWith('OK I2C'))) { info.innerHTML = '<span style="color:var(--bad)">No se encontró la EEPROM.</span>'; return; }
    info.textContent = 'Leyendo 64 KB… 0%';
    const data = new Uint8Array(65536); let got = 0;
    const prog = setInterval(() => (info.textContent = `Leyendo 64 KB… ${Math.round(got / 2048 * 100)}%`), 300);
    const w = { until: /^END |^ERR/, lines: [], resolve: null };
    const done = new Promise(res => (w.resolve = res));
    const orig = this.onLine.bind(this);
    this.onLine = l => {
      const m = l.match(/^([0-9A-F]{4}):([0-9A-F]{64})$/);
      if (m) { const a = parseInt(m[1], 16); for (let i = 0; i < 32; i++) data[a + i] = parseInt(m[2].substr(i * 2, 2), 16); got++; }
      orig(l);
    };
    Link.hold++; this.waiters.push(w); this.send('DUMP');
    const lines = await Promise.race([done, sleep(120000).then(() => w.lines)]);
    Link.hold = Math.max(0, Link.hold - 1);
    clearInterval(prog); this.onLine = orig; this.waiters = this.waiters.filter(x => x !== w);
    const end = lines.find(l => l.startsWith('END '));
    if (!end || got !== 2048) { info.innerHTML = `<span style="color:var(--bad)">Lectura incompleta (${got}/2048 bloques). Intente de nuevo.</span>`; return; }
    const crc = crc32(data).toString(16).toUpperCase().padStart(8, '0'), dev = end.split(' ')[1];
    if (crc !== dev) { info.innerHTML = `<span style="color:var(--bad)">CRC no coincide (${crc} ≠ ${dev}). Intente de nuevo.</span>`; return; }
    if (data.every(b => b === data[0])) {
      info.innerHTML = `<span style="color:var(--bad)">La lectura llegó completa pero toda la memoria dice ${data[0].toString(16).toUpperCase().padStart(2, '0')}: no es un respaldo válido.</span> Probablemente no son las patas de la EEPROM. Revise la terminal y la línea “OK I2C …”.`;
      return;
    }
    const blob = new Blob([data], { type: 'application/octet-stream' });
    const name = `yc600-eeprom-${new Date().toISOString().slice(0, 10)}.bin`;
    let where = 'en la carpeta Descargas';
    try {
      if (!window.showSaveFilePicker) throw 0;
      const fh = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Respaldo EEPROM YC600', accept: { 'application/octet-stream': ['.bin'] } }] });
      const w = await fh.createWritable(); await w.write(blob); await w.close(); where = `como ${fh.name}`;
    } catch (e) {
      if (e && e.name === 'AbortError') where = 'en la carpeta Descargas (no eligió carpeta)';
      const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
    }
    info.innerHTML = `<span style="color:var(--ok)">Respaldo verificado (CRC ${crc}).</span> Guardado ${where}. Guárdelo en dos lugares.`;
    toast('EEPROM respaldada y verificada');
  },
  // asistente: una pata a la vez a 2 Hz, el usuario marca qué vio
  WIZ: ['PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', 'PA1', 'PA2', 'PA11', 'PA12', 'PA15', 'PB10', 'PB11', 'PC13', 'PC14', 'PC15', 'PF0', 'PF1'],
  wiz: -1,
  wizStart() { if (this.mon) this.toggleMon(); this.wiz = -1; $('#fwWizBox').style.display = ''; this.wizNext(); },
  wizNext() {
    this.wiz++;
    if (this.wiz >= this.WIZ.length) return this.wizEnd();
    const n = this.WIZ[this.wiz], l = (F0_PINS.find(p => p[0] === n) || [])[1];
    this.send(`T ${n} 2`);
    $('#fwWizPin').innerHTML = `<span>Parpadea <b>${n}</b> (pata ${l}) · ${this.wiz + 1}/${this.WIZ.length}. ¿Qué se mueve?</span>`;
    $$('#fwPins tr').forEach(r => (r.style.outline = '')); const row = $('#fwrow-' + n); if (row) { row.style.outline = '2px solid var(--acc)'; row.scrollIntoView({ block: 'nearest' }); }
  },
  wizMark(note) {
    const n = this.WIZ[this.wiz]; if (!n) return;
    const prev = this.notes[n] || '';
    this.notes[n] = note ? (prev && !prev.includes(note) ? prev + ' + ' + note : note) : prev;
    store.set('yc600s.pinmap', this.notes); this.renderPins(); this.wizNext();
  },
  wizEnd() {
    this.send('STOP'); this.wiz = -1; $('#fwWizBox').style.display = 'none'; $$('#fwPins tr').forEach(r => (r.style.outline = ''));
    toast('Asistente terminado. Use “Copiar mapa” para enviarlo.');
  },
  btnPin: null,
  btnMark(name) {
    const n = this.btnPin; if (!n) return toast('Primero pulse un botón del equipo', 'warn');
    this.notes[n] = name; store.set('yc600s.pinmap', this.notes); this.renderPins();
    $('#fwBtnPin').innerHTML = `<span>Anotado: <b>${n}</b> = ${name}. Pulse el siguiente botón…</span>`; this.btnPin = null;
  },
  // ---- patrones guardados en el equipo ----
  pats: [],
  async readPats() {
    const r = await this.cmd('LIST', /^(OK LIST|ERR)/, 8000);
    this.pats = r.map(l => l.match(/^SLOT (\d+) ?(.*)$/)).filter(Boolean).map(m => ({ n: +m[1], name: m[2] }));
    const box = $('#fwPats'); box.innerHTML = '';
    const groups = [['Biblioteca', p => p.n >= 301], ['Mis patrones', p => p.n >= 101 && p.n <= 211], ['Fábrica', p => p.n <= 100]];
    for (const [title, f] of groups) {
      const items = this.pats.filter(f), g = h('div', { class: 'grp' }, h('h4', {}, `${title} · ${items.length}`));
      for (const p of items) g.append(h('div', { class: 'it' + (this.psel === p.n ? ' on' : ''), onclick: () => { this.psel = p.n; $('#fwPatSel').textContent = `Elegido: ${p.n} ${p.name}`; this.readPatsMark(); this.ui(); } }, `${p.n}  ${p.name}`));
      if (!items.length) g.append(h('div', { class: 'it muted' }, '(vacío)'));
      box.append(g);
    }
    const used = new Set(this.pats.map(p => p.n)); let free = 0; for (let n = 101; n <= 211; n++) if (!used.has(n)) { free++; }
    $('#fwPatsInfo').textContent = `${this.pats.length} patrones · ${free} lugares libres en Mis patrones`;
    this.ui();
  },
  readPatsMark() { $$('#fwPats .it').forEach(el => el.classList.toggle('on', el.textContent.startsWith(this.psel + ' '))); },
  async openPat() {
    if (!this.psel) return;
    const r = await this.cmd('GETS ' + this.psel, /^(NAME |ERR)/, 4000);
    const pm = r.map(l => l.match(/^PAT (\d+) (\d+) ([0-9A-Fa-f]+)/)).find(Boolean), nm = r.map(l => l.match(/^NAME (.*)\|(.*)$/)).find(Boolean);
    if (!pm) return toast('No se pudo leer el patrón', 'bad');
    const n = +pm[2], d = [];
    for (let i = 0; i < n; i++) { const c = parseInt(pm[3].substr(i * 2, 2), 16); d.push(((c & 7) << 3) | ((c >> 3) & 7)); }
    let p = { zh: '', en: (nm ? nm[1] : 'EQUIPO ' + this.psel).slice(0, 32), n, d, freq: 10, volt: 1.25, cycle: +pm[1] }, msg = 'Patrón del equipo abierto en el editor';
    const f = r.map(l => l.match(/^PAT .* ph=(-?\d+),(-?\d+)/)).find(Boolean);
    if (f && (+f[1] || +f[2])) { const b = Core.bakePhase(p, [+f[1], +f[2]]); p = { ...p, n: b.n, d: b.d }; msg += ` con su desfase${b.err >= 0.05 ? ` (a ${fmt(b.err, 1)}° del valor exacto)` : ''}`; }
    await Ed.open(p, { dirty: true });
    View.show('editor'); toast(msg);
  },
  async putPat(pp) {
    const p = pp || Ed.p; if (!p) return toast('Abra un patrón en el editor primero.', 'warn');
    if (!this.pats.length) await this.readPats();
    let dest;
    if (pp || $('#fwPutDest').value === 'free') { const used = new Set(this.pats.map(q => q.n)); for (let n = 101; n <= 211 && !dest; n++) if (!used.has(n)) dest = n; if (!dest) return toast('Mis patrones está lleno (111). Borre alguno o use una posición de Fábrica.', 'warn'); }
    else { dest = Math.round(+$('#fwPutNum').value); if (!(dest >= 1 && dest <= 211) || (dest > 100 && dest < 101)) return toast('Posición entre 1 y 211.', 'warn'); }
    if (this.pats.some(q => q.n === dest) && !confirm(`La posición ${dest} ya tiene un patrón. ¿Reemplazarlo?`)) return;
    const hex = p.d.slice(0, p.n).map(v => (((v >> 3) & 7) | ((v & 7) << 3)).toString(16).padStart(2, '0')).join('').toUpperCase();
    const name = patName(p).replace(/[^\x20-\x7e]/g, '?').slice(0, 16);
    const r = await this.cmd(`PUT ${dest} ${p.cycle} ${p.n} ${hex} ${name}`, /^(OK PUT|ERR)/, 6000);
    const ok = r.some(l => l.startsWith('OK PUT'));
    toast(ok ? `Guardado en la posición ${dest} del equipo` : 'No se guardó: ' + (r.find(l => l.startsWith('ERR')) || 'sin respuesta').replace(/^ERR (PUT )?/, ''), ok ? 'ok' : 'bad', 6000);
    if (ok) { this.psel = dest; this.readPats(); Com.ofrece(p); }
  },
  // ---- actualización por USB con el cargador Trigger Lab ----
  async update(bin, label) {
    if (!this.connected || this.updating) return;
    if (bin.length < 1024 || bin.length > 56320) return toast('El archivo no parece un firmware Trigger Lab (tamaño).', 'bad');
    const sp = bin[0] | (bin[1] << 8) | (bin[2] << 16) | (bin[3] << 24) >>> 0, pc = (bin[4] | (bin[5] << 8) | (bin[6] << 16) | (bin[7] << 24)) >>> 0;
    if ((sp >>> 16) !== 0x2000 || pc < 0x08002000 || pc > 0x0800FC00) return toast('El archivo no es un firmware para el cargador (dirección 0x08002000).', 'bad');
    if (!confirm(`Se va a instalar ${label} en el equipo (los patrones y ajustes guardados no se tocan). No desconecte el USB durante la actualización. ¿Continuar?`)) return;
    if (this.outT) await this.outEnd();
    Link.hold++;
    if (bin.length % 2) { const b = new Uint8Array(bin.length + 1); b.set(bin); b[bin.length] = 0xFF; bin = b; }
    this.updating = true; this.ui();
    const info = $('#fwUpdInfo'), prog = $('#fwUpdProg'), bar = prog.querySelector('i');
    const set = (t, p) => { info.textContent = t; if (p != null) { prog.style.display = ''; bar.style.width = Math.round(p * 100) + '%'; } };
    const hx = v => v.toString(16).toUpperCase().padStart(8, '0');
    try {
      if (!this.inBoot) {
        set('Pasando el equipo al cargador…', 0);
        const r = await this.cmd('BOOT', /^(TLBOOT 1\.\d+ listo|ERR)/, 4000);
        if (!r.some(l => l.startsWith('TLBOOT'))) throw new Error(r.some(l => l.startsWith('ERR')) ? 'este equipo todavía no tiene el cargador: grabe una vez trigger-lab-completo.hex con el J-Link' : 'el equipo no entró al cargador');
        this.inBoot = true; Link.setBoot();
      }
      for (let attempt = 1; attempt <= 2; attempt++) {
        set('Borrando el firmware anterior…', 0.02);
        let r = await this.cmd('E', /^(OK E|ERR)/, 15000);
        if (!r.includes('OK E')) throw new Error('no se pudo borrar');
        let ok = true;
        for (let off = 0; off < bin.length; off += 256) {
          const chunk = bin.subarray(off, off + 256);
          const hex = Array.from(chunk, b => b.toString(16).toUpperCase().padStart(2, '0')).join('');
          r = await this.cmd(`W ${hx(0x08002000 + off)} ${hex} ${hx(crc32(chunk))}`, /^(OK W|ERR)/, 3000);
          if (!r.some(l => l.startsWith('OK W'))) { ok = false; this.log('Falló el bloque ' + hx(0x08002000 + off) + ': ' + (r.at(-1) || 'sin respuesta')); break; }
          set(`Escribiendo ${Math.min(off + 256, bin.length)} / ${bin.length} bytes…`, 0.05 + 0.85 * (off + 256) / bin.length);
        }
        if (!ok) { if (attempt === 2) throw new Error('falló la escritura dos veces'); set('Reintentando desde el principio…'); continue; }
        r = await this.cmd(`F ${bin.length} ${hx(crc32(bin))}`, /^(OK F|ERR)/, 5000);
        if (!r.includes('OK F')) throw new Error('la verificación final falló (' + (r.at(-1) || 'sin respuesta') + ')');
        break;
      }
      set('Arrancando el firmware nuevo…', 0.95);
      const g = await this.cmd('G', /^YC600-OPEN/, 6000);
      const id = g.find(l => l.startsWith('YC600-OPEN'));
      this.inBoot = false;
      set(id ? `Listo: ${id.replace(/^YC600-OPEN /, '')}` : 'Listo. Si el equipo no responde, apáguelo y enciéndalo.', 1);
      if (id) Link.identified('tl', id);
      toast('Firmware actualizado'); Com.avisa('actualizado');
    } catch (e) {
      set('No se completó: ' + e.message + (this.inBoot ? '. El equipo quedó en el cargador; puede reintentar.' : '. El firmware del equipo no se tocó.'), null);
      toast('Actualización no completada: ' + e.message, 'bad', 8000);
    } finally { this.updating = false; Link.hold = Math.max(0, Link.hold - 1); this.ui(); Link.ui(); }
  },
  toggleMon() {
    if (this.mon) { this.send('x'); this.mon = false; $$('#fwPins tr').forEach(r => (r.style.background = '')); $('#fwBtnBox').style.display = 'none'; }
    else { if (this.wiz >= 0) this.wizEnd(); this.send('MON'); this.mon = true; this.btnPin = null; $('#fwBtnBox').style.display = ''; $('#fwBtnPin').textContent = 'Pulse un botón del equipo…'; }
    this.ui();
  },
  async disconnect() { await Link.disconnect(); },
};

/* ===================== conexión única con el equipo ===================== */
// Un solo botón «Conectar» arriba. Reconoce solo qué hay del otro lado y reparte el puerto:
//   tl      YC600 con firmware Trigger Lab  → «Probar en vivo» y «Equipo»
//   boot    cargador Trigger Lab (modo actualización) → «Equipo»
//   arduino Arduino Studio Live             → «Probar en vivo»
//   fab     YC600 con firmware de fábrica   → «Fábrica»
const Link = {
  port: null, writer: null, reader: null, closing: false, connecting: false, kind: null, id: '', ver: '', line: '', lines: [], raw: [], hold: 0, miss: 0,
  init() {
    $('#connBtn').onclick = e => (this.kind ? this.disconnect() : this.connect({ all: e.shiftKey }));
    $('#connUpd').onclick = () => this.updateNow();
    $('#connPill').onclick = () => View.show(this.kind === 'fab' ? 'dev' : this.kind === 'arduino' ? 'live' : 'fw');
    if (!('serial' in navigator)) { $('#connBtn').disabled = true; $('#connBtn').title = 'Este navegador no permite USB: abra el Studio con Chrome o Edge'; return this.ui(); }
    navigator.serial.addEventListener('disconnect', e => {
      if (e.target !== this.port) return;
      this.cleanup(); this.lost = true; this.ui();
      toast('El equipo se apagó o se desconectó. Al prenderlo se reconecta solo si el navegador recuerda el permiso; si no, pulse Conectar una vez.', 'warn', 8000);
    });
    // el equipo volvió (y el navegador aún tiene el permiso): esperar a que arranque y conectar
    navigator.serial.addEventListener('connect', () => { if (!this.port && !this.connecting) this.auto(1800); });
    // al refrescar o cerrar la pestaña, soltar el puerto para que la página nueva lo pueda abrir
    window.addEventListener('pagehide', () => { try { this.reader && this.reader.cancel(); } catch {} try { this.writer && this.writer.releaseLock(); } catch {} try { this.port && this.port.close(); } catch {} });
    // si ya se conectó antes en este navegador, vuelve a conectar solo al abrir el Studio
    this.auto(300);
    this.ui();
  },
  // Conexión automática con reintentos: al refrescar, la página anterior puede tardar en soltar el puerto, y al
  // prender el equipo su USB tarda en arrancar. Sin permiso guardado (CH340 sin número de serie) no hay nada que hacer
  // hasta que el usuario pulse Conectar.
  async auto(delay = 0, tries = 6) {
    if (!store.get('tl.auto', true) || !store.get('tl.had', false) || this.autoRun) return;
    this.autoRun = true;
    try {
      for (let k = 0; k < tries && !this.port && !this.kind; k++) {
        await sleep(k ? 900 : delay);
        if (this.port || this.connecting) break;
        const p = await this.pickKnown().catch(() => null);
        if (!p) { if (k >= 1) break; continue; }       /* el navegador no recuerda ningún YC600 */
        await this.connect({ port: p, quiet: true, quick: true });
      }
    } finally { this.autoRun = false; this.ui(); }
  },
  // Puertos CH340 que Chrome ya tiene autorizados. Con uno solo, ese. Con varios (el YC600 en otro COM después de
  // desenchufarlo, un Arduino, un adaptador…), pregunta a cada uno y se queda con el que responde como YC600.
  async pickKnown() {
    const known = (await navigator.serial.getPorts()).filter(p => (p.getInfo?.().usbVendorId) === 0x1a86);
    if (known.length <= 1) return known[0] || null;
    for (const p of known) if (await this.probe(p)) return p;
    return null;
  },
  async probe(port) {
    let ok = false, rd = null;
    try {
      await port.open({ baudRate: 115200, bufferSize: 8192 });
      await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
      const w = port.writable.getWriter(); await w.write(new TextEncoder().encode('\n?\n')); w.releaseLock();
      rd = port.readable.getReader(); let txt = '';
      const until = performance.now() + 700, dec = new TextDecoder();
      while (!ok && performance.now() < until) {
        const r = await Promise.race([rd.read(), sleep(Math.max(1, until - performance.now())).then(() => null)]);
        if (!r || r.done) break;
        txt += dec.decode(r.value || new Uint8Array()); ok = /YC600-OPEN|TLBOOT/.test(txt);
      }
    } catch {}
    try { if (rd) { await rd.cancel().catch(() => {}); rd.releaseLock(); } } catch {}
    try { await port.close(); } catch {}
    return ok;
  },
  bundled() { return FW_APP ? FW_APP.version.replace(/^\D+/, '') : null; },
  cmpVer(a, b) { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 4; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; },
  needsUpdate() { return this.kind === 'tl' && this.bundled() && this.ver && this.cmpVer(this.ver, this.bundled()) < 0; },
  ui() {
    const pill = $('#connPill'), b = $('#connBtn'), u = $('#connUpd'), k = this.kind;
    const txt = this.connecting || this.autoRun ? 'Buscando el equipo…' : Dev.busy ? 'Enviando al YC600…' : k === 'tl' ? 'YC600 · Trigger Lab ' + this.ver : k === 'boot' ? 'YC600 · cargador' : k === 'fab' ? 'YC600 · firmware de fábrica' : k === 'arduino' ? 'Arduino Studio Live' : 'Sin equipo';
    setC(pill, 'pill' + (k === 'boot' ? ' boot' : k ? ' on' : '') + (this.connecting || Dev.busy || Fw.updating ? ' busy' : ''));
    setT(pill.querySelector('span'), Fw.updating ? 'Actualizando firmware…' : txt);
    const tip = `Firmware en el equipo: ${k === 'tl' ? this.ver : k === 'boot' ? 'cargador (sin firmware)' : '—'} · este Studio trae el ${this.bundled() || '—'}`;
    if (pill.title !== tip) pill.title = tip;
    setT(b, k ? 'Desconectar' : 'Conectar'); setC(b, 'btn sm' + (k ? '' : ' pri') + (!k && this.lost && !this.connecting ? ' attn' : ''));
    const dis = this.connecting || Fw.updating || !('serial' in navigator); if (b.disabled !== dis) b.disabled = dis;
    const upd = !Fw.updating && FW_APP && (this.needsUpdate() || k === 'boot');
    if (u.classList.contains('hidden') === !!upd) u.classList.toggle('hidden', !upd);
    if (upd) setT(u, k === 'boot' ? 'Instalar firmware ' + this.bundled() : 'Actualizar a ' + this.bundled());
    if (document.body.classList.contains('fab') !== (k === 'fab')) document.body.classList.toggle('fab', k === 'fab');
    if (k && k !== 'fab' && View.cur === 'dev' && !document.body.classList.contains('adv')) View.show('fw');
    if (typeof Fw.head === 'function') Fw.head();
  },
  async write(t) { if (!this.writer) return; await this.writer.write(typeof t === 'string' ? new TextEncoder().encode(t) : t); },
  async readLoop() {
    const dec = new TextDecoder();
    while (this.port && this.port.readable && !this.closing) {
      this.reader = this.port.readable.getReader(); let closed = false;
      try {
        for (;;) {
          const { value, done } = await this.reader.read(); if (done) { closed = true; break; }
          if (!value) continue;
          if (this.kind === 'fab') { for (const x of value) Dev.buf.push(x); continue; }
          for (const x of value.length > 4096 ? value.subarray(value.length - 4096) : value) this.raw.push(x);
          if (this.raw.length > 4096) this.raw.splice(0, this.raw.length - 4096);
          this.line += dec.decode(value);
          let i; while ((i = this.line.indexOf('\n')) >= 0) { const l = this.line.slice(0, i).replace(/\r$/, '').trim(); this.line = this.line.slice(i + 1); if (l) this.onLine(l); }
          if (this.line.length > 2000) this.line = '';
        }
      } catch (e) { if (!this.closing) Fw.log('Error de lectura: ' + e.message); } finally { try { this.reader.releaseLock(); } catch {} }
      if (closed || this.closing) break;
      await sleep(30);
    }
  },
  onLine(l) {
    this.lastRx = performance.now(); this.miss = 0;
    this.lines.push(l); if (this.lines.length > 200) this.lines.shift();
    // el equipo se reinició (se apagó y prendió con el USB conectado): volver a sincronizar todo
    if (this.kind === 'tl' && /^YC600-OPEN .*TRIGGER LAB/.test(l) && !Fw.updating && !this.connecting && performance.now() - (this.idT || 0) > 1500) { this.identified('tl', l); return; }
    if (this.kind === 'tl' || this.kind === 'arduino') Live.onLine(l);
    if (this.kind === 'tl' || this.kind === 'boot') {
      Fw.onLine(l);
      // el equipo se reinició solo (p. ej. tras actualizar o al entrar al cargador)
      if (/^YC600-OPEN/.test(l) && this.kind === 'boot' && !Fw.updating) this.identified('tl', l);
      if (/^TLBOOT/.test(l) && this.kind === 'tl' && !Fw.updating) this.setBoot(l);
    }
  },
  async ask(ms) {
    this.lines = []; await this.write('\n?\n');
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      await sleep(25);
      if (this.lines.some(x => /^(YC600-OPEN|TLBOOT|STUDIO-LIVE)/.test(x))) { await sleep(150); return this.lines.slice(); }
    }
    return null;
  },
  async askFactory() {
    for (let k = 0; k < 3; k++) {
      this.raw = []; await this.write(new Uint8Array(Core.PROBE));
      const t0 = performance.now();
      while (performance.now() - t0 < 600) { await sleep(20); const r = Core.parseReply(this.raw); if (r && r.kind === 'hello') return true; }
    }
    return false;
  },
  async connect(o = {}) {
    if (this.port && !this.kind && !this.connecting) await this.close();   /* quedó un puerto abierto sin equipo */
    if (this.connecting || this.port) return;
    if (Lab.port) { try { await Lab.close(); } catch {} }
    this.connecting = true; this.ui();
    let port = o.port;
    try {
      if (!port) {
        if (!o.all) port = await this.pickKnown();
        if (!port) port = await navigator.serial.requestPort(o.all ? {} : { filters: [{ usbVendorId: 0x1a86 }] });
      }
      try { await port.open({ baudRate: 115200, bufferSize: 8192 }); }
      catch (e) { if (e.name !== 'InvalidStateError') throw e; try { await port.close(); } catch {} await port.open({ baudRate: 115200, bufferSize: 8192 }); }
      await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
    } catch (e) {
      this.connecting = false; this.ui();
      if (o.quiet) return;
      if (e.name === 'NotFoundError') toast('No se eligió ningún puerto. Si el YC600 no aparece en la lista, haga Mayús+clic en Conectar para ver todos los puertos (y revise el driver CH340).', 'warn', 8000);
      else toast('No se pudo abrir el puerto (¿está abierto el programa original u otra pestaña?): ' + e.message, 'bad', 7000);
      return;
    }
    this.port = port; this.closing = false; this.line = ''; this.raw = []; this.lines = []; this.lost = false;
    this.writer = port.writable.getWriter(); this.readLoop();
    let kind = null, r = null;
    await sleep(250);
    r = (await this.ask(600)) || (await this.ask(700));
    if (!r && !o.quick && (await this.askFactory())) kind = 'fab';
    if (!r && !kind && !o.quick) { await sleep(1200); r = await this.ask(900); }         // un Arduino se reinicia al abrir el puerto
    const id = r && r.find(x => x.startsWith('YC600-OPEN')), boot = r && r.find(x => x.startsWith('TLBOOT'));
    if (id) kind = 'tl'; else if (boot) kind = 'boot'; else if (r && r.some(x => x.startsWith('STUDIO-LIVE'))) kind = 'arduino';
    this.connecting = false;
    if (!kind) {
      await this.close();
      if (!o.quiet) toast('El puerto abrió pero el equipo no respondió. Revise que esté encendido y que sea el puerto correcto.', 'bad', 7000);
      return this.ui();
    }
    store.set('tl.had', true);
    if (kind === 'fab') { this.kind = 'fab'; Dev.attach(); toast('YC600 con firmware de fábrica conectado'); View.show('dev'); }
    else if (kind === 'arduino') { this.kind = 'arduino'; Live.attach('arduino'); toast('Arduino Studio Live conectado'); }
    else if (kind === 'boot') { this.setBoot(boot); toast('El equipo está en el cargador (modo actualización)', 'warn'); }
    else this.identified('tl', id);
    this.ui();
  },
  identified(kind, id) {
    const was = this.kind; this.idT = this.lastRx = performance.now(); this.miss = 0;
    this.kind = kind; this.id = id.replace(/^YC600-OPEN /, '').replace(/ STM32\w+$/, ''); this.ver = ((id.match(/TRIGGER LAB ([\d.]+)/) || [])[1]) || '?';
    const gen = /TRIGGER LAB/.test(id);              // el F0 «Explorador» de diagnóstico no genera señales
    if (!gen) this.ver = (id.match(/(F\d) /) || [])[1] || '?';
    if (gen && Live.connected && was === 'tl') Live.detach();   /* el equipo se reinició: empezar de cero (CFG, patrón, rpm) */
    Fw.attach('tl'); if (gen && !Live.connected) Live.attach('tl');
    if (gen) setTimeout(() => { if (this.kind === 'tl' && !Fw.updating) Fw.readPats(); }, 900);   // lista de patrones del equipo al día
    if (was === 'tl') toast('El equipo se reinició: sincronizado de nuevo');
    else toast(this.needsUpdate() ? `YC600 conectado · hay firmware nuevo (${this.bundled()}): use «Actualizar» arriba` : 'YC600 Trigger Lab conectado', this.needsUpdate() ? 'warn' : 'ok', this.needsUpdate() ? 7000 : 3400);
    this.ui();
  },
  setBoot(line) {
    if (Live.connected) Live.detach();
    this.kind = 'boot'; if (line) this.id = line; Fw.attach('boot'); this.ui();
  },
  async updateNow() {
    if (!FW_APP || !Fw.connected || !await Com.puede() || !Fw.connected) return;
    View.show('fw'); Fw.update(FW_APP.bin, 'Trigger Lab ' + this.bundled());
  },
  async close() {
    this.closing = true;
    const lim = (pr, ms) => Promise.race([Promise.resolve(pr).catch(() => {}), sleep(ms)]);   /* un puerto mudo no puede trabar el Studio */
    try { await lim(this.reader?.cancel(), 600); } catch {}
    try { this.reader?.releaseLock(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await lim(this.port?.close(), 1200); } catch {}
    this.port = this.reader = this.writer = null; this.closing = false;
  },
  // el equipo dejó de responder con el puerto abierto (se apagó el micro pero el USB sigue alimentado por el cable):
  // soltar el puerto y reintentar solo hasta que vuelva
  async relink() {
    if (this.relinking) return;
    this.relinking = true;
    try {
      this.detachAll(); await this.close(); this.lost = true; this.ui();
      toast('El equipo no responde (¿se apagó?). Se reconecta solo cuando vuelva.', 'warn', 6000);
      await this.auto(800, 90);
    } finally { this.relinking = false; this.ui(); }
  },
  detachAll() {
    if (Live.connected) Live.detach();
    if (Fw.connected) Fw.detach();
    if (Dev.connected) Dev.detach();
    this.kind = null; this.id = ''; this.ver = '';
  },
  async disconnect() {
    if (!this.port) return;
    if (this.kind === 'arduino' && Live.running) { try { await this.write('S\n'); } catch {} }
    this.detachAll(); await this.close(); this.ui();
  },
  cleanup() { this.detachAll(); this.port = this.reader = this.writer = null; this.closing = false; this.connecting = false; this.ui(); },
};

// «Enviar al YC600» del editor y de la biblioteca: según lo que esté conectado
async function sendToDevice(p) {
  if (Link.kind === 'tl') { await Fw.putPat(clonePat(p)); return; }
  if (Link.kind === 'boot') return toast('El equipo está en el cargador: actualice el firmware primero (pestaña Equipo).', 'warn');
  Dev.askQueue(p);
}

/* modo avanzado: herramientas de diagnóstico ocultas */
const Adv = {
  init() {
    this.set(store.get('tl.adv', false));
    $('#advToggle').onclick = () => this.set(!document.body.classList.contains('adv'));
    document.addEventListener('keydown', e => { if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); this.set(!document.body.classList.contains('adv')); toast(document.body.classList.contains('adv') ? 'Herramientas avanzadas visibles' : 'Herramientas avanzadas ocultas'); } });
  },
  set(on) {
    document.body.classList.toggle('adv', !!on); store.set('tl.adv', !!on);
    $('#advToggle').textContent = on ? 'Ocultar herramientas avanzadas' : 'Mostrar herramientas avanzadas';
    if (!on && ['lab'].includes(View.cur)) View.show('fw');
  },
};

/* ===================== importar / exportar archivos ===================== */
async function importYCFiles(files, into = 'user') {
  let ok = 0, bad = [], stripped = 0;
  const pats = [];
  for (const f of files) {
    if (!/\.yc$/i.test(f.name) || /lastWinClose/i.test(f.name)) continue;
    try {
      const p = Core.parseYC(await f.text());
      p.cycle = inferCycle(p);
      p.file = f.webkitRelativePath || f.name;
      if (p.zh) { stripped++; p.zh = ''; } // sin prefijos chinos: el nombre queda solo en ASCII
      p.en = Core.toAscii(p.en).trim().slice(0, Core.MAX_EN) || Core.toAscii(f.name.replace(/\.yc$/i, '')).trim().slice(0, Core.MAX_EN) || 'IMPORTADO';
      pats.push(p); ok++;
    } catch (e) { bad.push(f.name); }
  }
  let nuevo = null; if (into === 'user') pats.forEach(p => { nuevo = Lib.upsertUser(p); });
  else {
    Lib.items = Lib.items.filter(i => i.cat !== 'Carpeta');
    pats.forEach((p, i) => Lib.items.push({ id: 'c' + i + uid(), src: 'folder', cat: 'Carpeta', ...clonePat(p), file: p.file }));
    Lib.cat = 'Carpeta'; Lib.render();
  }
  if (nuevo && ok === 1) toast(`${patName(nuevo)} quedó en Mis patrones${stripped ? ', sin el prefijo chino' : ''}.`);
  else if (ok) toast(`${ok} patrón(es) importados${into === 'user' ? ' a Mis patrones' : ' de la carpeta'}${stripped ? ` (a ${stripped} se les quitó el prefijo chino)` : ''}.`);
  if (nuevo) { if (pats.length === 1) await Ed.elige(nuevo); else { Lib.cat = 'Mis patrones'; Lib.render(); } }   /* uno solo queda abierto, listo para probar */
  if (bad.length) toast(`No se pudieron leer: ${bad.slice(0, 4).join(', ')}${bad.length > 4 ? '…' : ''}`, 'bad', 6000);
  if (!ok && !bad.length) toast('No se encontraron archivos .yc', 'warn');
}

async function exportMine() {
  const mine = Lib.items.filter(i => i.src === 'user');
  if (!mine.length) return toast('No hay patrones en Mis patrones.', 'warn');
  if (window.showDirectoryPicker) {
    try {
      const dir = await window.showDirectoryPicker({ mode: 'readwrite' });
      for (const p of mine) {
        const fh = await dir.getFileHandle(Core.fileNameYC(p), { create: true });
        const w = await fh.createWritable(); await w.write(Core.serializeYC(p)); await w.close();
      }
      toast(`${mine.length} archivo(s) .yc guardados en la carpeta elegida.`);
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const p of mine) { download(Core.fileNameYC(p), Core.serializeYC(p)); await sleep(250); }
}

function showHelp() {
  dialog('Cómo se usa Trigger Lab Studio', `
  <ol>
    <li><b>Biblioteca</b> (izquierda): ruedas estándar con su nombre de uso común (60-2, 36-2, 4A-FE…). Con internet aparece <b>Comunidad</b>: lo que subió la gente, por marca y motor. Los patrones del programa original se pueden traer con “Abrir carpeta…”. Clic para abrir.</li>
    <li><b>Editor</b>: cada fila es un canal del equipo. Haga clic o arrastre para poner pasos en alto; Mayús+arrastre para borrar. CH1–CH3 son Hall, CH4–CH6 magnéticos; CH1/CH4 suelen ser cigüeñal y el resto leva. El interruptor de cada canal lo apaga o lo prende: si el sensor es Hall, deje solo CH1–CH3; si es inductivo, CH4–CH6.</li>
    <li><b>Capturar</b>: abra o pegue (Ctrl+V) una captura del osciloscopio o un CSV/WAV, encierre cada señal con un rectángulo, marque el ciclo de 0° a 720° y presione “Abrir en el editor”.</li>
    <li><b>Rueda</b> (o “+ Nuevo”): escriba la rueda como la dice en el taller, por ejemplo 60-2, diga cuántos pulsos da la leva y guarde. La leva se arrastra en el dibujo o se escribe en grados, y con el YC600 conectado sale al instante.</li>
    <li><b>Probar en vivo</b>: con el YC600 con firmware Trigger Lab (o un Arduino Studio Live), «▶ Probar» manda al equipo el patrón abierto y ahí mismo lo genera; si no está conectado, primero lo conecta. En esta pestaña, un clic en la biblioteca cambia el patrón que sale, y la RPM se obedece al instante. Incluye rampa, barrido, ralentí inestable y arranque. El dibujo del YC600 es su equipo: la pantalla y los botones son los de verdad. <b>Desfase de levas</b>: arrastre la onda de una leva, o use − y + (+ = adelantada); «Fijar en el patrón» lo deja guardado. Un clic en un diente del cigüeñal lo quita. <b>Señales auxiliares</b> saca por CH3 y CH6 una VSS, una frecuencia o PWM, un sensor flex fuel, un nivel fijo o el IGF.</li>
    <li><b>Conectar</b> (arriba a la derecha): un solo botón para el YC600. Si el Studio trae firmware más nuevo, aparece «Actualizar». <b>Equipo</b>: patrones guardados, prueba de salidas y respaldo. Los LED de la barra se encienden igual que los del equipo.</li>
    <li>La barra de arriba muestra siempre el patrón activo, su <b>rueda</b> (por ejemplo <span class="kv">60-2 + leva 1</span>, calculada de la señal igual que en la pantalla del equipo) y las RPM.</li>
  </ol>
  <p class="small muted">Los archivos .yc que descargue aquí también funcionan en el programa original del YC600.</p>`);
}

/* los modos, como los nombra el equipo */
const MODO = { FIJO: 'FIJO', RAMPA: 'RAMPA', BARRIDO: 'BARRIDO', RALENTI: 'RALENTI', ARRANQUE: 'ARRANQUE' };
/* ===================== barra de estado (siempre visible) ===================== */
function statusBar() {
  const live = Live.connected, p = live ? Live.cur() : Ed.p;
  Live.probarUi(); setT($('#sbK'), live ? 'En el equipo' : 'Patrón');
  setT($('#sbName'), p ? patName(p) : '—');
  setT($('#sbWheel'), p ? wheelOf(p) : '');
  setT($('#sbSrc'), live ? (Live.devPat ? `Equipo${Live.devSlot ? ' · posición ' + Live.devSlot : ''}` : 'Editor → equipo') : 'Editor');
  setT($('#sbRpm'), live ? String(Live.rpm) : '—');
  const st = $('#sbState');
  setT(st, (!live ? 'Sin generar' : Live.running ? (Live.devMode_ && Live.devMode_ !== es('FIJO') ? 'Generando · ' + (MODO[Live.devMode_] || Live.devMode_).toLowerCase() : 'Generando') : 'Detenido') + (live && Live.devFlt ? ' · con fallas' : live && Live.ph.some(Boolean) ? ' · leva desfasada' : ''));
  setC(st, 'sb-state' + (live && Live.running ? ' on' : live ? ' stop' : ''));
  Link.ui();
}

/* ===================== web de Trigger Lab: dirección que pone tools/build.py (vacía si todavía no hay) ===================== */
const WEB = '__WEB__';

/* ===================== biblioteca de la comunidad, registro y aviso de versión nueva ===================== */
const Com = {
  on: false, registro: false, lleno: false, yo: null, total: 0, traia: location.hash, items: [], sigue: 0, nota: 'Buscando…', seq: 0, base: null, raiz: null, propia: false,
  async pide(ruta) { const r = await fetch(new URL(ruta, this.raiz), { credentials: this.propia ? 'same-origin' : 'omit', signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); },
  async init() {
    if (!WEB) return;
    this.base = new URL('.', new URL(WEB, location.href)); this.raiz = new URL(EN ? '..' : '.', this.base); this.propia = this.base.origin === location.origin && location.protocol !== 'file:';
    this.version(); this.sesion().then(() => this.puerta());
    try { const l = await this.pide('api/indice'); if (!Array.isArray(l)) return; this.total = l.reduce((a, x) => a + x.n, 0); this.on = true; } catch { return; }   /* sin internet o sin servidor: el Studio sigue igual */
    Lib.render();
  },
  /* el registro solo existe en la web: la copia guardada en la computadora no manda datos de nadie */
  async sesion() { if (this.propia) try { const e = await this.pide('api/estado'); this.registro = !!e.registro; this.yo = e.yo; this.lleno = !!e.lleno; } catch {} },
  avisa(que) { if (this.propia) fetch(new URL('api/visita', this.raiz), { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ que }) }).catch(() => {}); },
  /* el Studio de la web se usa con la cuenta. Si el servidor no contesta, abre igual: nadie se queda sin trabajar por eso */
  puerta() {
    if (!this.registro || this.yo || this.lleno) { this.avisa('studio'); if (this.lleno && !this.yo) toast('Hoy se registró mucha gente y se acabaron los códigos. Use el Studio sin cuenta y regístrese mañana.', 'warn', 9000); return; }
    try { sessionStorage.setItem('tl.vuelve', this.traia); } catch {}
    $('#app').inert = true;
    document.body.append(h('div', { class: 'puerta', id: 'puerta', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'puertaT' }, h('div', {},
      h('img', { src: $('.brand img').src, alt: 'Trigger Lab', height: 24 }), h('h1', { id: 'puertaT' }, 'Entre para usar el Studio'),
      h('p', {}, 'Es gratis y sin contraseña: su correo, un código y un nombre. Lo que comparta queda a su nombre.'),
      h('p', { class: 'small', style: 'order:9' }, 'Trigger Lab, hecho por Steven Godoy'),
      h('div', { class: 'puertaB' }, h('a', { class: 'btn pri', href: new URL('index.html#entrar-studio', this.base).href }, 'Entrar o registrarme'), h('a', { class: 'btn', href: this.base.href }, 'Volver a la portada')))));
    $('#puerta a').focus();
  },
  async version() {
    let v; try { v = await this.pide('version.json'); } catch { return; }
    const mio = Link.bundled(); if (!v || !/^[\d.]+$/.test(v.firmware) || !mio || Link.cmpVer(mio, v.firmware) >= 0) return;
    const a = $('#hayNueva'); setT(a, `Firmware ${v.firmware} disponible`); a.classList.remove('hidden');
    if (this.propia) { a.title = 'Volver a cargar el Studio para tener la versión nueva'; a.onclick = async e => { e.preventDefault(); if (await Ed.confirmLeave()) location.reload(); }; }
    else { a.title = 'Esta copia del Studio trae el ' + mio + '. Abra el de la web, que trae el nuevo'; a.href = new URL('studio/index.html', this.base).href; a.target = '_blank'; }
  },
  luego() { clearTimeout(this.t); this.t = setTimeout(() => this.busca(), 250); },
  async busca(mas) {
    const me = ++this.seq; if (!mas) { this.sigue = 0; this.nota = 'Buscando…'; if (!this.items.length) Lib.render(); }
    try {
      const r = await this.pide('api/triggers?' + new URLSearchParams({ q: EN ? Lib.q.replace(/\bcam\b/gi, es('leva')) : Lib.q, desde: mas ? this.sigue : 0 })); if (me !== this.seq) return;
      const l = r.triggers.filter(t => Number.isInteger(t.n) && t.n >= Core.MIN_STEPS && t.n <= Core.MAX_STEPS && Array.isArray(t.d) && t.d.length === t.n && t.d.every(v => Number.isInteger(v) && v >= 0 && v < 64)).map(t => ({
        id: 'c_' + t.slug, src: 'web', cat: 'Comunidad', zh: '', en: Core.toAscii(t.nombre).slice(0, 17) || 'TRIGGER WEB', nombre: t.nombre, n: t.n, d: t.d, freq: 10, volt: 1.25, cycle: t.cycle === 360 ? 360 : 720,
        grupo: t.marca ? t.marca + ' ' + (t.motor === es('Varios motores') ? 'Varios motores' : t.motor) : 'Ruedas genéricas', estado: t.fallas && t.fallas >= t.pruebas ? 'no funcionó en ECU' : t.pruebas ? (t.pruebas > 1 ? `probado en ${t.pruebas} ECU` : 'probado en una ECU') : 'sin probar',
        note: [[t.marca, t.modelo, t.anio, t.motor].filter(Boolean).join(' '), t.ecu && 'ECU ' + t.ecu, t.nota, 'Subido por ' + (t.autor === es('Anónimo') ? 'Anónimo' : t.autor)].filter(Boolean).join('. ') }));
      this.items = mas ? [...this.items, ...l] : l; this.sigue = r.sigue || 0; this.nota = Lib.q ? 'Nadie subió uno así todavía.' : 'Todavía no hay triggers de la comunidad.';
    } catch { if (me !== this.seq) return; if (!mas) this.items = []; this.nota = 'No se pudo consultar la biblioteca. Revise la conexión a internet.'; }
    if (Lib.cat === 'Comunidad') Lib.render();
  },
  /* rueda guardada o mandada al equipo que no está en ninguna biblioteca: se ofrece compartirla. Una sola vez por rueda, y nunca se manda sola */
  async ofrece(p) {
    if (!this.on || this.ofreciendo || new Set(p.d).size < 2) return; const q = { n: p.n, d: p.d.slice(0, p.n), cycle: p.cycle || 720 }, f = Core.wheelLabel(q).label + ':' + q.n + ':' + q.d.reduce((a, v) => (a * 31 + v) >>> 0, 7);
    const vistos = store.get('tl.ofrecidas', []); if (vistos.includes(f)) return;
    if (Lib.items.some(i => i.src === 'std' && Core.parecido(i, q))) return;
    this.ofreciendo = true;
    try {
      const l = (await this.pide('api/triggers?' + new URLSearchParams({ q: Core.wheelLabel(q).label.split(' ')[0] }))).triggers; if (l.some(t => Core.parecido({ n: t.n, d: t.d, cycle: t.cycle }, q))) return;
      if ($('#dlg').open) return;
      store.set('tl.ofrecidas', [...vistos, f].slice(-300));
      if (await dialog('Esta rueda no está en la biblioteca', h('div', {}, h('p', { style: 'margin:0 0 10px' }, h('b', {}, patName(p) + ', ' + Core.wheelLabel(q).label + '. '), 'Compártala y le sirve al próximo que tenga esa ECU en el banco. Queda con su nombre.'), h('p', { class: 'small muted', style: 'margin:0' }, 'Se abre el formulario en otra pestaña con la rueda ya puesta. Falta decir de qué motor es. Si no la comparte, no se manda nada.')), [{ label: 'Ahora no', value: false }, { label: 'Compartirla con todos', value: true, pri: true }])) window.open(enlacePublicar(p), '_blank', 'noopener');
    } catch {} finally { this.ofreciendo = false; }
  },
  /* actualizar desde la web pide registrarse. Un equipo sin firmware siempre se puede recuperar */
  async puede() {
    if (!this.registro || this.yo || this.lleno || Link.kind === 'boot') return true;
    await this.sesion(); if (!this.registro || this.yo || this.lleno) return true;
    const p = dialog('Regístrese para actualizar', h('div', {}, h('p', { style: 'margin:0 0 10px' }, 'Es gratis y toma un minuto: su correo, un código y un nombre. Se abre en otra pestaña; el YC600 sigue conectado aquí.'), h('a', { class: 'btn', style: 'color:var(--tx);text-decoration:none', href: new URL('index.html#entrar', this.base).href, target: '_blank' }, 'Registrarme o entrar')), [{ label: 'Cancelar', value: false }, { label: 'Ya me registré, actualizar', value: true, pri: true }]);
    if (!await p) return false;
    await this.sesion(); if (this.yo) return true;
    toast('Todavía no aparece su registro. Termínelo en la otra pestaña y vuelva a presionar Actualizar.', 'warn'); return false;
  },
};
const enlacePublicar = p => WEB + '#subir-' + btoa(JSON.stringify({ n: p.n, d: p.d.slice(0, p.n), cycle: p.cycle, en: Core.toAscii(patName(p)) })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function initWeb() {
  if (!WEB) return;
  const a = $('#goWeb'), b = $('.brand'); a.href = WEB; a.classList.remove('hidden');
  b.style.cursor = 'pointer'; b.title = 'Volver a la portada'; b.onclick = () => a.click();
  /* el otro idioma, en la misma web; se recuerda igual que en la portada */
  const l = $('#lengua'), otro = EN ? 'es' : 'en', va = () => location.replace((EN ? '../../studio/' : '../en/studio/') + location.hash);
  if (/\/studio\/(index\.html)?$/.test(location.pathname) && location.protocol !== 'file:' && !/^https/.test(WEB)) {
    let q = null; try { q = localStorage.getItem('tl.idioma'); } catch {}
    if (q === otro) return va();
    l.classList.remove('hidden'); l.onclick = async () => { if (!await Ed.confirmLeave()) return; try { localStorage.setItem('tl.idioma', otro); } catch {} va(); };
  }
  const p = $('#btnPub'); p.classList.remove('hidden');
  p.onclick = () => { if (Ed.p && Ed.validate()) location.href = enlacePublicar(Ed.p); };
}

/* ===================== trigger recibido desde la web: studio/#t=<base64url de {n,d,en,cycle}> ===================== */
function patFromHash() {
  const m = location.hash.match(/^#t=([\w-]+)$/);
  if (!m) return null;
  try {
    const o = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
    const n = o.n | 0;
    if (n < Core.MIN_STEPS || n > Core.MAX_STEPS || !Array.isArray(o.d) || o.d.length !== n || o.d.some(v => !(Number.isInteger(v) && v >= 0 && v <= 63))) throw 0;
    history.replaceState(null, '', location.pathname);
    return { zh: '', en: Core.toAscii(o.en).slice(0, 17) || 'TRIGGER WEB', n, d: o.d, freq: 10, volt: 1.25, cycle: o.cycle === 360 ? 360 : 720, shared: true };
  } catch { toast('El enlace del trigger está dañado', 'bad'); return null; }
}

/* ===================== arranque ===================== */
window.addEventListener('DOMContentLoaded', () => {
  $$('.tab').forEach(t => (t.onclick = () => View.show(t.dataset.v)));
  setInterval(statusBar, 300);
  $('#btnHelp').onclick = showHelp;
  $('#btnImportYC').onclick = () => $('#fileYC').click();
  $('#fileYC').onchange = e => { importYCFiles([...e.target.files], 'user'); e.target.value = ''; };
  $('#btnOpenDir').onclick = () => {
    const inp = h('input', { type: 'file', webkitdirectory: true, multiple: true });
    inp.onchange = () => importYCFiles([...inp.files], 'folder');
    inp.click();
  };
  $('#btnExportMine').onclick = exportMine;
  Lib.init(); Ed.init(); Wheel.init(); Gen.init(); Cap.init(); Dev.init(); Eq.init(); Live.init(); Lab.init(); Fw.init(); Link.init(); Adv.init(); initWeb(); Com.init();
  const first = patFromHash() || Lib.items.find(i => i.id === 'p_4afe') || Lib.items[0];
  const crear = location.hash === '#rueda'; if (crear) history.replaceState(null, '', location.pathname);   /* «escribir la rueda», desde la web */
  Ed.open(first, { force: true, dirty: first.shared, inicio: !first.shared }).then(() => View.show(crear ? 'gen' : 'editor'));
  window.addEventListener('hashchange', () => { const p = patFromHash(); if (p) Ed.open(p, { dirty: true }); });   /* otro enlace pegado en la misma pestaña */
});
