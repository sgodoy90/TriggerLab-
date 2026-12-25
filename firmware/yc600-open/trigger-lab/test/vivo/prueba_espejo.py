"""El dibujo del equipo en «Probar en vivo»: su pantalla es la del equipo, píxel por píxel, y sus botones son los de verdad."""
import sys; sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent))
from comun import *; import numpy as np
from PIL import Image
bad = []
def ck(ok, t): print('OK   ' if ok else 'FALLO', t, flush=True); ok or bad.append(t)
D_, I_, UP, DN, OK, ST = 0, 1, 2, 3, 4, 5
async def main():
    with Puente(SIM_LLENA='1'):
        async with async_playwright() as pw:
            b, pg, err = await studio(pw); await pg.click('.tab[data-v=live]'); await pg.wait_for_timeout(800)
            async def key(*k):
                for q in k: await pg.click(f'.eqi button[data-k="{q}"]'); await pg.wait_for_timeout(230)
            async def cmd(*c):
                for q in c: await pg.evaluate('c => Live.cmd(c)', q); await pg.wait_for_timeout(60)
            async def igual(t, ondas=False):
                await pg.wait_for_timeout(1300); a = np.asarray(Image.open(foto('/tmp/espejo.ppm')).convert('RGB')).astype(int); z = np.array(await pg.evaluate('Array.from(Eq.im.data)')).reshape(128, 160, 4)[:, :, :3]
                m = (np.abs((a >> 3 << 3) - (z >> 3 << 3)).max(2) > 8)
                if ondas: m[75:99, 28:158] = False                       # el cursor de la onda avanza entre una foto y la otra
                n = int(m.sum()); ck(n == 0, f'pantalla igual, {t}' + (f': {n} píxeles distintos' if n else ''))
                if n: Image.fromarray(np.hstack([a, z]).astype('uint8')).resize((960, 384), 0).save(f'/tmp/espejo-{len(bad)}.png')
            await cmd('SLOT 323', 'R 800', 'G'); await igual('principal', True); await cmd('R 0'); await pg.wait_for_timeout(900); await igual('principal quieto, con sus ondas'); await cmd('R 800', 'PH 1 65'); await igual('desfase', True); await cmd('PH 0 0', 'FAULT NOCAM 1'); await igual('falla', True); await cmd('FAULT OFF')
            await key(UP); await pg.wait_for_timeout(500); ck(await pg.input_value('#lvRpmN') == '850', 'flecha arriba del dibujo: 850 rpm en el equipo'); await key(ST); await pg.wait_for_timeout(900); ck(not await pg.evaluate('Live.running'), 'STOP del dibujo detiene el equipo'); await igual('parado', True); await key(ST)
            await key(OK); await pg.wait_for_timeout(500); ck(await pg.is_visible('#eqDet'), 'al abrir el menú, la pantalla se agranda sola'); await igual('menú')
            await key(OK); await igual('grupos'); await key(OK); await pg.wait_for_timeout(1500); await igual('biblioteca con su onda'); await key(DN, DN); await pg.wait_for_timeout(1500); await igual('otro patrón de la biblioteca'); await key(ST, DN, OK); await igual('mis patrones, vacío'); await key(ST, ST)
            await key(DN, OK); await igual('modos'); await key(DN, DN, OK); await igual('barrido'); await key(ST, ST, DN, OK); await igual('fallas'); await key(DN, DN, D_, D_); await igual('diente quitado'); await key(UP, UP, UP, OK, ST)
            await key(DN, OK); await igual('desfase de leva'); await key(ST, DN, OK, D_); await igual('auxiliares'); await key(I_, ST, DN, DN, OK); await igual('ajustes'); await key(ST); await cmd('LANG 1'); await igual('menú en inglés'); await cmd('LANG 0'); await key(ST)
            await pg.wait_for_timeout(500); ck(not await pg.is_visible('#eqDet'), 'al salir del menú se cierra')
            # las pistas: arrastrar una leva y quitar un diente
            await cmd('SLOT 302', 'R 800', 'PH 0 0', 'FAULT OFF'); await pg.wait_for_timeout(2500); await pg.evaluate("document.querySelector('#pistas').scrollIntoView()"); await pg.wait_for_timeout(200)
            o = await pg.locator('#osc').bounding_box(); L = {x['ch']: x for x in await pg.evaluate('Eq.lan.map(l => ({ ch: l.ch, y: l.y, h: l.h }))')}
            y = o['y'] + L[2]['y'] + L[2]['h'] / 2; await pg.mouse.move(o['x'] + 300, y); await pg.mouse.down(); await pg.mouse.move(o['x'] + 300 - o['width'] * 20 / 720, y, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(1800)
            ck(await pg.input_value('#phV1') == '20' and int(tel()[-1][6]) == 200, 'arrastrar la leva 20° a la izquierda la adelanta 20° en el equipo')
            y = o['y'] + L[1]['y'] + L[1]['h'] / 2; await pg.mouse.click(o['x'] + o['width'] * (3 * 30 + 6) / 720, y); await pg.wait_for_timeout(1500)
            ck(await pg.evaluate('Live.devTooth') == 4 and await pg.input_value('#flTooth') == '4', 'clic en el diente 4: falta en el equipo'); await pg.mouse.click(o['x'] + o['width'] * (3 * 30 + 6) / 720, y); await pg.wait_for_timeout(1500); ck(await pg.evaluate('Live.devTooth') == 0, 'otro clic lo devuelve')
            await pg.click('[data-md=sweep]'); await pg.wait_for_timeout(1200); ck(await pg.evaluate("Live.devMode_") == 'BARRIDO' and await pg.is_visible('#mdSwA'), 'el perfil «Barrido» arranca y muestra sus ajustes')
            ck(not err, f'sin errores de JavaScript {err[:2]}'); await b.close()
asyncio.run(main()); print('TODO OK' if not bad else f'{len(bad)} FALLOS'); sys.exit(bool(bad))
