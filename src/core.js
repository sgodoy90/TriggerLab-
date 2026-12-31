/* SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy */
/* ===== YC600 Studio – núcleo (formato .yc, trama USB, generador, cuantizador) ===== */
const Core = (() => {
  const MAX_STEPS = 240, MIN_STEPS = 2, MAX_EN = 17, MAX_ZH = 6, MAX_SLOT = 99;

  // ---- Canales del YC600 ----
  // Orden real de bits (confirmado en Form1.save_chart_file / chart_from_file del original):
  // CH1..CH3 (Hall) = bits 3,4,5 · CH4..CH6 (magnético) = bits 0,1,2
  const CHANNELS = [
    { ch: 1, kind: 'hall', role: 'Cigüeñal', short: 'CKP' },
    { ch: 2, kind: 'hall', role: 'Leva', short: 'CMP' },
    { ch: 3, kind: 'hall', role: 'Leva', short: 'CMP' },
    { ch: 4, kind: 'mag', role: 'Cigüeñal', short: 'CKP' },
    { ch: 5, kind: 'mag', role: 'Leva', short: 'CMP' },
    { ch: 6, kind: 'mag', role: 'Leva', short: 'CMP' },
  ];

  const CH_BIT = [null, 3, 4, 5, 0, 1, 2];
  const mask = ch => 1 << CH_BIT[ch];
  const bit = (v, ch) => (v >> CH_BIT[ch]) & 1;

  // ---- Texto ----
  function toAscii(s) {
    return String(s || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/ñ/g, 'n').replace(/Ñ/g, 'N')
      .replace(/[^\x20-\x7e]/g, '')
      .replace(/[|,]/g, ' ');
  }

  // ---- .yc ----
  function parseYC(text) {
    const s = String(text).replace(/^﻿/, '').trim();
    const parts = s.split('|');
    if (parts.length !== 5) throw new Error('Formato .yc inválido (se esperaban 5 secciones)');
    const d = parts[0].split(',').map(x => parseInt(x, 10));
    const n = d[0];
    if (!(n >= MIN_STEPS && n <= MAX_STEPS) || d.length !== n + 1 || d.slice(1).some(v => !(v >= 0 && v <= 63)))
      throw new Error('Datos de forma de onda inválidos');
    const field = (p) => { const i = p.indexOf(','); return [parseInt(p.slice(0, i), 10), p.slice(i + 1)]; };
    const [, zh] = field(parts[1]);
    const [, en] = field(parts[2]);
    const fv = parts[3].split(',');
    const flags = parts[4].replace(/\r?\n/g, '').split(',').map(x => x.trim() === 'True');
    while (flags.length < 6) flags.push(true);
    return { n, d: d.slice(1), zh, en, freq: parseInt(fv[0], 10) || 10, volt: parseFloat(fv[1]) || 1.25, flags: flags.slice(0, 6) };
  }

  function voltStr(v) { // C# Double.ToString(): 1.25, 2, 1.5
    return String(+(+v).toFixed(2));
  }

  function serializeYC(p) {
    const zh = p.zh || '', en = p.en || '';
    const flags = (p.flags && p.flags.length === 6 ? p.flags : [true, true, true, true, true, true]);
    return '﻿' + [
      [p.n, ...p.d.slice(0, p.n)].join(','),
      zh.length + ',' + zh,
      en.length + ',' + en,
      (p.freq | 0) + ',' + voltStr(p.volt ?? 1.25),
      flags.map(b => (b ? 'True' : 'False')).join(','),
    ].join('|') + '\r\n';
  }

  function fileNameYC(p) {
    return ((p.zh || '') + (p.en || 'patron')).replace(/[\\/:*?"<>|]/g, '_') + '.yc';
  }

  // ---- Trama USB (protocolo descifrado de YC600.exe, Form6) ----
  const PROBE = [0x68, 0x00, 0x05, 0x68, 0x00, 0x00, 0x00, 0x01, 0x01, 0x02, 0x16];

  function glyphBytes(zh, glyphs) {
    const out = [];
    for (const c of zh) {
      const hex = glyphs[c] || glyphs['?'];
      for (let i = 0; i < 64; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
    }
    return out;
  }

  function buildDownloadFrame(p, slot, glyphs) {
    if (!(slot >= 1 && slot <= MAX_SLOT)) throw new Error('Posición fuera de rango (1–99)');
    const zh = p.zh || '', en = p.en || '';
    const f = [slot, 0, p.n, 0, zh.length * 32, 0, en.length];
    const fr = p.freq | 0, vt = Math.round((p.volt ?? 1.25) * 100);
    f.push((fr >> 8) & 255, fr & 255, (vt >> 8) & 255, vt & 255);
    for (let i = 0; i < p.n; i++) f.push(p.d[i] & 255);
    if (zh.length) f.push(...glyphBytes(zh, glyphs));
    for (const c of en) f.push(c.charCodeAt(0) & 255);
    const L = 4 + f.length;
    const out = [0x68, (L >> 8) & 255, L & 255, 0x68, 0x00, 0x00, 0x00, 0x06, ...f];
    let cs = 0;
    for (let i = 4; i < out.length; i++) cs = (cs + out[i]) & 255;
    out.push(cs, 0x16);
    return out;
  }

  // Trama genérica del protocolo: 68 LL LL 68 00 00 00 <orden> <datos> CS 16
  function buildFrame(cmd, data = []) {
    const L = 4 + data.length;
    const out = [0x68, (L >> 8) & 255, L & 255, 0x68, 0x00, 0x00, 0x00, cmd & 255, ...data];
    let cs = 0;
    for (let i = 4; i < out.length; i++) cs = (cs + out[i]) & 255;
    out.push(cs, 0x16);
    return out;
  }

  // Analiza respuesta del equipo. Devuelve null si incompleta, {ok, kind} si válida.
  function parseReply(buf) {
    const i = buf.indexOf(0x68);
    if (i < 0) return null;
    const b = buf.slice(i);
    if (b.length < 3) return null;
    const need = ((b[1] << 8) | b[2]) + 6;
    if (b.length < need || need < 8) return need < 8 && b.length >= 8 ? { ok: false, kind: 'bad' } : null;
    const fr = b.slice(0, need);
    if (fr[3] !== 0x68) return { ok: false, kind: 'bad' };
    let cs = 0;
    for (let k = 4; k < need - 2; k++) cs = (cs + fr[k]) & 255;
    if (cs !== fr[need - 2]) return { ok: false, kind: 'checksum' };
    if (fr[7] === 1) return { ok: true, kind: 'hello', frame: fr };
    if (fr[7] === 6) return { ok: fr[8] === 1, kind: fr[8] === 1 ? 'saved' : 'rejected', frame: fr };
    return { ok: false, kind: 'unknown', frame: fr };
  }

  // ---- Cuantización de flancos a la rejilla de pasos ----
  // pulses: [{rise, fall, exact}] en grados dentro del ciclo C (fall puede ser > C si cruza el final)
  function edgeError(pulses, N, C) {
    let worst = 0;
    const step = C / N;
    for (const p of pulses) for (const e of [p.rise, p.fall]) {
      const x = e / step;
      worst = Math.max(worst, Math.abs(x - Math.round(x)) * step);
    }
    return worst;
  }

  function quantOK(pulses, N, C) {
    // Cada pulso conserva ≥1 paso alto y queda ≥1 paso bajo entre pulsos del mismo trazo
    const step = C / N;
    const q = pulses.map(p => {
      let r = Math.round(p.rise / step), f = Math.round(p.fall / step);
      return [r, f];
    }).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < q.length; i++) {
      if (q[i][1] - q[i][0] < 1) return false;
      const nxt = i + 1 < q.length ? q[i + 1][0] : q[0][0] + N;
      if (q.length > 1 && nxt - q[i][1] < 1) return false;
      if (q[i][1] - q[i][0] >= N) return false;
    }
    return true;
  }

  // traces: [{pulses:[...], exact:bool}] – exact = debe caer justo en la rejilla
  function candidates(traces, C, maxN = MAX_STEPS) {
    const res = [];
    for (let N = MIN_STEPS; N <= maxN; N++) {
      let ok = true, err = 0, exactErr = 0;
      for (const t of traces) {
        if (!t.pulses.length) continue;
        if (!quantOK(t.pulses, N, C)) { ok = false; break; }
        const e = edgeError(t.pulses, N, C);
        if (t.exact) exactErr = Math.max(exactErr, e);
        err = Math.max(err, e);
      }
      if (ok && exactErr < 1e-6) res.push({ N, err, deg: C / N });
    }
    return res;
  }

  function chooseN(traces, C) {
    const cs = candidates(traces, C);
    if (!cs.length) return null;
    // Preferimos exactitud; si hay varias exactas, la más corta (más limpia de editar).
    const exact = cs.filter(c => c.err < 1e-6);
    if (exact.length) return { ...exact[0], list: cs };
    let best = cs[0];
    for (const c of cs) if (c.err + 0.002 * c.N < best.err + 0.002 * best.N) best = c;
    return { ...best, list: cs };
  }

  function rasterize(traces, N, C) {
    const d = new Array(N).fill(0);
    const step = C / N;
    for (const t of traces) {
      const mask = t.channels.reduce((m, ch) => m | (1 << CH_BIT[ch]), 0);
      if (!mask) continue;
      for (const p of t.pulses) {
        let r = Math.round(p.rise / step), f = Math.round(p.fall / step);
        if (f <= r) f = r + 1;
        for (let i = r; i < f; i++) d[((i % N) + N) % N] |= mask;
      }
    }
    return d;
  }

  // ---- Generador paramétrico ----
  // cfg: {cycle, crank:{on,teeth,missing,rot(360|720),duty,phase,channels}, cam:{on,pulses:[{start,width}],channels}}
  function wheelPulses(w, C) {
    const pitch = w.rot / w.teeth;
    const count = Math.round(w.teeth * C / w.rot);
    const out = [];
    for (let k = 0; k < count; k++) {
      const idx = k % w.teeth;
      if (w.gaps ? w.gaps.includes(idx) : idx >= w.teeth - (w.missing || 0)) continue;   // gaps: dientes quitados a mano
      const rise = (w.phase || 0) + k * pitch;
      out.push({ rise, fall: rise + pitch * (w.duty ?? 50) / 100 });
    }
    // dientes especiales que no caen en la rejilla (el ancho que Honda pone dentro del hueco), en grados de la rueda
    for (const x of w.extra || []) for (let r = 0; r < C; r += w.rot) out.push({ rise: r + (w.phase || 0) + x.start, fall: r + (w.phase || 0) + x.start + x.width });
    return out.sort((a, b) => a.rise - b.rise);
  }

  // Pulsos de leva → tramos en alto. low: la señal está arriba y en cada pulso baja (así dan muchas Hall): se generan los huecos.
  function levaAltos(c, C) {
    const l = c.pulses.map(p => ({ start: ((+p.start % C) + C) % C, width: Math.min(C, Math.abs(+p.width)) })).filter(p => p.width > 0);
    if (!c.low || !l.length) return l;
    l.sort((a, b) => a.start - b.start); const o = []; let fin = l[0].start;
    for (const p of [...l, { start: l[0].start + C, width: 0 }]) { if (p.start - fin > 1e-9) o.push({ start: fin % C, width: p.start - fin }); fin = Math.max(fin, p.start + p.width); }
    return o;
  }
  function generate(cfg) {
    const C = cfg.cycle;
    const traces = [];
    if (cfg.crank && cfg.crank.on) traces.push({ name: 'crank', exact: true, pulses: wheelPulses(cfg.crank, C), channels: cfg.crank.channels });
    for (const key of ['cam', 'cam2']) {
      const c = cfg[key];
      if (c && c.on && c.pulses.length) traces.push({
        name: key, exact: true, channels: c.channels,
        pulses: levaAltos(c, C).map(p => ({ rise: p.start, fall: p.start + p.width })),
      });
    }
    let pick = cfg.n ? { N: cfg.n, err: Math.max(...traces.map(t => edgeError(t.pulses, cfg.n, C)), 0) } : chooseN(traces, C);
    if (!pick) {
      // Sin rejilla exacta: relajamos exactitud
      traces.forEach(t => t.exact = false);
      pick = chooseN(traces, C);
    }
    if (!pick) throw new Error('No cabe en 240 pasos: reduzca dientes o use ciclo de 360°');
    const d = rasterize(traces, pick.N, C);
    return { n: pick.N, d, err: pick.err, list: pick.list || [] };
  }

  // ---- Rueda escrita como en el taller: 60-2 · 36-2-2-2 · 36-1 + 1 · distribuidor 4+1, 24+4+1 ----
  // Devuelve { cfg, nombre } o lanza un error que dice qué falta. leva: pulsos de leva si se quieren aparte.
  function parseRueda(txt, { rot, leva } = {}) {
    const t = String(txt || '').toLowerCase().replace(/[–—−]/g, '-').replace(/leva(s)?|cams?|dientes?|distribuidor|teeth|tooth|distributor/g, ' ').replace(/[,;&]| y | and /g, '+').replace(/\s*([-+])\s*/g, '$1').trim();
    const parts = t.split(/\+|\s+/).filter(Boolean); if (!parts.length) throw new Error('Escriba la rueda, por ejemplo 60-2.');
    if (!/^\d+(-\d+)*$/.test(parts[0])) throw new Error('No se entiende. Escriba dientes y faltantes: 60-2, 36-1, 24.');
    const [n, ...falt] = parts[0].split('-').map(Number), tot = falt.reduce((a, b) => a + b, 0);
    if (n < 1 || n > 120) throw new Error('La rueda puede tener de 1 a 120 posiciones.');
    if (tot >= n) throw new Error('Faltan más dientes de los que hay.');
    const levas = parts.slice(1).map(Number); if (levas.some(x => !(x >= 0 && x <= 24)) || levas.length > 2) throw new Error('Después del signo + va cuántos pulsos da la leva, de 1 a 24.');
    const gira = rot || (!tot && levas.length ? 720 : 360), hayLeva = (leva && leva.length) || levas.some(Boolean), C = hayLeva || gira === 720 ? 720 : 360;
    const r = { on: true, teeth: n, missing: tot, rot: gira, duty: 50, phase: 0, channels: [1, 4] };
    if (falt.length > 1) {   // varios huecos: 36-2-2-2 es el de Subaru y Mazda; los demás se reparten parejos
      const fin = n === 36 && falt.join() === '2,2,2' ? [18, 30, 36] : falt.map((_, i) => Math.round((i + 1) * n / falt.length));
      r.gaps = fin.flatMap((f, i) => Array.from({ length: falt[i] }, (_, k) => f - falt[i] + k)).sort((a, b) => a - b);
    }
    const paso = gira / n, uno = k => (k === 1 ? (gira === 720 ? [{ start: Math.floor(n * 0.17) * paso + paso / 4, width: Math.min(60, paso / 2) }] : [{ start: 60, width: 180 }]) : Array.from({ length: k }, (_, i) => ({ start: i * 720 / k + (gira === 720 ? paso / 4 : 0), width: Math.min(360 / k, 60) })));
    const off = { on: false, pulses: [], channels: [2, 5] }, cam = leva && leva.length ? { on: true, pulses: leva, channels: [2, 5] } : levas[0] ? { on: true, pulses: uno(levas[0]), channels: [2, 5] } : off;
    const cfg = { cycle: C, crank: r, cam }; if (levas[1]) cfg.cam2 = { on: true, pulses: uno(levas[1]).map(p => ({ ...p, start: (p.start + 600) % 720 })), channels: [3, 6] };
    return { cfg, nombre: toAscii((parts[0] + (levas.length ? '+' + levas.join('+') : leva && leva.length ? '+' + leva.length : '')).toUpperCase()).slice(0, 17) };
  }

  // Dientes añadidos: caen entre dos de la rejilla sin que falte ninguno (Honda K: 12+1; GM: 6+1). Devuelve sus índices, o [] si la
  // rueda no es así: todo lo demás tiene que ir parejo. C: los flancos son de un ciclo cerrado; sin C, de una grabación.
  function anadidos(r, C) {
    const n = r.length, iv = r.map((x, i) => (i + 1 < n ? r[i + 1] : C ? r[0] + C : NaN) - x); if (!C) iv.pop();
    const L = iv.length; if (n < 6) return [];
    const at = i => iv[((i % L) + L) % L], medio = i => { const a = C ? i - 6 : Math.max(0, Math.min(L - 13, i - 6)), v = []; for (let j = 0; j < Math.min(13, L); j++) v.push(at(a + j)); return v.sort((x, y) => x - y)[v.length >> 1]; };
    const ex = []; let mal = 0, tot = 0, i = 0, fin = L;
    if (C) { while (i < L && at(i) < 0.8 * medio(i)) i++; fin = i + L; }
    for (; i < fin; i++) {
      const m = medio(i), a = at(i) / m, b = i + 1 < fin ? at(i + 1) / m : NaN; tot++;
      if (a < 0.8 && b < 0.8 && a > 0.12 && b > 0.12 && Math.abs(a + b - 1) < 0.15) { ex.push((i + 1) % n); i++; } else if (Math.abs(a - 1) > 0.25 && !(i === 0 && !C) && i !== fin - 1) mal++;
    }
    return mal > (C ? 0 : tot * 0.02) || ex.length * 4 > n - ex.length ? [] : ex.sort((x, y) => x - y);
  }

  // ---- Detección de rueda fónica en flancos medidos ----
  // rises: grados de flancos de subida (ordenados) dentro de [0,C)
  function detectWheel(rises, C) {
    if (rises.length < 6) return null;
    const ex = anadidos(rises, C); if (ex.length) { const s = new Set(ex), w = detectWheel(rises.filter((_, i) => !s.has(i)), C); if (w && !w.missing) return { ...w, extra: ex.map(i => rises[i]) }; }
    const iv = rises.map((r, i) => (i + 1 < rises.length ? rises[i + 1] : rises[0] + C) - r);
    const m0 = [...iv].sort((a, b) => a - b)[Math.floor(iv.length * 0.35)];
    const normal = iv.filter(v => v < 1.5 * m0).sort((a, b) => a - b);
    const m = normal[Math.floor(normal.length / 2)];
    let missing = 0; const gaps = [];
    iv.forEach((v, i) => { const k = Math.round(v / m); if (k >= 2) { missing += k - 1; gaps.push(i); } });
    const regular = iv.every(v => Math.abs(v / m - Math.round(v / m)) < 0.3);
    if (!regular) return null;
    const P = rises.length + missing;
    const perRev = P * 360 / C;
    return { positions: P, pitch: C / P, missing, gaps, perRev, missingPerRev: missing * 360 / C, teethInCycle: rises.length };
  }

  // Reconstruye pulsos ideales de rueda a partir de flancos medidos
  // fin: los dientes se miden por donde terminan (inductivos con el flanco de bajada limpio)
  function idealWheel(todos, C, wheel, anchos, fin) {
    const pitch = C / wheel.positions, marca = p => (fin ? p.fall % C : p.rise), suelto = p => !!wheel.extra && wheel.extra.some(x => Math.abs(x - marca(p)) < 1e-6), pulsesDeg = todos.filter(p => !suelto(p));
    const rises = pulsesDeg.map(p => (fin ? p.fall % C : p.rise)).sort((a, b) => a - b);
    const iv = rises.map((r, i) => (i + 1 < rises.length ? rises[i + 1] : rises[0] + C) - r);
    let gi = 0; iv.forEach((v, i) => { if (v > iv[gi]) gi = i; });
    for (let j = 0; j < iv.length && iv[(gi + 1) % iv.length] > 1.5 * pitch; j++) gi = (gi + 1) % iv.length;   // después de todo el hueco
    const ref = rises[(gi + 1) % rises.length];
    const present = new Set(rises.map(r => ((Math.round((r - ref) / pitch) % wheel.positions) + wheel.positions) % wheel.positions));
    const duties = pulsesDeg.map(p => (p.fall - p.rise) / pitch).sort((a, b) => a - b);
    const duty = duties[Math.floor(duties.length / 2)];
    // señal cuadrada: un diente claramente más ancho o más angosto que los demás es parte del patrón (Honda lo pone dentro del hueco)
    const esp = {};
    if (anchos) pulsesDeg.forEach(p => {
      if (Math.abs((p.fall - p.rise) / pitch - duty) < 0.35) return;
      const x = (p.rise - ref) / pitch, q = Math.round(x), i = ((q % wheel.positions) + wheel.positions) % wheel.positions; esp[i] = [x - q, x - q + (p.fall - p.rise) / pitch];
    });
    // un cigüeñal repite lo mismo en cada vuelta: un diente raro que sale en una sola de las dos es un error de lectura
    const M = wheel.positions / 2; if (C === 720 && Number.isInteger(M) && [...present].every(i => present.has((i + M) % wheel.positions))) for (const i in esp) { const o = esp[(+i + M) % wheel.positions]; if (!o || Math.abs(o[0] - esp[i][0]) > 0.2 || Math.abs(o[1] - esp[i][1]) > 0.2) delete esp[i]; }
    // los añadidos, en pasos de la rueda; en 720° las dos vueltas llevan el mismo, con el promedio de lo medido
    let mas = todos.filter(suelto).map(p => { const x = (((marca(p) - ref) / pitch) % wheel.positions + wheel.positions) % wheel.positions, w = (p.fall - p.rise) / pitch; return fin ? [x - w, x] : [x, x + w]; });
    if (mas.length && C === 720 && Number.isInteger(M)) {
      const par = o => mas.find(q => q !== o && Math.abs(Math.abs(q[0] - o[0]) - M) < 0.2); if (!mas.every(par)) mas = []; else mas = mas.map(o => { const q = par(o), s = q[0] > o[0] ? M : -M; return [(o[0] + q[0] - s) / 2, (o[1] + q[1] - s) / 2]; });
      for (const i in esp) { const o = esp[+i + M]; if (o) { const v = [(esp[i][0] + o[0]) / 2, (esp[i][1] + o[1]) / 2]; esp[i] = v; esp[+i + M] = [...v]; } }
    }
    return { ref, pitch, present: [...present].sort((a, b) => a - b), duty, esp, fin, mas };
  }

  function wheelFromIdeal(ideal, positions, N, C) {
    const k = N / positions;
    const step = C / N;
    const phase = Math.round(ideal.ref / step) * step;
    const dutySteps = Math.min(k - 1, Math.max(1, Math.round(ideal.duty * k)));
    const base = ideal.present.map((i, j, all) => {
      const e = ideal.esp && ideal.esp[i];
      if (e) {
        const lib = ((all[(j + 1) % all.length] - i + positions) % positions || positions) * k - 1;   // deja al menos un paso bajo
        const r0 = Math.round(e[0] * k), f0 = Math.min(lib, Math.max(r0 + 1, Math.round(e[1] * k))), r = (phase + (i * k + r0) * step + C) % C;
        return { rise: r, fall: r + (f0 - r0) * step };
      }
      const rise = (phase + (i * k - (ideal.fin ? dutySteps : 0)) * step + C) % C;
      return { rise, fall: rise + dutySteps * step };
    });
    if (!ideal.mas || !ideal.mas.length) return base;
    // con dientes añadidos: todo en pasos enteros, y al menos un paso bajo antes del siguiente
    const l = base.map(p => [Math.round(p.rise / step), Math.round((p.fall - p.rise) / step)]);
    for (const [a, b] of ideal.mas) { const r = Math.round(a * k); l.push([(Math.round(phase / step) + r + N) % N, Math.max(1, Math.round(b * k) - r)]); }
    l.sort((a, b) => a[0] - b[0]);
    return l.map(([r, w], j) => ({ rise: r * step, fall: (r + Math.max(1, Math.min(w, (j + 1 < l.length ? l[j + 1][0] : l[0][0] + N) - r - 1))) * step }));
  }


  // Descripción de la rueda calculada de la señal. Es la MISMA lógica que el firmware Trigger Lab
  // (wheel_detect en firmware/yc600-open/trigger-lab/main.c), para que Studio y pantalla digan lo mismo.
  // Ciclo deducido como en el firmware (guess_cycle): 720° si el canal con más cambios repite igual en ambas mitades.
  function guessCycle(p) {
    const n = p.n, d = p.d;
    if (n % 2) return 360;
    let best = 0, bc = -1;
    for (let ch = 1; ch <= 6; ch++) { let c = 0; for (let i = 0; i < n; i++) if (bit(d[i], ch) !== bit(d[(i + 1) % n], ch)) c++; if (c > bc) { bc = c; best = ch; } }
    if (bc < 4) return 360;
    const h = n / 2;
    for (let i = 0; i < h; i++) if (bit(d[i], best) !== bit(d[i + h], best)) return 360;
    return 720;
  }
  function wheelLabel(p) {
    const n = p.n, d = p.d, b1 = (i, ch) => (bit(d[i], ch + 1) ? 1 : 0);
    const edges = ch => { let c = 0; for (let i = 0; i < n; i++) if (b1(i, ch) !== b1((i + 1) % n, ch)) c++; return c; };
    const same = (a, b) => { for (let i = 0; i < n; i++) if (b1(i, a) !== b1(i, b)) return false; return true; };
    const rises = (ch, len) => {
      let r = 0, last = -1, f = -1, mi = 0xFFFF;
      for (let k = 0; k < len; k++) {
        const pv = (k + len - 1) % len;
        if (b1(k, ch) && !b1(pv, ch)) { if (last >= 0 && k - last < mi) mi = k - last; if (f < 0) f = k; last = k; r++; }
      }
      if (r > 1 && f + len - last < mi) mi = f + len - last;
      if (r === 1) mi = len;
      return { r, mi };
    };
    // dientes añadidos entre los de una rueda pareja: "12+1"
    const sumados = (ch, len) => {
      const r = []; for (let k = 0; k < len; k++) if (b1(k, ch) && !b1((k + len - 1) % len, ch)) r.push(k);
      const R = r.length, iv = r.map((x, i) => (i + 1 < R ? r[i + 1] : r[0] + len) - x), mx = Math.max(0, ...iv), t = mx > 5 ? 1 : 0; if (R < 5 || mx < 3) return 0;
      const s = iv.findIndex(v => v >= mx - t); let e = 0;
      for (let q = 0; q < R; q++) { const a = iv[(s + q) % R], b = iv[(s + q + 1) % R]; if (a >= mx - t) continue; if (q + 1 < R && b < mx - t && Math.abs(a + b - mx) <= t) { e++; q++; } else return 0; }
      return e * 4 <= R - e ? e : 0;
    };
    let best = -1, be = 0;
    for (let ch = 0; ch < 6; ch++) { const e = edges(ch); if (e > be) { be = e; best = ch; } }
    if (best < 0 || be < 2) return { label: '--', crank: -1, cam: -1 };
    let seg = n;
    if (p.cycle === 720 && n % 2 === 0) { const h = n / 2; let ok = true; for (let i = 0; i < h; i++) if (b1(i, best) !== b1(i + h, best)) { ok = false; break; } if (ok) seg = h; }
    const { r: R, mi } = rises(best, seg);
    const P = mi ? Math.floor((seg + Math.floor(mi / 2)) / mi) : R;
    const mas = sumados(best, seg);
    let label;
    if (mas) label = `${R - mas}+${mas}` + (p.cycle === 720 && seg === n ? '/720' : '');
    else if (P > R && R > 1) label = `${P}-${P - R}`;
    else if (p.cycle === 720 && seg === n) label = `${R}/720`;
    else if (p.cycle === 720) label = `${R * 2}/720`;
    else label = `${R}`;
    let cam = -1, cam2 = -1;                                      // levas distintas, por canal: "leva 4+1"
    for (let ch = 0; ch < 6 && cam2 < 0; ch++) {
      if (ch === best || same(ch, best) || (cam >= 0 && same(ch, cam))) continue;
      const { r } = rises(ch, n); if (!r) continue;
      if (cam < 0) { cam = ch; label += ` + leva ${r}`; } else { cam2 = ch; label += `+${r}`; }
    }
    return { label, crank: best + 1, cam: cam >= 0 ? cam + 1 : -1, cam2: cam2 >= 0 ? cam2 + 1 : -1 };
  }
  // Grupos de leva, igual que el firmware (gm): leva 2 = CH3/CH6, leva 1 = los demás que no copian al cigüeñal.
  function camGroups(p) {
    const w = wheelLabel(p), g = [[], []];
    for (let ch = 1; ch <= 6; ch++) {
      if (!p.d.some(v => bit(v, ch))) continue;
      if (w.crank > 0 && p.d.every(v => bit(v, ch) === bit(v, w.crank))) continue;
      g[ch === 3 || ch === 6 ? 1 : 0].push(ch);
    }
    return g;
  }
  // Pasa un desfase (décimas de grado, + = adelantada, [leva 1, leva 2]) al dibujo del patrón. El .yc no guarda
  // ángulos sino pasos (240 como máximo): se subdivide lo necesario y se informa el error que queda, en grados.
  function bakePhase(p, ph) {
    const g = camGroups(p), sh = ph.map(v => v / 10 * p.n / p.cycle);
    let best = null;
    for (let k = 1; p.n * k <= MAX_STEPS; k++) {
      const err = Math.max(0, ...[0, 1].filter(i => g[i].length).map(i => Math.abs(sh[i] * k - Math.round(sh[i] * k)) * p.cycle / (p.n * k)));
      if (!best || err < best.err - 1e-9) best = { k, err };
    }
    if (!best) best = { k: 1, err: Math.max(...sh.map(x => Math.abs(x - Math.round(x)))) * p.cycle / p.n };
    const N = p.n * best.k, d = new Array(N);
    for (let i = 0; i < N; i++) {
      let v = p.d[Math.floor(i / best.k)];
      g.forEach((chs, q) => { const s = p.d[Math.floor((((i + Math.round(sh[q] * best.k)) % N) + N) % N / best.k)]; for (const ch of chs) v = (v & ~mask(ch)) | (s & mask(ch)); });
      d[i] = v;
    }
    return { n: N, d, err: best.err };
  }
  return {
    camGroups, bakePhase,
    MAX_STEPS, MIN_STEPS, MAX_EN, MAX_ZH, MAX_SLOT, CHANNELS, CH_BIT, PROBE, bit, mask, toAscii,
    parseYC, serializeYC, fileNameYC, buildDownloadFrame, buildFrame, parseReply, glyphBytes,
    parseRueda, levaAltos, edgeError, quantOK, candidates, chooseN, rasterize, wheelPulses, generate, anadidos, detectWheel, idealWheel, wheelFromIdeal, wheelLabel, guessCycle,
  };
})();

/* Señales distintas de un patrón (cigüeñal primero), sin las copias Hall/magnética, y si dos patrones son el mismo trigger
 * aunque vengan girados, con otra resolución o en otros canales. Tolera los bordes de una medición. */
Core.senales = p => {
  const used = [1, 2, 3, 4, 5, 6].filter(c => p.d.some(v => Core.bit(v, c))), out = [];
  for (const c of used) if (!out.some(o => p.d.every(v => Core.bit(v, o) === Core.bit(v, c)))) out.push(c);
  const k = Core.wheelLabel(p).crank; return out.sort((a, b) => (b === k) - (a === k)).slice(0, 3);
};
Core.parecido = (a, b) => {
  const sa = Core.senales(a), sb = Core.senales(b); if (!sa.length || sa.length !== sb.length) return false;
  const T = 720, m = (p, c) => Uint8Array.from({ length: T }, (_, i) => Core.bit(p.d[Math.floor((i % p.cycle) / p.cycle * p.n)], c) ? 1 : 0), A = sa.map(c => m(a, c)), B = sb.map(c => m(b, c)), lim = T * sa.length * 0.03;
  for (let s = 0; s < T; s++) { let e = 0; for (let k = 0; k < A.length && e <= lim; k++) for (let i = 0; i < T; i++) e += A[k][i] ^ B[k][(i + s) % T]; if (e <= lim) return true; }
  return false;
};

/* ===== Biblioteca estándar (generada por código, nombres de uso común) =====
 * Convención "N-M": N posiciones en la rueda, M dientes faltantes (60-2 = 58 dientes reales).
 * El software original del YC600 usa la notación inversa "58+2" para la misma rueda.
 */
const W = (teeth, missing, rot = 360, extra = {}) => ({ on: true, teeth, missing, rot, duty: 50, phase: 0, channels: [1, 4], ...extra });
const CAM = (pulses, channels = [2, 5]) => ({ on: true, pulses, channels });
const OFF = { on: false, pulses: [], channels: [] };
const LIBRARY = [
  // --- solo cigüeñal (360°) ---
  { id: '60-2', cat: 'Cigüeñal', name: '60-2', title: 'Rueda 60-2 (Bosch y muchos europeos/asiáticos)', note: '58 dientes reales y hueco de 2. En el YC600 original aparece como "58+2".', cfg: { cycle: 360, crank: W(60, 2), cam: OFF } },
  { id: '60-1', cat: 'Cigüeñal', name: '60-1', title: 'Rueda 60-1', note: '59 dientes y hueco de 1.', cfg: { cycle: 360, crank: W(60, 1), cam: OFF } },
  { id: '36-2', cat: 'Cigüeñal', name: '36-2', title: 'Rueda 36-2 (Toyota, Mitsubishi y otros)', note: '34 dientes reales y hueco de 2. En el YC600 original aparece como "34+2".', cfg: { cycle: 360, crank: W(36, 2), cam: OFF } },
  { id: '36-1', cat: 'Cigüeñal', name: '36-1', title: 'Rueda 36-1 (Ford, Mazda y otros)', note: '35 dientes y hueco de 1.', cfg: { cycle: 360, crank: W(36, 1), cam: OFF } },
  { id: '24-1', cat: 'Cigüeñal', name: '24-1', title: 'Rueda 24-1', note: '23 dientes y hueco de 1.', cfg: { cycle: 360, crank: W(24, 1), cam: OFF } },
  { id: '24-2', cat: 'Cigüeñal', name: '24-2', title: 'Rueda 24-2', note: '22 dientes y hueco de 2.', cfg: { cycle: 360, crank: W(24, 2), cam: OFF } },
  { id: '12-1', cat: 'Cigüeñal', name: '12-1', title: 'Rueda 12-1', note: '11 dientes y hueco de 1.', cfg: { cycle: 360, crank: W(12, 1), cam: OFF } },
  { id: '4-1', cat: 'Cigüeñal', name: '4-1', title: 'Rueda 4-1', note: '3 dientes y hueco de 1.', cfg: { cycle: 360, crank: W(4, 1), cam: OFF } },
  // --- cigüeñal + leva (720°) ---
  { id: '60-2c', cat: 'Cigüeñal + leva', name: '60-2 + LEVA 1', title: '60-2 + leva de 1 pulso', note: 'Leva genérica de 180° cada 720°. Si la ECU no sincroniza, mueva la leva con "Simular falla → desfasar leva".', cfg: { cycle: 720, crank: W(60, 2), cam: CAM([{ start: 60, width: 180 }]) } },
  { id: '36-2c', cat: 'Cigüeñal + leva', name: '36-2 + LEVA 1', title: '36-2 + leva de 1 pulso', note: 'Leva genérica de 180° cada 720°.', cfg: { cycle: 720, crank: W(36, 2), cam: CAM([{ start: 60, width: 180 }]) } },
  { id: '36-1c', cat: 'Cigüeñal + leva', name: '36-1 + LEVA 1', title: '36-1 + leva de 1 pulso', note: 'Leva genérica de 180° cada 720°.', cfg: { cycle: 720, crank: W(36, 1), cam: CAM([{ start: 60, width: 180 }]) } },
  { id: '24-1c', cat: 'Cigüeñal + leva', name: '24-1 + LEVA 1', title: '24-1 + leva de 1 pulso', note: 'Leva genérica de 180° cada 720°.', cfg: { cycle: 720, crank: W(24, 1), cam: CAM([{ start: 60, width: 180 }]) } },
  { id: '12-1c', cat: 'Cigüeñal + leva', name: '12-1 + LEVA 1', title: '12-1 + leva de 1 pulso', note: 'Leva genérica de 180° cada 720°.', cfg: { cycle: 720, crank: W(12, 1), cam: CAM([{ start: 60, width: 180 }]) } },
  { id: '36-2c3', cat: 'Cigüeñal + leva', name: '36-2 + LEVA 3', title: '36-2 + leva de 3 dientes', note: 'Tres dientes de leva genéricos (estilo VVT). Ángulos aproximados: verifique con una captura del vehículo.', cfg: { cycle: 720, crank: W(36, 2), cam: CAM([{ start: 40, width: 20 }, { start: 280, width: 20 }, { start: 400, width: 20 }]) } },
  // medido sobre un registro real
  // Ángulos desde el centro del primer diente después del hueco, promedio de 70 ciclos de un Veloster 2013 con el VVT en reposo:
  // admisión alta de 678,25° a 321,0°; escape alta de 450,8° a 94,25°. Una captura de un Soul da lo mismo, a menos de 2°.
  // PMS de compresión del cilindro 1: ~477° (por presión en cilindro). En las salidas Hall un 1 es 0 V: los pulsos marcan el tramo BAJO.
  { id: 'gdi16', cat: 'Cigüeñal + leva', name: 'HYUNDAI 1.6 GDI', title: 'Hyundai / Kia 1.6 GDI G4FD (Veloster, Soul, Accent): 60-2 + 2 levas', note: 'Medido sobre un registro real de un Veloster 2013 (70 ciclos, VVT en reposo) y comparado con uno de un Soul. Cigüeñal 60-2 inductivo: CH4. Levas Hall de media luna: admisión en CH2 y escape en CH3. La admisión queda a 0,3° de lo medido y el escape a 1°: para afinarlo, Desfase → Leva 2 = −1,0°. Probado en una ECU real: da RPM y no marca códigos de leva, con la polaridad predeterminada.', cfg: { cycle: 720, crank: W(60, 2), cam: CAM([{ start: 324, width: 357 }], [2]), cam2: CAM([{ start: 96, width: 357 }], [3]) } },
  { id: 'r20a3', cat: 'Cigüeñal + leva', name: 'HONDA R20A3', title: 'Honda Accord 8, motor R20A3: 60-2 con diente ancho + leva de 3 pulsos', note: 'Medido de una grabación de MT Pro (177 ciclos, de 684 a 1466 rpm, con menos de medio grado de diferencia). El hueco del cigüeñal tiene un diente más ancho adentro. Cigüeñal en CH1 y leva en CH2, Hall. Sin probar en una ECU: si no sincroniza, pruebe Ajustes → Invertir Hall.', cfg: { cycle: 720, crank: W(60, 3, 360, { gaps: [57, 58, 59], extra: [{ start: 348, width: 9 }] }), cam: CAM([{ start: 180, width: 21 }, { start: 360, width: 177 }, { start: 564, width: 153 }]) } },
  { id: 'jl486', cat: 'Cigüeñal + leva', name: 'CHANGAN JL486ZQ2', title: 'Changan CS75 1.8, motor JL486ZQ2: 60-2 + leva de 4 ventanas', note: 'Medido de una grabación de USB Autoscope de un motor bien sincronizado, en ralentí (38 ciclos, menos de 1° de diferencia). Cigüeñal inductivo en CH4 y leva Hall en CH2, con dos ventanas anchas y dos angostas. Sin probar en una ECU: si no sincroniza, pruebe Ajustes → Invertir Hall.', cfg: { cycle: 720, crank: W(60, 2), cam: CAM([{ start: 81, width: 33 }, { start: 162, width: 135 }, { start: 342, width: 132 }, { start: 621, width: 33 }]) } },
  // --- distribuidor (720°) ---
  { id: '4afe', cat: 'Distribuidor', name: 'TOYOTA 4A 4+1', title: 'Toyota 4A-FE / 4A-GE viejo / Tercel: distribuidor NE 4 + G 1', note: 'Distribuidor con dos captadores inductivos: NE de 4 lóbulos (uno por cilindro) y G de 1 lóbulo por vuelta del distribuidor (720°). Confirmado en un 4A-FE de banco. Según Toyota, este NE da un pulso cada 180° de cigüeñal y la ECU toma ese pulso como 10° APMS (avance inicial); en motores con inyección simultánea la ECU casi no usa G. G va en el medio entre dos NE (máximo margen); si la ECU no sincroniza, muévala con Desfase → Leva 1. NE en CH4 (magnético) y CH1 (Hall); G en CH5 y CH2.', cfg: { cycle: 720, crank: W(4, 0, 720), cam: CAM([{ start: 127.5, width: 15 }]) } },
  { id: 'ne24g1', cat: 'Distribuidor', name: 'TOYOTA NE24 G1', title: 'Toyota distribuidor NE 24 + G 1 (4A-GE AE92 en adelante, 2JZ-GE, 4E-FTE…)', note: 'Rueda NE de 24 dientes (a menudo chiquita, abajo) y G de 1 diente por 720°. Cuente los pulsos girando el distribuidor a mano para saber cuál tiene el suyo.', cfg: { cycle: 720, crank: W(24, 0, 720), cam: CAM([{ start: 7.5, width: 15 }]) } },
  { id: 'ne24g4', cat: 'Distribuidor', name: 'TOYOTA NE24 G4', title: 'Toyota NE 24 + G de 4 dientes (algunos 4A-GE y 5A-FE)', note: 'Variante con rueda G de 4 dientes iguales por vuelta del distribuidor. Ángulos de G aproximados: verifique con una captura del vehículo.', cfg: { cycle: 720, crank: W(24, 0, 720), cam: CAM([{ start: 7.5, width: 15 }, { start: 187.5, width: 15 }, { start: 367.5, width: 15 }, { start: 547.5, width: 15 }]) } },
  { id: 'ne24g2', cat: 'Distribuidor', name: 'TOYOTA NE24 G1 G2', title: 'Toyota NE 24 + G1 + G2 (G2 a 360° de G1)', note: 'Distribuidores con dos captadores G (por ejemplo 4A-GE 20V, 3S-GE). G1 en CH2/CH5 y G2 en CH3/CH6, separados 360°.', cfg: { cycle: 720, crank: W(24, 0, 720), cam: CAM([{ start: 7.5, width: 15 }]), cam2: CAM([{ start: 367.5, width: 15 }], [3, 6]) } },
  { id: 'honda24', cat: 'Distribuidor', name: 'HONDA 24+4+1', title: 'Honda distribuidor OBD1/OBD2 (D, B, F, H): CKP 24 + TDC 4 + CYP 1', note: 'Tres captadores magnéticos en el distribuidor: CKP 24, TDC 4 (uno por cilindro) y CYP 1 por cada 720°. CKP en CH1/CH4, TDC en CH2/CH5, CYP en CH3/CH6. Cantidades confirmadas. Ángulos según foros técnicos: TDC sobre un diente de CKP cada 180°, y CYP llega 4 dientes de CKP (120°) antes del TDC del cilindro 1. Si la ECU marca código 4, 8 o 9, ajústelos con una captura del vehículo.', cfg: { cycle: 720, crank: W(24, 0, 720), cam: CAM([{ start: 0, width: 15 }, { start: 180, width: 15 }, { start: 360, width: 15 }, { start: 540, width: 15 }]), cam2: CAM([{ start: 600, width: 15 }], [3, 6]) } },
  { id: 'honda16', cat: 'Distribuidor', name: 'HONDA 16+4+1', title: 'Honda distribuidor OBD0 (1988–1991): CKP 16 + TDC 4 + CYP 1', note: 'Igual que el OBD1 pero con CKP de 16 dientes. Ángulos entre señales aproximados: verifique con una captura.', cfg: { cycle: 720, crank: W(16, 0, 720), cam: CAM([{ start: 0, width: 15 }, { start: 180, width: 15 }, { start: 360, width: 15 }, { start: 540, width: 15 }]), cam2: CAM([{ start: 600, width: 15 }], [3, 6]) } },
  { id: 'hall4', cat: 'Distribuidor', name: 'DIST HALL 4', title: 'Distribuidor Hall de 4 ventanas (4 cil.)', note: 'Cuatro ventanas iguales por vuelta del distribuidor (720°).', cfg: { cycle: 720, crank: W(4, 0, 720), cam: OFF } },
  { id: 'hall4+1', cat: 'Distribuidor', name: 'DIST HALL 4+1', title: 'Distribuidor Hall 4 ventanas + 1 de referencia', note: 'Cuatro ventanas en CH1/CH4 y una referencia de cilindro 1 en CH2/CH5.', cfg: { cycle: 720, crank: W(4, 0, 720), cam: CAM([{ start: 30, width: 30 }]) } },
];
const PRESETS = LIBRARY; // compatibilidad

if (typeof module !== 'undefined') module.exports = { Core, LIBRARY, PRESETS };
