// SPDX-License-Identifier: GPL-3.0-or-later
// El generador de la portada: un gabinete propio (no es la carcasa del fabricante) con la pantalla del firmware, viva.
import * as THREE from 'three';
import { FUENTE } from './fuente.js';

const W = 160, H = 128, C = { bg: '#0d1014', bar: '#141920', line: '#262e3a', tx: '#e6ebf2', acc: '#ffb020', cy: '#38d4e8', ok: '#3ccf7a', gr: '#9aa6b6', br: '#e00000' };
const CANALES = [0xffb020, 0x38d4e8, 0x9be15d, 0xff7a3c, 0xe36bff, 0x5b9dff];

function text(g, x, y, t, col, k = 1) {
  g.fillStyle = col;
  for (const ch of t) { const o = (ch.charCodeAt(0) - 32) * 16; if (o >= 0 && o < 1520) for (let r = 0; r < 16; r++) for (let b = 0; b < 8; b++) if (FUENTE[o + r] >> (7 - b) & 1) g.fillRect(x + b * k, y + r * k, k, k); x += 8 * k; }
}
const redondo = (w, h, r) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, 1.5 * Math.PI); return s; };

export function crearEquipo() {
  const g = new THREE.Group(), std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const add = (geo, m, x, y, z, to = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  const caja = (w, h, r, d, b) => { const e = new THREE.ExtrudeGeometry(redondo(w, h, r), { depth: d, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 14 }); e.translate(0, 0, -d); return e; };
  const negro = std(0x1b1e22, .55, .1), frente = std(0x33383e, .62, .25), goma = std(0x0d0f11, .75);
  add(caja(3.9, 2.5, .2, .62, .06), negro, 0, 0, 0);
  add(caja(3.68, 2.28, .13, .02, .02), frente, 0, 0, .075);
  add(caja(2.18, 1.8, .06, .02, .02), goma, -.6, .06, .11);
  // pantalla: luz propia, sin sombras ni reflejos que la laven
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8; tex.colorSpace = THREE.SRGBColorSpace;
  const pant = new THREE.Mesh(new THREE.PlaneGeometry(2.02, 1.616), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); pant.position.set(-.6, .06, .14); g.add(pant);
  // teclas: las flechas de los lados cambian de rueda; las de arriba y abajo, las RPM
  const teclas = [], tm = std(0xc9cdd0, .5, .1), rojo = std(0xd9140f, .5, .1), KX = 1.16, KY = .42;
  const flecha = new THREE.Shape(); flecha.moveTo(.075, 0); flecha.lineTo(-.045, .07); flecha.lineTo(-.045, -.07);
  const tecla = (dx, dy, act, a) => { const t = new THREE.Group(); t.position.set(KX + dx, KY + dy, .1); g.add(t); const m = add(new THREE.CylinderGeometry(.155, .17, .12, 32).rotateX(Math.PI / 2), act === 'ok' ? rojo : tm, 0, 0, .05, t); m.userData = { act, t }; teclas.push(m);
    if (a !== null) { const f = new THREE.Mesh(new THREE.ShapeGeometry(flecha), std(0x121315, .8)); f.raycast = () => {}; f.position.z = .113; f.rotation.z = a; t.add(f); } };
  tecla(.36, 0, 'der', 0); tecla(0, .36, 'mas', Math.PI / 2); tecla(-.36, 0, 'izq', Math.PI); tecla(0, -.36, 'menos', -Math.PI / 2); tecla(0, 0, 'ok', null);
  // perilla de amplitud
  const per = add(new THREE.CylinderGeometry(.24, .27, .26, 40).rotateX(Math.PI / 2), goma, KX, -.68, .2); const raya = new THREE.Mesh(new THREE.PlaneGeometry(.035, .17), new THREE.MeshBasicMaterial({ color: 0xffffff })); raya.position.set(.06, .1, .132); raya.rotation.z = -.55; per.add(raya);
  // seis salidas con su color, y los cables hacia la ECU
  CANALES.forEach((c, i) => {
    const px = -1.45 + i * .58, m = std(c, .5); add(new THREE.CylinderGeometry(.13, .13, .16, 28), goma, px, -1.38, -.3); add(new THREE.CylinderGeometry(.105, .105, .3, 28), m, px, -1.56, -.3);
    const cur = new THREE.CatmullRomCurve3([[0, -1.6], [.02, -2], [-.1 + i * .05, -2.7], [-.35 + i * .1, -6]].map(p => new THREE.Vector3(px + p[0], p[1], -.3))); add(new THREE.TubeGeometry(cur, 40, .05, 10), m, 0, 0, 0);
  });
  return {
    grupo: g, teclas,
    pulsar(m) { const t = m.userData.t; t.position.z = .04; setTimeout(() => (t.position.z = .1), 130); },
    // nombre, rpm y dos funciones: nivel del cigüeñal y de la leva en cada grado (0–720)
    dibujar(nombre, rpm, theta, cig, lev, vista = 720) {
      x.fillStyle = C.bg; x.fillRect(0, 0, W, H); x.fillStyle = C.bar; x.fillRect(0, 0, W, 18); x.fillStyle = C.br; x.fillRect(0, 0, 3, 18);
      text(x, 6, 1, 'TRIGGER LAB', C.tx); text(x, 2, 20, nombre.slice(0, 19), C.acc);
      const r = String(rpm); text(x, 70 - r.length * 8, 34, r, C.acc, 2); text(x, 94, 48, 'RPM', C.gr);
      x.fillStyle = C.line; x.fillRect(0, 105, W, 1); text(x, 2, 70, 'CIG', C.gr); text(x, 2, 87, 'LEV', C.gr);
      const onda = (f, y0, y1, col) => { x.fillStyle = col; let p = null; for (let i = 0; i < 128; i++) { const y = f(theta - (127 - i) * vista / 128) ? y1 : y0; x.fillRect(30 + i, y, 1, 1); if (p !== null && p !== y) x.fillRect(30 + i, Math.min(p, y), 1, Math.abs(p - y) + 1); p = y; } };
      onda(cig, 84, 73, C.acc); onda(lev, 101, 90, C.cy);
      if (rpm) text(x, 2, 109, 'GENERANDO', C.ok); else text(x, 2, 109, 'DETENIDO', C.gr); text(x, 86, 109, 'OK = MENU', C.gr); tex.needsUpdate = true;
    },
  };
}
