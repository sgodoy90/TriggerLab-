"""Recorrido completo en Chrome contra «wrangler dev», con una IA simulada. Uso: python3 tests/e2e.py [carpeta de capturas]"""
import asyncio, json, os, pathlib, shutil, signal, subprocess, sys, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.async_api import async_playwright
CWD = pathlib.Path(__file__).resolve().parent.parent; U = 'http://127.0.0.1:8793'; SH = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp'); bad = []
def ck(ok, t): print('✓' if ok else '✗', t); ok or bad.append(t)
REPLY = {}
class IA(BaseHTTPRequestHandler):
    def do_POST(s):
        s.rfile.read(int(s.headers['content-length'])); b = json.dumps({'content': [{'type': 'text', 'text': json.dumps(REPLY)}]}).encode()
        s.send_response(200); s.send_header('content-type', 'application/json'); s.end_headers(); s.wfile.write(b)
    def log_message(s, *a): pass
threading.Thread(target=HTTPServer(('127.0.0.1', 8794), IA).serve_forever, daemon=True).start()
shutil.rmtree('/tmp/tl-e2e', ignore_errors=True); env = {**os.environ, 'CI': '1', 'WRANGLER_SEND_METRICS': 'false'}
subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'triggerlab', '--local', '--persist-to', '/tmp/tl-e2e', '--file', 'worker/schema.sql'], cwd=CWD, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
srv = subprocess.Popen(['npx', 'wrangler', 'dev', '--port', '8793', '--ip', '127.0.0.1', '--persist-to', '/tmp/tl-e2e', '--var', 'ANTHROPIC_API_KEY:x', '--var', 'ANTHROPIC_URL:http://127.0.0.1:8794', '--var', 'SAL:e2e'], cwd=CWD, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
async def main():
    for _ in range(80):
        try: urllib.request.urlopen(U + '/api/estado'); break
        except Exception: time.sleep(.5)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 1366, 'height': 768}); err = []
        pg.on('pageerror', lambda e: err.append(str(e))); pg.on('console', lambda m: m.type == 'error' and err.append(m.text))
        await pg.goto(U + '/#convertir'); await pg.click('#cSample'); await pg.wait_for_timeout(900)
        ck(await pg.inner_text('#rName') == '36-2 + leva 1', 'la captura de ejemplo se mide sola')
        REPLY.update(tipo='osciloscopio', resumen='Se ven dos señales: cigüeñal arriba y leva abajo.', nombre='', rueda=None, senales=[dict(rol='ckp', x0=0, x1=1000, y0=140, y1=440, dientes=36, faltantes=2), dict(rol='cmp', x0=0, x1=1000, y0=580, y1=860, dientes=0, faltantes=0)])
        await pg.click('#cAI'); await pg.wait_for_selector('.agree'); ck('coincide' in await pg.inner_text('.agree') and await pg.inner_text('#rName') == '36-2 + leva 1', 'IA y medición coinciden'); await pg.screenshot(path=SH / 'e-ia.png')
        REPLY['senales'][0]['dientes'] = 60; await pg.click('#cAI'); await pg.wait_for_selector('.agree.no'); ck('se midió 36-2' in await pg.inner_text('.agree'), 'si la IA se equivoca, se avisa y vale la medición')
        await pg.fill('#cName', 'Corolla de prueba'); await pg.click('#cRes button:has-text("Publicar")'); await pg.fill('#pMar', 'Toyota'); await pg.fill('#pMot', '1ZZ-FE'); await pg.fill('#pNot', '<img src=x onerror=alert(1)>'); await pg.check('#pFoto'); await pg.check('.dform input[required][type=checkbox]'); await pg.screenshot(path=SH / 'e-form.png')
        await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.dd h2'); ck(await pg.inner_text('.dd h2') == 'Corolla de prueba', 'se comparte y se abre'); ck(await pg.locator('.dd img:not(.evid)').count() == 0, 'el texto ajeno no se ejecuta como HTML')
        await pg.wait_for_timeout(600); ck(await pg.evaluate("document.querySelector('.evid').naturalWidth") > 100, 'la captura adjunta se ve'); await pg.click('.dd button:has-text("Lo probé")'); await pg.fill('#eEcu', '89661-12345'); await pg.fill('#eNot', 'Leva sin mover'); await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.ens'); ck('Funcionó en 89661-12345' in await pg.inner_text('.ens'), 'la prueba en ECU se ve en el trigger'); await pg.screenshot(path=SH / 'e-ensayo.png')
        await pg.goto(U + '/#comunidad'); await pg.reload(); await pg.fill('#q', '1zz'); await pg.wait_for_timeout(900); ck(await pg.locator('.card').count() == 1 and 'Probado en una ECU' in await pg.inner_text('.card'), 'aparece en la comunidad, probado')
        slug = (await pg.evaluate("fetch('/api/triggers?q=1zz').then(r=>r.json())"))['triggers'][0]['slug']; await pg.goto(U + '/t/' + slug); await pg.wait_for_selector('.dd h2'); ck(await pg.inner_text('.dd h2') == 'Corolla de prueba', 'el enlace compartido abre el trigger')
        await pg.click('.dd a.ink'); await pg.wait_for_selector('#sbName'); await pg.wait_for_timeout(600); ck('36-2' in await pg.inner_text('#sbWheel'), 'se abre en el Studio')
        await pg.click('#goWeb'); await pg.wait_for_selector('.home h1:visible'); ck('potencial' in await pg.inner_text('h1:visible'), 'del Studio se vuelve a la portada')
        await pg.goto(U + '/studio/index.html'); await pg.wait_for_timeout(500); await pg.click('#btnPub'); await pg.wait_for_selector('.dform'); ck('4A' in await pg.input_value('#pNom'), 'publicar desde el Studio abre el formulario con el patrón'); await pg.click('#dlg .shut')
        await pg.goto(U + '/#convertir'); await pg.set_input_files('#cFile', '/tmp/img/w3_36-2-2-2.jpg') if os.path.exists('/tmp/img/w3_36-2-2-2.jpg') else None
        if os.path.exists('/tmp/img/w3_36-2-2-2.jpg'): await pg.wait_for_selector('#wN', timeout=20000); ck(await pg.input_value('#wN') == '36' and '30 dientes y 6 faltantes' in await pg.inner_text('#cHint'), 'foto de una rueda sin IA → 36-2-2-2'); await pg.screenshot(path=SH / 'e-rueda.png')
        REPLY.clear(); REPLY.update(tipo='rueda', resumen='Rueda con un hueco.', nombre='', senales=[], rueda=dict(posiciones=60, huecos=[58, 59])); await pg.goto(U + '/#convertir'); await pg.reload(); await pg.click('#cSample'); await pg.click('#cAI'); await pg.wait_for_selector('#wN'); ck(await pg.inner_text('#rName') == '60-2', 'foto de una rueda → 60-2, editable')
        csv = 't,A,B\n' + '\n'.join(f'{i/1000},{0 if int(i/20)%36==35 else (5 if i/20%1<.5 else 0)},{5 if 400<i%1440<800 else 0}' for i in range(4500)); await pg.click('#cNew'); await pg.set_input_files('#cFile', {'name': 'osc.csv', 'mimeType': 'text/csv', 'buffer': csv.encode()}); await pg.wait_for_timeout(500); ck(await pg.inner_text('#rName') == '36-1 + leva 1', 'archivo CSV → 36-1 + leva 1'); await pg.screenshot(path=SH / 'e-csv.png')
        ck(not err, f'sin errores en la consola {err[:3]}')
        m = await b.new_page(viewport={'width': 390, 'height': 844})
        for v in ['inicio', 'convertir', 'comunidad', 'privacidad']:
            await m.goto(U + '/#' + v); await m.reload(); await m.wait_for_timeout(1500)
            if v == 'convertir': await m.click('#cSample'); await m.wait_for_timeout(800)
            ck(await m.evaluate('document.documentElement.scrollWidth') <= 390, f'{v} entra en un teléfono'); await m.screenshot(path=SH / f'm-{v}.png', full_page=v != 'comunidad')
        await b.close()
try: asyncio.run(main())
finally: os.killpg(srv.pid, signal.SIGTERM)
print('TODO OK' if not bad else f'{len(bad)} problema(s)'); sys.exit(bool(bad))
