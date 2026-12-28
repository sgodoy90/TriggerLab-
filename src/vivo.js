// SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy
/* ===================== el equipo: el dibujo del YC600 es el equipo conectado =====================
   Su pantalla muestra lo que dice la de verdad (orden SCR), sus botones son los de verdad (orden KEY) y sus LED se encienden
   con cada salida. Sin equipo, simula el patrón del editor. */
const Eq = {
  F: Uint8Array.from('__FUENTE__'.match(/../g) || [], x => parseInt(x, 16)), items: null, scr: 1, sum: '', nuevo: null, prev: {}, big: false, bigUser: null, t: 0,
  C: { bg: 0x0882, bar: 0x10C4, line: 0x2167, tx: 0xE75E, acc: 0xFD84, cy: 0x3EBD, ok: 0x3E6F, gr: 0x9D36, br: 0xE000, bad: 0xFAEB },
  LCD: [[394.2, 440.4], [697.8, 472.4], [696.3, 727.0], [392.5, 691.3]],                                 // esquinas de la pantalla en el dibujo
  rgb: c => 0xff000000 | (c & 31) << 19 | (c >> 5 & 63) << 10 | (c >> 11) << 3,
  init() {
    const [w, hh] = [640, 512], [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = this.LCD;                      // la perspectiva del dibujo, para acostar la pantalla sobre él
    const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / d, k = (dx1 * sy - sx * dy1) / d;
    $('#eqLcd').style.transform = `matrix3d(${[(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / hh, (y3 - y0 + k * y3) / hh, 0, k / hh, 0, 0, 1, 0, x0, y0, 0, 1].map(v => +v.toFixed(8)).join(',')})`;
    const eq = $('#eq'), den = $('.eqi', eq); new ResizeObserver(() => { den.style.transform = `scale(${eq.clientWidth / 1252})`; }).observe(eq);
    this.cv = document.createElement('canvas'); this.cv.width = 160; this.cv.height = 128; this.cx = this.cv.getContext('2d'); this.im = this.cx.createImageData(160, 128); this.px = new Uint32Array(this.im.data.buffer);
    this.leds = $$('.eqb .leds circle');
    $$('.eqi button[data-k]').forEach(b => {
      let t; const stop = () => { clearTimeout(t); b.classList.remove('on'); }, k = +b.dataset.k;
      const rep = ms => { t = setTimeout(() => { this.key(k); rep(110); }, ms); };
      b.onpointerdown = e => { if (e.button) return; b.setPointerCapture(e.pointerId); b.classList.add('on'); this.key(k); if (k < 4) rep(420); };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = stop;
      b.onclick = e => { if (!e.detail) this.key(k); };                                                  // teclado
    });
    $('#eqLup').onclick = () => { this.bigUser = !this.big; this.zoom(); }; $('#eqDetX').onclick = () => { this.bigUser = false; this.zoom(); };
    $('#lvVC').onclick = () => this.vista('ciclo'); $('#lvVT').onclick = () => this.vista('tiempo'); this.vista(store.get('tl.vista', 'ciclo'));
    $$('.mdp[data-p] input').forEach(i => i.addEventListener('change', () => { const p = i.closest('.mdp').dataset.p; if (this.md === p) Live.devMode(p); }));
    $$('#pistas .cab .sw').forEach(b => (b.onclick = () => Live.canal(+b.closest('.cab').dataset.ch)));
    this.pista(); new ResizeObserver(() => this.medir()).observe($('#pistas')); this.modo(es('FIJO'));
  },
  vista(v) { Live.vista = v; store.set('tl.vista', v); $('#lvVC').setAttribute('aria-pressed', v === 'ciclo'); $('#lvVT').setAttribute('aria-pressed', v !== 'ciclo'); $('#lvTdiv').classList.toggle('hidden', v === 'ciclo'); },
  modo(m) {
    const k = { FIJO: 'fix', RAMPA: 'ramp', BARRIDO: 'sweep', RALENTI: 'idle', ARRANQUE: 'crank' }[m]; if (!k || this.md === k) return; this.md = k;
    $$('.mdt button').forEach(b => { b.classList.toggle('on', b.dataset.md === k); b.setAttribute('aria-pressed', b.dataset.md === k); }); $$('.mdp[data-p]').forEach(p => (p.hidden = p.dataset.p !== k));
  },
  // ---- botones ----
  async key(k) {
    if (Live.connected && Live.yc && this.nuevo !== false) { Live.mdUserT = 0; Live.rpmUserT = 0; await Live.cmd('KEY ' + k); this.pedir(); if (this.scr === 1) Live.askST(); return; }
    if (k === 2 || k === 3) return Live.setRpm(Math.max(0, Math.round(Live.rpm / 50) * 50 + (k === 2 ? 50 : -50)));
    if (Live.connected) {                                                                                  // firmware anterior a 1.7 o Arduino
      if (k === 5) return $(Live.running ? '#lvStop' : '#lvRun').click();
      if (k < 2 && Live.yc && Fw.pats.length) { const l = Fw.pats, i = l.findIndex(p => p.n === Live.devSlot), p = l[(i + (k ? -1 : 1) + l.length) % l.length]; return Live.cmd('SLOT ' + p.n); }
      return toast('Para manejar el menú desde aquí hace falta el firmware 1.7: use «Actualizar», arriba.', 'warn');
    }
    if (k === 5) return $('#lvPause').click();
    if (k < 2) { const l = Lib.items, i = Math.max(0, l.findIndex(x => x.id === Ed.srcId)); await Ed.open(l[(i + (k ? -1 : 1) + l.length) % l.length]); return View.show('live'); }
    toast('Con el YC600 conectado, este botón abre su menú.');
  },
  // ---- lo que dice la pantalla de verdad ----
  pedir() { if (this.nuevo === false || !Live.connected || !Live.yc || Link.hold || document.hidden) return; clearTimeout(this.pT); this.pT = setTimeout(() => Live.cmd('SCR ' + (this.sum || '0')), 30); },
  onScr(l) {
    this.nuevo = true; if (l === 'SCR =') return;
    const p = l.split('\t'), c = p[0].match(/^SCR ([0-9A-F]{8}) ([0-9A-F]) ([0-9A-F]{3})/); if (!c) return;
    this.sum = c[1]; const antes = this.scr; this.scr = parseInt(c[2], 16); this.slot = parseInt(c[3], 16);
    this.items = p.slice(1, -1).map(t => ({ x: parseInt(t.slice(0, 2), 16), y: parseInt(t.slice(2, 4), 16), s: +t[4], fg: parseInt(t.slice(5, 9), 16), bg: parseInt(t.slice(9, 13), 16), t: t.slice(13) }));
    if ((antes === 1) !== (this.scr === 1)) { this.bigUser = null; this.zoom(); }
    if (this.slot && !this.prev[this.slot]) this.leerPrev(this.slot);
  },
  async leerPrev(n) {
    if (this.lee) return; this.lee = true;
    const r = await Fw.cmd('GETS ' + n, /^(NAME |ERR)/, 2500), m = r.map(l => l.match(/^PAT (\d+) (\d+) ([0-9A-Fa-f]+)/)).find(Boolean); this.lee = false;
    if (m) this.prev[n] = { n: +m[2], cycle: +m[1], d: m[3].match(/../g).map(x => { const c = parseInt(x, 16); return ((c & 7) << 3) | ((c >> 3) & 7); }) };
  },
  olvidar() { this.items = null; this.scr = 1; this.sum = ''; this.nuevo = null; this.prev = {}; this.bigUser = null; this.zoom(); },
  zoom() { this.big = this.bigUser === null ? this.scr !== 1 && this.scr !== 0 : this.bigUser; $('#eqDet').classList.toggle('hidden', !this.big); },
  // ---- dibujo de la pantalla, con la fuente y los colores del firmware ----
  caja(x, y, w, hh, c) { const v = this.rgb(c); for (let j = Math.max(0, y); j < Math.min(128, y + hh); j++) this.px.fill(v, j * 160 + Math.max(0, x), j * 160 + Math.min(160, x + w)); },
  letra(x, y, ch, fg, bg, s) { const o = (ch.charCodeAt(0) - 32) * 16; for (let r = 0; r < 14; r++) { if (y + r * s >= 128) break; const b = this.F[o + r + 2] || 0; for (let i = 0; i < 8; i++) this.caja(x + i * s, y + r * s, s, s, b >> (7 - i) & 1 ? fg : bg); } },
  franja(y, sh, p, ch, col, vivo) {                                                                       // igual que strip_buf del firmware
    const n = p.n, base = p.base || p, W = 130, X = 28, o = vivo ? Live.phSteps(p, ch) : 0, lv = i => Core.bit(p.d[((Math.floor(i + o) % n) + n) % n], ch);
    let ed = 0, mi = n, last = -1; for (let i = 0; i < 2 * n; i++) { const a = Core.bit(base.d[i % n], ch), b = Core.bit(base.d[(i + n - 1) % n], ch); if (a !== b && i < n) ed++; if (a && !b) { if (last >= 0) mi = Math.min(mi, i - last); last = i; } }
    const den = ed * 10 > W * 6, f = [], v = this.rgb(col); for (let x = 0; x < W; x++) { const i = Math.floor(x * n / W); let e = 0; if (den) for (let t = 0; t < Math.max(mi, Math.ceil(n / W)); t++) if (lv(i - t) && !lv(i - t - 1)) { e = 2; break; } f.push(lv(i) | e); }
    const put = (x, r) => { this.px[(y + r) * 160 + X + x] = v; };
    for (let x = 0; x < W; x++) { const a = f[x] & 1; if (den ? f[x] & 2 : x && (f[x - 1] & 1) !== a) for (let r = 0; r < sh; r++) put(x, r); else put(x, a ? 0 : sh - 1); }
  },
  ondas(y1, y2, sh, p, vivo) {
    const w = Core.wheelLabel(p.base || p); this.caja(28, y1, 130, sh, this.C.bg); this.caja(28, y2, 130, sh, this.C.bg);
    if (w.crank > 0) this.franja(y1, sh, p, w.crank, this.C.acc, vivo);
    if (w.cam2 > 0) { const hh = sh >> 1; this.franja(y2, hh, p, w.cam, this.C.cy, vivo); this.franja(y2 + hh + 1, sh - hh - 1, p, w.cam2, this.C.ok, vivo); } else if (w.cam > 0) this.franja(y2, sh, p, w.cam, this.C.cy, vivo);
    if (vivo && Live.rpm > 0 && !(Live.connected && !Live.running)) { const x = 28 + Math.floor((((Live.phase % p.n) + p.n) % p.n) / p.n * 130); for (const y of [y1, y2]) this.caja(x, y, 1, sh, 0xFFFF); }
  },
  principal(p) {                                                                                           // sin equipo, o con un firmware que no manda su pantalla
    const C = this.C, w = Core.wheelLabel(p), g = Live.connected ? Live.running : !Live.paused, R = (t, n) => t.slice(0, n).padStart(n), T = (x, y, t, fg, s = 1, bg = C.bg) => ({ x, y, s, fg, bg, t });
    return [T(6, 0, 'TRIGGER LAB', C.tx, 1, C.bar), T(110, 0, R(Live.connected ? (Live.devSlot ? 'P' + Live.devSlot : 'USB') : 'STUDIO', 6), C.gr, 1, C.bar), T(0, 15, Core.toAscii(patName(p)).slice(0, 20), C.tx), T(0, 29, w.label, C.acc), T(4, 44, R(String(Live.rpm), 5), C.acc, 2), T(92, 56, 'RPM', C.gr),
      T(0, 74, w.crank > 0 ? 'CIG' : '', C.gr), T(0, 88, w.cam > 0 ? 'LEV' : '', C.gr), T(2, 108, !g ? 'PARADO' : Live.rpm ? 'GENERANDO' : 'QUIETO', !g ? C.bad : Live.rpm ? C.ok : C.gr), T(86, 108, R(Live.connected ? 'OK = MENU' : 'SIMULADO', 9), C.gr)];
  },
  dibujar(p) {
    const C = this.C, it = Live.connected && this.items ? this.items : this.principal(p), scr = Live.connected && this.items ? this.scr : 1;
    this.caja(0, 0, 160, 128, C.bg); this.caja(0, 0, 160, 14, C.bar); this.caja(0, 0, 3, 14, C.br); if (scr === 1) this.caja(0, 103, 160, 1, C.line);
    for (const t of it) { if (scr !== 1 && t.x === 6 && t.y && t.bg === C.bar) { this.caja(3, t.y, 157, 14, C.bar); this.caja(0, t.y, 3, 14, C.acc); } }
    for (const t of it) for (let i = 0; i < t.t.length; i++) if (t.t[i] !== ' ' || t.bg !== C.bg) this.letra(t.x + i * 8 * t.s, t.y, t.t[i], t.fg, t.bg, t.s);
    if (scr === 1) this.ondas(75, 89, 10, p, true);
    if (scr === 3 && this.slot && this.prev[this.slot]) { const q = this.prev[this.slot], en = $('#mdLang').value === '1'; this.ondas(90, 102, 9, q, false); [...(en ? 'CKP' : 'CIG')].forEach((c, i) => this.letra(i * 8, 88, c, C.gr, C.bg, 1)); if (Core.wheelLabel(q).cam > 0) [...(en ? 'CMP' : 'LEV')].forEach((c, i) => this.letra(i * 8, 100, c, C.gr, C.bg, 1)); }
    if (scr === 8) [['TRIGGER LAB', 44, C.tx], ['Firmware ' + Link.ver, 86, C.tx], [Fw.pats.length ? `Patrones: ${Fw.pats.length}` : '', 100, C.gr]].forEach(([t, y, c]) => [...t].forEach((ch, i) => this.letra(80 - t.length * 4 + i * 8, y, ch, c, C.bg, 1)));
    this.cx.putImageData(this.im, 0, 0);
    const a = $('#eqLcd').getContext('2d'); a.imageSmoothingEnabled = false; a.drawImage(this.cv, 0, 0, 640, 512);
    if (this.big) { const z = $('#eqZoom').getContext('2d'); z.imageSmoothingEnabled = false; z.drawImage(this.cv, 0, 0, 480, 384); }
  },
  led(ch, lv) { const c = this.leds && this.leds[ch - 1]; if (!c) return; c.style.fill = lv ? CH_COL[ch - 1] : ''; c.style.opacity = lv ? (0.4 + 0.12 * lv).toFixed(2) : ''; c.style.filter = lv > 1 ? `drop-shadow(0 0 ${3 + 3 * lv}px ${CH_COL[ch - 1]})` : ''; },
  // ---- pistas ----
  pista() {
    const o = $('#osc'), tip = $('#lvTip');
    const donde = e => { const r = o.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, l = (this.lan || []).find(q => y >= q.y && y < q.y + q.h); return { x, y, w: r.width, l }; };
    const pasoEn = (q, p) => { const s = Live.xPos(q.x / q.w, p); return ((Math.floor(s) % p.n) + p.n) % p.n; };
    const diente = (q, p) => {                                                                            // número de diente bajo el puntero (0 = no hay)
      const w = Core.wheelLabel(p).crank; if (w < 1 || !q.l || !p.d.every(v => Core.bit(v, q.l.ch) === Core.bit(v, w))) return 0;
      const i = pasoEn(q, p); if (!Core.bit(p.d[i], w)) return 0; let c = 0; for (let k = 0; k <= i; k++) if (Core.bit(p.d[k], w) && !Core.bit(p.d[(k + p.n - 1) % p.n], w)) c++; return c;
    };
    const grupo = (q, p) => { if (!q.l || !Live.phOK || !Live.connected) return -1; const g = Core.camGroups(p); return g[0].includes(q.l.ch) ? 0 : g[1].includes(q.l.ch) ? 1 : -1; };
    const dice = (q, t) => { tip.classList.toggle('hidden', !t); if (t) { setT(tip, t); tip.style.left = clamp(q.x, 60, q.w - 60) + 'px'; tip.style.top = Math.max(30, q.l ? q.l.y + 34 : q.y) + 'px'; } };
    const rot = g => `Leva ${g + 1}: ${Live.ph[g] > 0 ? '+' : ''}${fmt(Live.ph[g] / 10, 1)}°`;
    o.onpointerdown = e => {
      const p = Live.cur(), q = donde(e); if (!p || e.button) return; const g = grupo(q, p);
      if (g >= 0) { this.dr = { g, x: q.x, v: Live.ph[g], w: q.w }; o.setPointerCapture(e.pointerId); dice(q, rot(g)); return; }
      const t = Live.connected && Live.yc ? diente(q, p) : 0; if (t) { Live.flUserT = 0; const v = t === Live.devTooth ? 0 : t; Live.devTooth = v; Live.devFlt = v ? Live.devFlt | 4 : Live.devFlt & ~4; $('#flTooth').value = v; Live.cmd('FAULT TOOTH ' + v); }
    };
    o.onpointermove = e => {
      const p = Live.cur(), q = donde(e); if (!p) return;
      if (this.dr) { const paso = +$('#phStep').value * 10, dg = (q.x - this.dr.x) / this.dr.w * Live.anchoGrados(p) * (Live.devFlt & 16 ? -1 : 1); Live.phSet(this.dr.g, Math.round((this.dr.v - dg * 10) / paso) * paso); q.l = (this.lan || []).find(l => Core.camGroups(p)[this.dr.g].includes(l.ch)); return dice(q, rot(this.dr.g)); }
      const g = grupo(q, p), t = g < 0 && Live.connected && Live.yc ? diente(q, p) : 0; o.style.cursor = g >= 0 ? 'ew-resize' : t ? 'pointer' : ''; dice(q, t ? (t === Live.devTooth ? `Diente ${t}: clic para devolverlo` : `Diente ${t}: clic para quitarlo`) : '');
    };
    o.onpointerup = o.onpointercancel = () => { this.dr = null; tip.classList.add('hidden'); }; o.onpointerleave = () => { if (!this.dr) tip.classList.add('hidden'); };
  },
  medir() { this.lan = $$('#pistas .cab').map(c => ({ ch: +c.dataset.ch, y: c.offsetTop, h: c.offsetHeight, el: c, cr: $('.cr', c), cv: $('.cv', c), v: c.classList.contains('vacia') })); },
  cabezas(p, chs) {                                                                                       // qué es cada pista, y el desfase en la primera de cada leva
    const w = Core.wheelLabel(p), g = Core.camGroups(p), key = [p.n, p.cycle, w.label, chs.join(), g.join('/'), Live.yc, Live.axOK, [1, 2, 3, 4, 5, 6].map(c => +Live.canalOff(p, c)).join('')].join('|'); if (key === this.ck) return; this.ck = key;
    const cr = w.crank > 0 ? w.crank : 0, dos = g[0].length && g[1].length;
    for (const l of this.lan) {
      const ch = l.ch, u = chs.includes(ch), esC = cr && p.d.every(v => Core.bit(v, ch) === Core.bit(v, cr)), k = g[0].includes(ch) ? 1 : g[1].includes(ch) ? 2 : 0;
      setT(l.cr, (CH_KIND(ch) === 'hall' ? 'Hall' : 'Magnético') + (!usedChannels(p).includes(ch) ? (u ? '' : Live.canalOff(p, ch) ? ' · apagado' : ' · libre') : esC ? ' · cigüeñal' : k ? (dos ? ' · leva ' + k : ' · leva') : ''));
      l.el.classList.toggle('vacia', !u); l.el.classList.toggle('aux', u && !usedChannels(p).includes(ch)); l.el.style.setProperty('--c', CH_COL[ch - 1]);
    }
    this.lan.forEach(l => { const on = usedChannels(p).includes(l.ch), b = $('.sw', l.el); b.setAttribute('aria-checked', String(on)); b.disabled = !on && !Live.canalOff(p, l.ch); b.title = on ? 'Apagar este canal' : 'Prender este canal'; });
    [0, 1].forEach(i => { const b = $('#phB' + (i + 1)), to = Live.yc && g[i].length ? this.lan[g[i][0] - 1].el : $('#phHome'); if (b.parentElement !== to) to.append(b); });
    this.medir();
  },
  cuadro(ts, p) {                                                                                         // ~25 veces por segundo, solo con la pestaña a la vista
    if (ts - this.t < 38) return; this.t = ts; this.dibujar(p);
    if (Live.connected && Live.yc && ts - (this.tp || 0) > 450) { this.tp = ts; this.pedir(); }
    setT($('#eqT'), Live.connected && Live.yc ? (this.nuevo === false ? '' : 'Es su equipo: los botones y la pantalla responden de verdad.') : '');
  },
};
