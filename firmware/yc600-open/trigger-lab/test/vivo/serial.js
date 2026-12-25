// Reemplaza navigator.serial por el puente al firmware simulado
(() => {
  const PORT = window.__PUENTE || 8970;
  class P {
    getInfo() { return { usbVendorId: 0x1a86, usbProductId: 0x7523 }; }
    async setSignals() {}
    async open() {
      if (this.readable) throw new DOMException('abierto', 'InvalidStateError');
      const w = (this.w = new WebSocket('ws://127.0.0.1:' + PORT)); w.binaryType = 'arraybuffer';
      await new Promise((ok, no) => { w.onopen = ok; w.onerror = () => no(new DOMException('no abre', 'NetworkError')); });
      let C; const q = []; w.onmessage = e => { const u = new Uint8Array(e.data); C ? C.enqueue(u) : q.push(u); };
      this._mk = () => (this.readable = new ReadableStream({ start: c => { C = c; q.splice(0).forEach(u => c.enqueue(u)); }, cancel: () => { C = null; } }));
      this._mk(); this.writable = new WritableStream({ write: b => w.send(b) });
    }
    async close() { this.w?.close(); this.readable = this.writable = null; }
  }
  const p = new P(), L = {};
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => p, getPorts: async () => [p], addEventListener(t, f) { (L[t] = L[t] || []).push(f); } } });
})();
