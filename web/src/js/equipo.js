// SPDX-License-Identifier: GPL-3.0-or-later
// El equipo de la portada: el dibujo técnico (img/equipo.svg) con la pantalla del firmware viva dentro del LCD, los LED de
// cada canal y los botones funcionando. La pantalla usa los colores, la fuente y la distribución del firmware (160x128).
import { FUENTE } from './fuente.js';
import { $, $$ } from './common.js';

const W = 160, H = 128, C = { bg: '#0d1014', bar: '#141920', line: '#262e3a', tx: '#e6ebf2', acc: '#ffb020', cy: '#38d4e8', ok: '#3ccf7a', gr: '#9aa6b6', br: '#e00000' };
const LCD = [[394.2, 440.4], [697.8, 472.4], [696.3, 727.0], [392.5, 691.3]];   // esquinas del LCD en el dibujo

// matriz que lleva el rectángulo w×h a un cuadrilátero cualquiera (la perspectiva del dibujo)
function perspectiva(w, h, [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / d, k = (dx1 * sy - sx * dy1) / d;
  return `matrix3d(${[(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1].map(v => +v.toFixed(8)).join(',')})`;
}

export function crearEquipo(orden) {
  const cv = $('#hLcd'), x = cv.getContext('2d'), eq = $('#hEq'), den = $('.eqi', eq), leds = $$('.leds circle', eq); cv.style.transform = perspectiva(W * 4, H * 4, LCD);
  new ResizeObserver(() => (den.style.transform = `scale(${eq.clientWidth / 1252})`)).observe(eq);
  $$('button', eq).forEach(b => (b.onclick = () => orden(b.dataset.k)));
  const caja = (X, Y, w, h, col) => { x.fillStyle = col; x.fillRect(X * 4, Y * 4, w * 4, h * 4); };
  const texto = (X, Y, t, col, k = 1) => { for (const ch of t) { const o = (ch.charCodeAt(0) - 32) * 16; if (o >= 0 && o < 1520) for (let r = 0; r < 16; r++) for (let b = 0; b < 8; b++) if (FUENTE[o + r] >> (7 - b) & 1) caja(X + b * k, Y + r * k, k, k, col); X += 8 * k; } };
  return {
    // nombre, rpm y dos funciones: nivel del cigüeñal y de la leva en cada grado (0–720)
    dibujar(nombre, rpm, theta, cig, lev, vista = 720) {
      caja(0, 0, W, H, C.bg); caja(0, 0, W, 18, C.bar); caja(0, 0, 3, 18, C.br);
      texto(6, 1, 'TRIGGER LAB', C.tx); texto(2, 20, nombre.slice(0, 19), C.acc);
      const r = String(rpm); texto(86 - r.length * 16, 35, r, C.acc, 2); texto(92, 49, 'RPM', C.gr); caja(0, 106, W, 1, C.line); texto(2, 70, 'CIG', C.gr); texto(2, 87, 'LEV', C.gr);
      const onda = (f, y0, y1, col) => { let p = null; for (let i = 0; i < 127; i++) { const y = f(theta - (126 - i) * vista / 127) ? y1 : y0; caja(30 + i, y, 1, 1, col); if (p !== null && p !== y) caja(30 + i, Math.min(p, y), 1, Math.abs(p - y) + 1, col); p = y; } };
      onda(cig, 84, 73, C.acc); onda(lev, 101, 90, C.cy);
      if (rpm) texto(2, 109, 'GENERANDO', C.ok); else texto(2, 109, 'DETENIDO', C.gr); texto(86, 109, 'OK = MENU', C.gr); 
      const a = rpm && cig(theta), b = rpm && lev(theta); [a, b, 0, a, b, 0].forEach((v, i) => { if (leds[i].v !== !!v) { leds[i].v = !!v; leds[i].classList.toggle('on', !!v); } });
    },
  };
}
