#!/usr/bin/env python3
"""Afiche para compartir (WhatsApp, Facebook): usa la portada de la web tal cual (rueda, dibujo del YC600 y su pantalla).
Uso: cd web && npm run build; python3 tools/afiche/afiche.py   → docs/img/afiche.jpg"""
import functools, http.server, io, pathlib, threading
from PIL import Image
from playwright.sync_api import sync_playwright
raiz = pathlib.Path(__file__).resolve().parents[2]
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(raiz / 'web/dist'))); threading.Thread(target=srv.serve_forever, daemon=True).start()
CSS = '''
html,body{margin:0;overflow:hidden;background:#1b1d20}
#af{position:fixed;inset:0;width:1080px;height:1350px;color:#fff;z-index:99;overflow:hidden;background:radial-gradient(900px 760px at 66% 47%,#50555b 0,#2f3236 46%,#1b1d20 82%);font-family:Archivo}
#af .stage{position:absolute;left:0;top:326px;width:1080px;height:724px;-webkit-mask-image:linear-gradient(#0000 8px,#000 150px)}
#af .eq{position:absolute;left:400px;top:556px;width:636px;margin:0;height:auto}
#af .logo{position:absolute;left:60px;top:54px;padding:0;margin:0}#af .logo svg{height:40px}#af .lt{fill:#e81a13}#af .ll,#af .lw{fill:#fff}
#af .t{position:absolute;left:56px;top:130px;margin:0;font:italic 850 104px/.9 Archivo;font-stretch:118%;letter-spacing:-.022em;max-width:none}
#af .gr{position:absolute;left:52px;top:438px;background:#d9140f;clip-path:polygon(9% 0,100% 0,91% 100%,0 100%);padding:16px 50px 20px 46px;font:italic 850 84px/1 Archivo;font-stretch:112%}
#af .scope{position:absolute;left:0;top:1030px;width:1080px;height:0}
#af .b{position:absolute;left:0;top:1046px;width:1080px;height:166px;background:#121315;display:grid;grid-template-columns:repeat(3,1fr);gap:34px;padding:26px 60px 0;box-sizing:border-box}
#af .b b{display:block;font:italic 800 29px/1.05 Archivo;font-stretch:108%;margin-bottom:9px}#af .b span{font-size:22px;line-height:1.26;display:block;color:#e3e5e7}
#af .u{position:absolute;left:0;top:1212px;width:1080px;height:138px;background:#d9140f;box-sizing:border-box;padding:18px 60px 0}
#af .u b{display:block;font:italic 850 70px/1 Archivo;font-stretch:114%;letter-spacing:-.015em}#af .u span{display:block;font-size:19.5px;margin-top:9px}
'''
JS = '''() => { const a = document.createElement('div'); a.id = 'af'; const q = s => document.querySelector(s);
  a.append(q('#hStage'), q('#hEq')); const l = document.createElement('div'); l.className = 'logo'; l.append(q('.nav .logo svg').cloneNode(true)); a.append(l);
  a.insertAdjacentHTML('beforeend', `<h1 class="t">Saque todo<br>el potencial<br>de su YC600.</h1><div class="gr">¡Gratis!</div>
  <div class="b"><div><b>Firmware nuevo</b><span>RPM en vivo, fallas simuladas, IGF y VSS</span></div><div><b>Cree su rueda</b><span>Desde una foto o un archivo de osciloscopio</span></div><div><b>Triggers de todos</b><span>Biblioteca por marca y motor, hecha entre todos</span></div></div>
  <div class="u"><b>triggerlab.studio</b><span>Hecho por Steven Godoy. Software libre e independiente, sin relación con el fabricante del YC600.</span></div>`);
  document.body.append(a); dispatchEvent(new Event('resize')); }'''
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 1080, 'height': 1350}, device_scale_factor=2)
    pg.goto(f'http://127.0.0.1:{srv.server_port}/index.html'); pg.wait_for_timeout(2500); pg.add_style_tag(content=CSS); pg.evaluate(JS)
    pg.evaluate("() => { const e = document.querySelector('#hEq'); e.querySelector('.eqi').style.transform = `scale(${e.clientWidth / 1252})`; }"); pg.wait_for_timeout(5000)
    Image.open(io.BytesIO(pg.screenshot(timeout=120000))).convert('RGB').save(raiz / 'docs/img/afiche.jpg', quality=92, subsampling=0); b.close()
print('docs/img/afiche.jpg', (raiz / 'docs/img/afiche.jpg').stat().st_size // 1024, 'KB')
