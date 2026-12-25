// SPDX-License-Identifier: GPL-3.0-or-later
// Une el Studio (WebSocket) con el firmware simulado (stdin/stdout). GET /tel: lo medido en el equipo; POST /c: órdenes de prueba.
import { spawn } from 'node:child_process'; import http from 'node:http'; import { createRequire } from 'node:module';
const { WebSocketServer } = createRequire(new URL('../../../../../web/package.json', import.meta.url))('ws');
const dir = new URL('..', import.meta.url).pathname, port = +process.argv[2] || 8970; let sim, tel = [], ws = null, sal = [];
function arrancar() {
  const s = (sim = spawn(dir + 'sim', ['--vivo', dir + '../../../../patrones/'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit', 'pipe', 'pipe'] }));
  s.stdout.on('data', d => { sal.push(d); if (sal.length > 5000) sal.shift(); ws?.send(d); }); s.on('exit', () => {}); s.stdin.on('error', () => {});
  let r = ''; s.stdio[4].on('data', d => { r += d; const l = r.split('\n'); r = l.pop(); tel.push(...l); if (tel.length > 40000) tel.splice(0, tel.length - 40000); });
}
arrancar();
http.createServer((q, a) => {
  if (q.url === '/tel') { a.end(tel.join('\n')); tel = []; return; }
  if (q.url === '/tx') { a.end(Buffer.concat(sal)); sal = []; return; }
  let b = ''; q.on('data', d => (b += d)).on('end', async () => {
    if (b === 'REINICIAR') { sim.stdio[3].write('EEP /tmp/vivo.eep\n'); await new Promise(r => setTimeout(r, 150)); sim.kill(); process.env.SIM_EEP = '/tmp/vivo.eep'; arrancar(); }
    else if (b.startsWith('TX ')) sim.stdin.write(b.slice(3) + '\n'); else sim.stdio[3].write(b + '\n');
    a.end('ok');
  });
}).listen(port, '127.0.0.1').on('upgrade', (q, s, h) => W.handleUpgrade(q, s, h, w => { ws = w; w.on('message', d => sim.stdin.write(d)); w.on('close', () => { if (ws === w) ws = null; }); }));
const W = new WebSocketServer({ noServer: true }); process.on('exit', () => sim.kill()); for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit());
