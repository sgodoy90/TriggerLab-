// Puerto serie simulado para las pruebas: responde como YC600 (tramas 0x68) o como Arduino Studio Live (texto)
(() => {
  const sent = []; window.__sent = sent; window.__lines = [];
  // firmware abierto F0 "Explorador" simulado (mismo formato de texto que firmware/yc600-open/f0-explorador/main.c)
  const EE = Uint8Array.from({ length: 65536 }, (_, i) => (i * 7 + (i >> 8)) & 255); window.__ee = EE;
  const crc32 = d => { let c = 0xffffffff; for (const b of d) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (c ^ 0xffffffff) >>> 0; };
  const hx = (v, n) => v.toString(16).toUpperCase().padStart(n, '0');
  const PINS = [['PA0', 10, 'bajo'], ['PA1', 11, 'libre'], ['PA2', 12, 'libre'], ['PB10', 21, 'alto'], ['PB11', 22, 'alto'], ['PB12', 25, 'raro']];
  function f0(l) {
    if (l === '?') return ['YC600-OPEN F0 EXPLORADOR 0.3 STM32F030C8'];
    if (l === 'SCAN') return ['SCAN', ...PINS.map(p => p.join(' ')), 'OK SCAN'];
    if (l === 'I2C') return ['OK I2C SDA=PB11 SCL=PB10 ADDR=50'];
    if (l === 'DUMP') { const o = []; for (let a = 0; a < 65536; a += 32) o.push(hx(a, 4) + ':' + [...EE.slice(a, a + 32)].map(b => hx(b, 2)).join('')); o.push('END ' + hx(crc32(EE), 8)); return o; }
    if (l.startsWith('WALK')) return ['WALK PA1 11 libre', 'SALTA PB12 25 fuerte', 'WALK PA2 12 libre', 'WALK FIN'];
    if (l === 'MON') return ['OK MON (envíe cualquier tecla para salir)', 'MON PA2 12 0'];
    if (l === 'x') return ['OK MON FIN'];
    if (l.startsWith('P ')) return ['OK P ' + l.slice(2) + ' lee=1'];
    if (l.startsWith('T ')) return ['OK T ' + l.slice(2)];
    if (l === 'STOP') return ['OK STOP'];
    return ['ERR orden'];
  }
  class FakePort {
    constructor() { this._mk(); }
    _mk() {
      this._q = []; this._wake = null; const self = this; let txt = '';
      this.readable = new ReadableStream({ pull(ctrl) { return new Promise(res => { const go = () => { if (self._q.length) { try { ctrl.enqueue(Uint8Array.from(self._q.splice(0))); } catch (e) {} res(); } else self._wake = go; }; go(); }); } });
      const reply = r => setTimeout(() => { for (const x of r) self._q.push(x); self._wake && (self._wake(), self._wake = null); }, 20);
      this.writable = new WritableStream({ write(chunk) {
        const b = [...chunk]; sent.push(b);
        if (self._parity === 'even') { // bootloader STM32 simulado (solo si RTS activó BOOT0)
          if (!self._boot) return;
          const bl = self._bl;
          if (bl.stage === 'addr') { bl.addr = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0; bl.stage = 'len'; return reply([0x79]); }
          if (bl.stage === 'len') { const n = b[0] + 1; bl.stage = null; const data = bl.addr === 0x1FFFF7E0 ? [16, 0] : Array.from({ length: n }, (_, i) => (bl.addr + i) & 255); window.__blReads = (window.__blReads || 0) + 1; return reply([0x79, ...data.slice(0, n)]); }
          if (b[0] === 0x7f) return reply([0x79]);
          if (b[0] === 0x02) return reply([0x79, 0x01, 0x04, 0x10, 0x79]);
          if (b[0] === 0x01) return reply([0x79, 0x22, 0x00, 0x00, 0x79]);
          if (b[0] === 0x00) return reply([0x79, 0x0b, 0x22, 0x00, 0x01, 0x02, 0x11, 0x21, 0x31, 0x43, 0x63, 0x73, 0x82, 0x92, 0x79]);
          if (b[0] === 0x11) { bl.stage = 'addr'; return reply([0x79]); }
          if (b[0] === 0x43 || b[0] === 0x31 || b[0] === 0x44) { window.__dangerous = true; return reply([0x1f]); }
          return;
        }
        if (b[0] === 0x68) {
          if (b[7] === 0x02) return reply([0x68, 0, 6, 0x68, 0, 0, 0, 0x82, 0x01, 0x83, 0x16]);
          if (b[7] === 1) reply([0x68, 0, 5, 0x68, 0, 0, 0, 1, 1, 2, 0x16]);
          else if (b[7] === 6) reply([0x68, 0, 6, 0x68, 0, 0, 0, 6, 1, 0, 7, 0x16]);
          return;
        }
        txt += new TextDecoder().decode(chunk);
        let i; while ((i = txt.indexOf('\n')) >= 0) {
          const l = txt.slice(0, i); txt = txt.slice(i + 1); window.__lines.push(l);
          if (window.__fab) continue;   // firmware de fábrica: solo entiende tramas 0x68
          if (window.__mcuOff) continue;  // micro apagado con el USB alimentado por el cable: no responde nada
          if (window.__f0) { reply([...new TextEncoder().encode(f0(l).map(x => x + '\r\n').join(''))]); continue; }
          if (window.__boot) {   // cargador Trigger Lab simulado
            window.__bootlog = (window.__bootlog || []).concat([l.slice(0, 2)]);
            let o = 'ERR orden';
            if (l === '?') o = 'TLBOOT 1.0 app=1 base=08002000 size=56320';
            else if (l === 'E') o = 'OK E';
            else if (l.startsWith('W ')) { const [, a, hx, c] = l.split(' '); const b = Uint8Array.from(hx.match(/../g).map(x => parseInt(x, 16)));
              o = crc32(b).toString(16).toUpperCase().padStart(8, '0') === c ? 'OK W ' + a : 'ERR crc linea'; window.__bootw = (window.__bootw || 0) + b.length; }
            else if (l.startsWith('F ')) o = 'OK F';
            else if (l === 'G') { o = 'OK G\r\n\r\nYC600-OPEN TRIGGER LAB ' + (window.__fwnew || '1.1') + ' STM32F030C8'; window.__boot = false; window.__f1ver = window.__fwnew || '1.1'; }
            reply([...new TextEncoder().encode(o + '\r\n')]); continue;
          }
          if (window.__f1 && l === 'BOOT') { window.__boot = true; reply([...new TextEncoder().encode('OK BOOT\r\n\r\nTLBOOT 1.0 listo\r\n')]); continue; }
          if (window.__f1) {
            const st = 'STUDIO-LIVE 1 n=8 cycle=360 rpm=' + (window.__f1rpm ?? 800) + ' run=1 mode=' + (window.__f1mode || 'FIJO') + ' slot=35 idx=3 pid=' + (window.__f1pid || 1);
            if (l.startsWith('RAMP')) { window.__f1mode = 'RAMPA'; window.__f1rpm = 1234; }
            window.__f1cmds = (window.__f1cmds || []).concat([l.split(' ')[0]]);
            const W = window.__f1pats = window.__f1pats || { 35: 'TOYOTA 4A-FE', 301: '12-1', 302: '60-2' };
            let o;
            if (l === '?') o = 'YC600-OPEN TRIGGER LAB ' + (window.__f1ver || '1.0') + ' STM32F030C8\r\n' + st;
            else if (l === 'ST') o = st + ' flt=' + (window.__f1flt || '00') + ' cam=0 tooth=0 hv=' + (window.__f1hv || 8400) + ' tdiv=' + (window.__f1tdiv || 5) + ' view=' + (window.__f1view || 0) + (window.__f1old ? '' : ' ph=' + (window.__f1ph || [0, 0]) + ' pf=' + (window.__f1pf || [0, 0]) + ' cams=1' + (window.__f1noaux ? '' : ' igf=' + (window.__f1igf || '0').split(',')[0] + ' aux=' + (window.__f1aux = window.__f1aux || ['0,0,0,0', '0,0,0,0']).join('/')));
            else if (l === 'GET') o = 'PAT 360 8 ' + (window.__f1hex || '0909090909090000') + '\r\nNAME BOSCH ME17-9-11|1';
            else if (l === 'LIST') o = Object.keys(W).map(k => 'SLOT ' + k + ' ' + W[k]).join('\r\n') + '\r\nOK LIST';
            else if (l.startsWith('GETS ')) o = 'PAT 360 8 0300010001000100' + (window.__f1gph ? ' ph=' + window.__f1gph : '') + '\r\nNAME ' + (W[l.slice(5)] || '?') + '|4 + leva 1';
            else if (l.startsWith('PUT ')) { const a = l.split(' '); W[a[1]] = a.slice(5).join(' '); o = 'OK PUT ' + a[1]; window.__f1put = l; }
            else if (l.startsWith('DEL ')) { delete W[l.slice(4)]; o = 'OK DEL ' + l.slice(4); }
            else if (l === 'CFG') o = 'CFG lang=' + (window.__f1lang || 0) + ' auto=1 cal=0 view=0 tdiv=' + (window.__f1tdiv || 5) + ' inv=00 vrb=1 igf=' + (window.__f1igf || '0,30,30,0');
            else if (/^AUX [36] /.test(l)) { const a = l.split(' '), X = window.__f1aux = window.__f1aux || ['0,0,0,0', '0,0,0,0']; X[a[1] === '6' ? 1 : 0] = [a[2], a[3], a[4], a[2] === '0' ? 0 : (window.__f1busy ? 2 : 1)].join(','); window.__f1auxcmd = l; o = 'AUX 3,' + X[0] + ' 6,' + X[1]; }
            else if (l.startsWith('IGF ')) { if (!l.startsWith('IGF 0') && window.__f1aux) window.__f1aux[0] = '0,0,0,0'; const a = l.split(' '); window.__f1igf = a.slice(1).join(','); o = 'IGF cyl=' + a[1] + ' ph=' + a[2] + ' w=' + a[3] + ' inv=' + a[4] + ' on=1 lock=0 mv=' + (window.__f1hv || 8400); }
            else if (/^R \d+$/.test(l)) { if (window.__f1applyR !== false) window.__f1rpm = +l.slice(2); window.__f1mode = 'FIJO'; o = 'OK R ' + l.slice(2); }
            else if (l.startsWith('TDIV ')) { window.__f1tdiv = +l.slice(5); o = 'OK TDIV'; }
            else if (/^PH \d -?\d+$/.test(l)) { const a = l.split(' '), q = (window.__f1ph || [0, 0]).slice(); q[a[1] - 1] = +a[2]; window.__f1ph = q; o = 'OK PH ' + q.join(' '); }
            else if (l.startsWith('PHFIX')) { window.__f1pf = (window.__f1pf || [0, 0]).map((v, i) => v + (window.__f1ph || [0, 0])[i]); window.__f1ph = [0, 0]; W[101] = l.slice(6) || 'COPIA'; o = 'OK PHFIX 101'; }
            else if (l.startsWith('LANG ')) { window.__f1lang = +l.slice(5); o = 'OK LANG'; }
            else if (l.startsWith('P ')) { window.__f1P = l; o = 'OK P 360 pid=9'; }
            else if (l.startsWith('HALLCAL ')) { window.__f1hv = +l.split(' ')[1]; o = 'OK HALLCAL k=10000'; }
            else if (l.startsWith('IO ')) { window.__f1io = l; o = 'OK IO ' + l.split(' ')[1] + ' lee=' + (l.endsWith(' 1') ? 1 : 0); }
            else if (l.startsWith('FAULT')) { window.__f1flt = l.endsWith(' 1') ? '01' : '00'; o = 'OK FAULT ' + window.__f1flt; }
            else o = 'OK ' + l.split(' ')[0];
            reply([...new TextEncoder().encode(o + '\r\n')]); continue;
          }
          const out = l[0] === '?' ? 'STUDIO-LIVE 1 n=2 cycle=720 rpm=800 run=0' : 'OK ' + l.slice(0, 12);
          reply([...new TextEncoder().encode(out + '\n')]);
        }
      } });
    }
    async open(o) { if (window.__failOpen > 0) { window.__failOpen--; throw new DOMException('Failed to open serial port.', 'NetworkError'); }   // la página anterior aún no soltó el puerto
      if (this._used) this._mk(); this._used = true; this._parity = o && o.parity; this._bl = {}; }
    async close() {} async setSignals(o) { if (o && o.requestToSend === true) this._boot = true; if (o && o.requestToSend === false) this._boot = false; window.__sigs = (window.__sigs || []).concat([JSON.stringify(o)]); } getInfo() { return { usbVendorId: 0x1a86, usbProductId: 0x7523 }; }
  }
  const port = new FakePort();
  const L = {}; window.__serialFire = (type, gone) => { window.__portGone = !!gone; (L[type] || []).forEach(f => f({ target: port })); };
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => port, getPorts: async () => (window.__portGone ? [] : [port]), addEventListener(t, f) { (L[t] = L[t] || []).push(f); } } });
})();
