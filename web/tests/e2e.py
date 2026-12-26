"""Recorrido completo en Chrome contra «wrangler dev», con una IA simulada. Uso: python3 tests/e2e.py [carpeta de capturas]"""
import asyncio, json, os, pathlib, shutil, signal, subprocess, sys, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.async_api import async_playwright
CWD = pathlib.Path(__file__).resolve().parent.parent; U = 'http://127.0.0.1:8793'; SH = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp'); bad = []
def ck(ok, t): print('✓' if ok else '✗', t); ok or bad.append(t)
REPLY = {}; BUZON = []
class IA(BaseHTTPRequestHandler):
    def do_POST(s):
        q = s.rfile.read(int(s.headers['content-length']))
        if s.path == '/emails': BUZON.append(json.loads(q))
        b = json.dumps({'content': [{'type': 'text', 'text': json.dumps(REPLY)}]}).encode()
        s.send_response(200); s.send_header('content-type', 'application/json'); s.end_headers(); s.wfile.write(b)
    def log_message(s, *a): pass
threading.Thread(target=HTTPServer(('127.0.0.1', 8794), IA).serve_forever, daemon=True).start()
shutil.rmtree('/tmp/tl-e2e', ignore_errors=True); env = {**os.environ, 'CI': '1', 'WRANGLER_SEND_METRICS': 'false'}
subprocess.run(['npx', 'wrangler', 'd1', 'execute', 'triggerlab', '--local', '--persist-to', '/tmp/tl-e2e', '--file', 'worker/schema.sql'], cwd=CWD, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
srv = subprocess.Popen(['npx', 'wrangler', 'dev', '--port', '8793', '--ip', '127.0.0.1', '--persist-to', '/tmp/tl-e2e', '--var', 'ANTHROPIC_API_KEY:x', '--var', 'ANTHROPIC_URL:http://127.0.0.1:8794', '--var', 'SAL:e2e', '--var', 'CORREO_KEY:k', '--var', 'CORREO_DE:Trigger Lab <a@b.test>', '--var', 'CORREO_URL:http://127.0.0.1:8794'], cwd=CWD, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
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
        await pg.fill('#cName', 'Corolla de prueba'); await pg.click('#cRes button:has-text("Publicar y usar")')
        await pg.wait_for_selector('#aCor'); ck('cuenta' in await pg.inner_text('.dform'), 'publicar pide registrarse'); await pg.screenshot(path=SH / 'e-entrar.png'); await pg.fill('#aCor', 'taller@prueba.test'); await pg.click('.dform button[type=submit]')
        await pg.wait_for_selector('#aCod'); await pg.fill('#aCod', '000001'); await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.dform .err:has-text("no es")'); err.clear()   # el 403 esperado
        await pg.fill('#aCod', BUZON[-1]['subject'][:6]); await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('#aNom'); await pg.fill('#aNom', 'Taller Prueba'); await pg.check('.dform input[type=checkbox]'); await pg.click('.dform button[type=submit]')
        await pg.wait_for_selector('#pMar'); ck(await pg.inner_text('#yo') == 'Taller Prueba', 'registrado, y vuelve a lo que estaba haciendo'); await pg.screenshot(path=SH / 'e-publicar.png'); await pg.fill('#pMar', 'Toyota'); await pg.fill('#pMot', '1ZZ-FE'); await pg.fill('#pNot', '<img src=x onerror=alert(1)>'); await pg.check('#pFoto'); await pg.check('.dform input[required][type=checkbox]'); await pg.screenshot(path=SH / 'e-form.png')
        await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.dd h2'); ck(await pg.inner_text('.dd h2') == 'Corolla de prueba', 'se comparte y se abre'); ck(await pg.locator('.dd img:not(.evid)').count() == 0, 'el texto ajeno no se ejecuta como HTML')
        await pg.wait_for_timeout(600); ck(await pg.evaluate("document.querySelector('.evid').naturalWidth") > 100, 'la captura adjunta se ve'); await pg.click('.dd button:has-text("Lo probé")'); await pg.fill('#eEcu', '89661-12345'); await pg.fill('#eNot', 'Leva sin mover'); await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.ens'); ck('Funcionó en 89661-12345' in await pg.inner_text('.ens'), 'la prueba en ECU se ve en el trigger'); await pg.screenshot(path=SH / 'e-ensayo.png')
        await pg.goto(U + '/#comunidad'); await pg.reload(); await pg.fill('#q', '1zz'); await pg.wait_for_timeout(900); ck(await pg.locator('.card').count() == 1 and 'Probado en una ECU' in await pg.inner_text('.card'), 'aparece en la comunidad, probado')
        slug = (await pg.evaluate("fetch('/api/triggers?q=1zz').then(r=>r.json())"))['triggers'][0]['slug']; await pg.goto(U + '/t/' + slug); await pg.wait_for_selector('.dd h2'); ck(await pg.inner_text('.dd h2') == 'Corolla de prueba', 'el enlace compartido abre el trigger')
        await pg.click('.dd a.ink'); await pg.wait_for_selector('#sbName'); await pg.wait_for_timeout(600); ck('36-2' in await pg.inner_text('#sbWheel'), 'se abre en el Studio')
        await pg.click('#goWeb'); await pg.wait_for_selector('.home h1:visible'); ck('potencial' in await pg.inner_text('h1:visible'), 'del Studio se vuelve a la portada')
        await pg.goto(U + '/studio/index.html'); await pg.wait_for_timeout(500); await pg.click('#btnPub'); await pg.wait_for_selector('.dform'); ck('4A' in await pg.input_value('#pNom'), 'publicar desde el Studio abre el formulario con el patrón'); await pg.click('#dlg .shut')
        await pg.goto(U + '/#convertir'); await pg.set_input_files('#cFile', '/tmp/img/w3_36-2-2-2.jpg') if os.path.exists('/tmp/img/w3_36-2-2-2.jpg') else None
        if os.path.exists('/tmp/img/w3_36-2-2-2.jpg'): await pg.wait_for_selector('#wN', timeout=20000); ck(await pg.input_value('#wN') == '36' and '30 dientes y 6 faltantes' in await pg.inner_text('#cHint'), 'foto de una rueda sin IA → 36-2-2-2'); await pg.screenshot(path=SH / 'e-rueda.png')
        # biblioteca ordenada: se siembran varios y se filtra por marca, motor y año
        await pg.goto(U + '/#comunidad'); await pg.reload(); await pg.evaluate('''async () => { const pub = (x, k) => fetch('/api/triggers', { method: 'POST', body: JSON.stringify({ n: 40 + k, d: Array.from({ length: 40 + k }, (_, i) => i < 34 ? (i % 2 ? 0 : 9) | (i > 5 && i < 12 + k ? 18 : 0) : 0), cycle: 720, ...x }) });
          const l = [['Nissan', 'SR20DE', '1994-1999', 'Sentra SR20'], ['nissan', 'sr20-de', '2001', 'Primera'], ['Nissan', 'GA16DE', '', 'Sentra B13'], ['chevy', 'LS1', '2002', 'Corvette'], ['vw', 'AEG', '1999', 'Beetle'], ['toyota', '4afe', '1995', 'Corolla AE101'], ['BMW', 'M54', '2003', 'E46']];
          for (const [i, [marca, motor, anio, nombre]] of l.entries()) { const r = await pub({ marca, motor, anio, nombre, modelo: nombre.split(' ')[0], ecu: 'ECU-' + i, probado: i % 3 === 0 }, i); if (!r.ok) throw new Error(await r.text()); } await pub({ generica: true, nombre: 'Genérica rara' }, 9); }''')
        await pg.reload(); await pg.wait_for_timeout(1200); m = await pg.locator('.marca').all_inner_texts(); ck(m == sorted(m[:-1], key=str.lower) + ['Ruedas genéricas'] and len(set(m)) == len(m) and 'Volkswagen' in m, 'marcas en orden y sin repetir, genéricas al final'); await pg.screenshot(path=SH / 'e-lib.png', full_page=True)
        await pg.select_option('#fMar', 'Nissan'); await pg.wait_for_timeout(500); ck(await pg.locator('.motor').all_inner_texts() == ['GA16DE', 'SR20DE'], 'por marca: un título por motor'); await pg.fill('#fAni', '2001'); await pg.wait_for_timeout(700); ck(await pg.locator('.card b').all_inner_texts() == ['Sentra B13', 'Primera'], 'por año, sin esconder los que no lo dicen')
        await pg.fill('#fAni', ''); await pg.select_option('#fMar', 'Toyota'); await pg.wait_for_timeout(500); await pg.select_option('#fMot', 'toyota|4afe'); await pg.wait_for_timeout(500); ck(await pg.locator('.card').count() == 2, 'el motor junta los de Trigger Lab y los de la gente'); await pg.screenshot(path=SH / 'e-motor.png')
        await pg.goto(U + '/studio/index.html'); await pg.wait_for_timeout(600); await pg.click('#btnPub'); await pg.wait_for_selector('#pMar'); await pg.fill('#pMar', 'toyota'); await pg.fill('#pMot', '4AFE'); await pg.wait_for_selector('.ya b'); ck('es el mismo trigger' in await pg.inner_text('.ya'), 'avisa si ya está antes de subirlo'); await pg.screenshot(path=SH / 'e-ya.png')
        await pg.goto(U + '/#comunidad'); await pg.reload(); await pg.click('#yo'); await pg.wait_for_selector('#aNom'); ck('Miembro número 1' in await pg.inner_text('.dform'), 'la cuenta muestra el número de miembro'); await pg.screenshot(path=SH / 'e-cuenta.png'); await pg.keyboard.press('Escape')
        REPLY.clear(); REPLY.update(tipo='rueda', resumen='Rueda con un hueco.', nombre='', senales=[], rueda=dict(posiciones=60, huecos=[58, 59])); await pg.goto(U + '/#convertir'); await pg.reload(); await pg.click('#cSample'); await pg.click('#cAI'); await pg.wait_for_selector('#wN'); ck(await pg.inner_text('#rName') == '60-2', 'foto de una rueda → 60-2, editable')
        csv = 't,A,B\n' + '\n'.join(f'{i/1000},{0 if int(i/20)%36==35 else (5 if i/20%1<.5 else 0)},{5 if 400<i%1440<800 else 0}' for i in range(4500)); await pg.click('#cNew'); await pg.set_input_files('#cFile', {'name': 'osc.csv', 'mimeType': 'text/csv', 'buffer': csv.encode()}); await pg.wait_for_timeout(500); ck(await pg.inner_text('#rName') == '36-1 + leva 1', 'archivo CSV → 36-1 + leva 1'); await pg.screenshot(path=SH / 'e-csv.png')
        ck(not err, f'sin errores en la consola {err[:3]}')
        # pedidos y aportes
        ck(await pg.locator('text=Guardar para mí').count() == 0, 'ya no se puede convertir y guardárselo'); await pg.goto(U + '/#comunidad'); await pg.reload(); await pg.fill('#q', 'zzz inventado'); await pg.wait_for_timeout(700); await pg.click('#comNote button'); await pg.wait_for_selector('#dMar'); await pg.fill('#dMar', 'mazda'); await pg.fill('#dMot', 'B6-ZE'); await pg.fill('#dMod', 'Miata'); await pg.fill('#dNot', 'Sensor en la leva'); await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.ped h2')
        ck(await pg.inner_text('.ped h2') == 'Mazda B6-ZE', 'si no lo encuentra, lo pide'); await pg.click('#pedir'); await pg.wait_for_selector('#dMar'); await pg.fill('#dMar', 'Nissan'); await pg.fill('#dMot', 'sr20de'); err_antes = len(err); await pg.click('.dform button[type=submit]'); await pg.wait_for_selector('.dform button:has-text("Pedirlo igual")'); ck('ya hay triggers' in await pg.inner_text('.dform .err'), 'avisa si de ese motor ya hay'); del err[err_antes:]; await pg.keyboard.press('Escape')
        await pg.evaluate("fetch('/api/triggers', { method: 'POST', body: JSON.stringify({ nombre: 'Miata', marca: 'Mazda', motor: 'b6ze', n: 50, d: Array.from({ length: 50 }, (_, i) => i % 3 ? 0 : 9), cycle: 720 }) })"); await pg.wait_for_timeout(300); await pg.reload(); await pg.wait_for_selector('.ped.ya'); ck(await pg.locator('.ped.ya button:has-text("Ver el trigger")').count() == 1, 'el pedido se resuelve solo al subirlo'); await pg.screenshot(path=SH / 'e-pedidos.png')
        await pg.goto(U + '/#aportes'); await pg.wait_for_selector('.gente li'); ck('Taller Prueba' in await pg.inner_text('.gente li'), 'lista de los que más aportan'); await pg.screenshot(path=SH / 'e-aportes.png'); await pg.click('.gente li .lk'); await pg.wait_for_timeout(700); ck('Triggers de Taller Prueba' in await pg.inner_text('#comNote') and await pg.locator('.card').count() > 5, 'se ven los triggers de cada quien')
        # el Studio de la web: biblioteca de la comunidad, y registro para actualizar (con un YC600 simulado)
        c = await b.new_context(viewport={'width': 1366, 'height': 768}); await c.add_init_script(path=str(CWD.parent / 'tests/fake_serial.js')); await c.add_init_script("window.__f1 = true; window.__f1ver = '1.6.0'; window.__fwnew = '9.9.9'"); q = await c.new_page()
        q.on('pageerror', lambda e: err.append('studio: ' + str(e))); q.on('dialog', lambda d: asyncio.ensure_future(d.accept())); await q.goto(U + '/studio/'); await q.wait_for_selector('.chip:has-text("Comunidad")'); await q.click('.chip:has-text("Comunidad")'); await q.wait_for_timeout(700)
        g = await q.locator('.lib-grp').all_inner_texts(); ck('Nissan SR20DE' in g and g[-1] == 'Ruedas genéricas' and g.index('Nissan SR20DE') < g.index('Toyota 1ZZ-FE'), 'Studio: la comunidad por marca y motor')
        await q.fill('#libSearch', 'sr20 primera'); await q.wait_for_timeout(700); ck(await q.locator('.lib-item').count() == 1, 'Studio: busca en la biblioteca'); await q.click('.lib-item'); await q.wait_for_timeout(300); ck(await q.input_value('#edName') == 'Primera', 'Studio: la abre'); await q.screenshot(path=SH / 'e-studio.png')
        await q.fill('#libSearch', ''); await q.click('.chip:has-text("Todos")'); await q.click('.lib-item >> nth=2'); await q.click('#btnSave'); await q.wait_for_timeout(900); ck(not await q.locator('#dlg[open]').count(), 'Studio: una rueda conocida no pregunta nada')
        await q.evaluate("Ed.open({ en: 'RUEDA RARA', n: 60, cycle: 720, d: Array.from({ length: 60 }, (_, i) => [0,3,4,9,17,18,23,31,40,41,52].includes(i) ? 9 : 0) }, { force: true })"); await q.click('#btnSave'); await q.wait_for_selector('text=no está en la biblioteca'); await q.screenshot(path=SH / 'e-ofrece.png')
        async with c.expect_page() as pp: await q.click('button:has-text("Compartirla con todos")')
        z = await pp.value; await z.wait_for_selector('#aCor'); ck(True, 'Studio: una rueda nueva se ofrece para todos'); await z.close(); await q.click('#btnSave'); await q.wait_for_timeout(900); ck(not await q.locator('#dlg[open]').count(), 'Studio: no vuelve a preguntar por la misma')
        await q.click('#connBtn'); await q.wait_for_selector('#connUpd:not(.hidden)', timeout=15000); await q.click('#connUpd'); await q.wait_for_selector('text=Regístrese para actualizar'); await q.screenshot(path=SH / 'e-gate.png'); await q.click('button:has-text("Ya me registré")'); await q.wait_for_timeout(600)
        ck(not await q.evaluate('!!window.__bootlog'), 'sin registro no actualiza'); await q.click('#connUpd'); await q.wait_for_selector('text=Regístrese para actualizar')
        async with c.expect_page() as pp: await q.click('a:has-text("Registrarme o entrar")')
        z = await pp.value; await z.wait_for_selector('#aCor'); await z.fill('#aCor', 'otro@prueba.test'); await z.click('.dform button[type=submit]'); await z.wait_for_selector('#aCod'); await z.fill('#aCod', BUZON[-1]['subject'][:6]); await z.click('.dform button[type=submit]')
        await z.wait_for_selector('#aNom'); await z.fill('#aNom', 'Otro Taller'); await z.check('.dform input[type=checkbox]'); await z.click('.dform button[type=submit]'); await z.wait_for_selector('#yo:has-text("Otro Taller")'); await q.click('button:has-text("Ya me registré")'); await q.wait_for_timeout(6000); ck(await q.evaluate("(window.__bootlog || []).length") > 3, 'registrado, actualiza sin perder la conexión'); await q.screenshot(path=SH / 'e-act.png')
        # la copia guardada en la computadora: lee la biblioteca y avisa que hay versión nueva
        copia = pathlib.Path('/tmp/tl-copia.html'); t = (CWD.parent / 'dist/trigger-lab-studio.html').read_text(encoding='utf-8'); import re
        t = re.sub(r"const WEB = '[^']*'", f"const WEB = '{U}/'", t); t = re.sub(r"ver = '[^']*'", "ver = 'Trigger Lab 1.6.0'", t, count=1); copia.write_text(t, encoding='utf-8')
        q = await b.new_page(viewport={'width': 1366, 'height': 768}); await q.goto(copia.as_uri()); await q.wait_for_selector('#hayNueva:not(.hidden)'); ck('disponible' in await q.inner_text('#hayNueva') and (await q.get_attribute('#hayNueva', 'href')) == U + '/studio/index.html', 'la copia local avisa de la versión nueva')
        await q.click('.chip:has-text("Comunidad")'); await q.wait_for_selector('.lib-item'); await q.wait_for_timeout(500); ck(await q.locator('.lib-item').count() > 5, 'la copia local lee la comunidad')
        ck(not err, f'Studio sin errores {err[:3]}')
        m = await b.new_page(viewport={'width': 390, 'height': 844})
        for v in ['inicio', 'convertir', 'comunidad', 'pedidos', 'aportes', 'privacidad']:
            await m.goto(U + '/#' + v); await m.reload(); await m.wait_for_timeout(1500); ck(await m.evaluate("document.querySelector('.nav').offsetHeight") < 112, 'cabecera de dos filas')
            if v == 'convertir': await m.click('#cSample'); await m.wait_for_timeout(800)
            ck(await m.evaluate('document.documentElement.scrollWidth') <= 390, f'{v} entra en un teléfono'); await m.screenshot(path=SH / f'm-{v}.png', full_page=v != 'comunidad')
        await b.close()
try: asyncio.run(main())
finally: os.killpg(srv.pid, signal.SIGTERM)
print('TODO OK' if not bad else f'{len(bad)} problema(s)'); sys.exit(bool(bad))
