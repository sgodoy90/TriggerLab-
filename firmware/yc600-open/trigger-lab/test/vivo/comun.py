"""Arranca el puente y el Studio para las pruebas en vivo."""
import asyncio, os, pathlib, subprocess, time, urllib.request
from playwright.async_api import async_playwright
D = pathlib.Path(__file__).resolve().parent; RAIZ = D.parents[4]; B = 'http://127.0.0.1:8970'
def http(p, b=None): return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(B + p, data=b.encode() if b is not None else None), timeout=10).read().decode('latin1')
def orden(c): http('/c', c)
def tel(): return [[float(x) for x in l.split()] for l in http('/tel').split('\n') if l]
BOT = dict(der='03', izq='04', arriba='05', abajo='06', ok='07', esc='10')
def pulsar(b, t=.06, pausa=.14): orden('+' + BOT[b]); time.sleep(t); orden('-' + BOT[b]); time.sleep(pausa)
def foto(p):
    p = pathlib.Path(p); p.unlink(missing_ok=True); orden(f'SHOT {p}')
    for _ in range(60):
        if p.exists(): return p
        time.sleep(.02)
class Puente:
    def __init__(s, **env): s.env = env
    def __enter__(s):
        s.p = subprocess.Popen(['node', str(D / 'puente.mjs')], env={**os.environ, **s.env}, start_new_session=True)
        for _ in range(50):
            try: tel(); break
            except Exception: time.sleep(.1)
        time.sleep(2); return s
    def __exit__(s, *a): s.p.terminate(); s.p.wait()
async def studio(pw, w=1440, h=900):
    b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = await b.new_page(viewport=dict(width=w, height=h)); err = []
    pg.on('pageerror', lambda e: err.append(str(e))); pg.on('console', lambda m: m.type == 'error' and err.append(m.text)); pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
    await pg.add_init_script((D / 'serial.js').read_text()); await pg.goto('file://' + str(RAIZ / 'dist/trigger-lab-studio.html')); await pg.wait_for_timeout(500)
    await pg.click('#connBtn'); await pg.wait_for_timeout(2500); return b, pg, err
