"""El Studio real contra el firmware real (simulado en tiempo real): lo que dibuja uno es lo que saca el otro.
Uso: python3 test/vivo/prueba_vivo.py   (antes: clang++ -std=c++17 -O2 -pthread -o sim sim.cpp, y npm install en web/)"""
import sys; sys.path.insert(0, str(__import__('pathlib').Path(__file__).resolve().parent))
from comun import *; import bisect, re
import numpy as np
bad = []
def ck(ok, t): print('OK   ' if ok else 'FALLO', t, flush=True); ok or bad.append(t)
PIN = {1: 3, 2: 4, 3: 5, 4: 2, 5: 7, 6: 6}; PAR = {4: 1, 5: 9, 6: 8}
# no cuentan los instantes en que la PC despertó tarde al hilo que hace de temporizador (fracción de paso > 1)
# tensión dibujada en cada posición; igf: canal 3 con su propia lectura (un 1 en la pata = 0 V)
JS = '''(L) => { const p = Live.igfOver(Live.faultOver(Live.cur())), m = Live.model(p), use = usedChannels(Live.cur()), s = [Live.ph[0] + Live.pf[0], Live.ph[1] + Live.pf[1]];
  return { n: p.n, igf: !!p.igf, use, s, v: L.map(x => [1, 2, 3, 4, 5, 6].map(ch => [-.12, 0, .12].map(e => Live.volts(p, m, ch, x + e, 'dev')))) }; }'''
async def igual(pg, t, *cmds):
    for c in ('FAULT OFF', 'PH 0 0', 'INV 0', 'VRB 1', 'IGF 0 0 30 0') + cmds: await pg.evaluate('c => Live.cmd(c)', c); await pg.wait_for_timeout(40)
    await pg.evaluate("Live.flUserT = Live.phUserT = 0, Live.cmd('CFG'), $('#mdVrb').checked = %s" % ('false' if 'VRB 0' in cmds else 'true')); await pg.wait_for_timeout(1900); tel(); await pg.wait_for_timeout(1500)
    T = [x for x in tel() if x[5] and x[12] < 1]; r = await pg.evaluate(JS, [x[1] for x in T]); mal = {}
    for x, v in zip(T, r['v']):
        o = int(x[11])
        for ch in range(1, 7):
            if ch not in r['use'] and not (ch == 3 and r['igf']): continue
            a = o >> PIN[ch] & 1; real = (1 - a if ch == 3 and r['igf'] else a) if ch < 4 else (1 if a else -1 if o >> PAR[ch] & 1 else 0)
            if real not in [int(np.sign(q)) for q in v[ch - 1]]: mal.setdefault(ch, []).append(round(x[1] % 1, 2))
    ck(len(T) > 150 and r['n'] == T[0][2] and len(sum(mal.values(), [])) <= len(T) * .01, f'{t}: {len(T)} instantes, seis canales iguales' + (f' · en el flanco {mal}' if mal else ''))
async def fase(pg, t, *cmds, tol, espera=13000):
    for c in cmds: await pg.evaluate('c => Live.cmd(c)', c)
    await pg.wait_for_timeout(espera); tel()
    await pg.evaluate("() => { window.__s = []; const f = () => { const p = Live.cur(); if (!window.__s) return; __s.push([performance.timeOrigin + Live.phT, Live.phase, Live.rpm]); requestAnimationFrame(f); }; requestAnimationFrame(f); }"); await pg.wait_for_timeout(5000)
    S = await pg.evaluate('() => { const s = __s.slice(1); window.__s = null; return s; }'); T = tel(); tt = [x[0] for x in T]; e, r = [], []
    for h, ph, rpm in S:
        i = bisect.bisect(tt, h)
        if 0 < i < len(T): a = T[i - 1]; n, c = a[2], a[3]; e.append((ph - a[1] - (-1 if 'inverso' in t else 1) * (h - a[0]) / 1000 * a[4] / 60 * n * 360 / c) / n); r.append(abs(rpm - a[4]))
    z = np.exp(2j * np.pi * np.array(e)); d = np.angle(z / z.mean()) * T[0][3] / 2 / np.pi; ms = (np.percentile(d, 95) - np.percentile(d, 5)) / 6 / np.median([x[4] for x in T]) * 1000
    ck(ms < tol and np.median(r) < 40, f'{t}: la onda del Studio se mueve {ms:.1f} ms respecto del equipo (tope {tol}); RPM a {np.median(r):.0f}')
async def main():
    with Puente(SIM_LLENA='1'):
        async with async_playwright() as pw:
            b, pg, err = await studio(pw); await pg.click('.tab[data-v=live]')
            H = ('SLOT 323', 'R 150', 'G')
            await igual(pg, 'Hyundai', *H); await igual(pg, 'Hyundai, leva 1 +12,3° y leva 2 −7,7°', *H, 'PH 1 123', 'PH 2 -77'); await igual(pg, 'Hyundai invertido', *H, 'INV 3F')
            await igual(pg, 'Hyundai sin leva', *H, 'FAULT NOCAM 1'); await igual(pg, 'Hyundai: diente 7 y pulso falso', *H, 'FAULT TOOTH 7', 'FAULT EXTRA 1'); await igual(pg, 'Hyundai en giro inverso con desfase', *H, 'PH 1 45', 'FAULT REV 1')
            await igual(pg, 'Honda 24+4+1 con desfase', 'SLOT 318', 'R 200', 'G', 'PH 1 31', 'PH 2 -200'); await igual(pg, 'Honda sin cigüeñal, invertido', 'SLOT 318', 'R 200', 'FAULT NOCRANK 1', 'INV 38')
            await igual(pg, 'Toyota 4A con IGF', 'HALLCAL 5000', 'SLOT 319', 'R 200', 'IGF 4 15 30 0', 'PH 1 65'); await igual(pg, 'Toyota 4A, salida 0/12 V', 'HALLCAL 8800', 'SLOT 319', 'R 200', 'VRB 0', 'FAULT NOCAM 1')
            for c in ('FAULT OFF', 'INV 0', 'VRB 1', 'IGF 0 0 30 0', 'PH 0 0'): await pg.evaluate('c => Live.cmd(c)', c)
            await fase(pg, '800 rpm', 'SLOT 319', 'R 800', tol=4); await fase(pg, '6000 rpm', 'SLOT 310', 'R 6000', tol=4); await fase(pg, 'giro inverso', 'SLOT 319', 'R 800', 'FAULT REV 1', tol=4); await fase(pg, 'barrido', 'FAULT OFF', 'SWEEP 500 4000 1000', tol=14, espera=4000)
            ck(not err, f'sin errores de JavaScript {err[:2]}'); await b.close()
    with Puente(SIM_RELOJ='1.013'):
        async with async_playwright() as pw:
            b, pg, err = await studio(pw); await pg.click('.tab[data-v=live]'); await pg.evaluate("$('#lvAj').open = true; Live.cmd('SLOT 319')"); await pg.evaluate('Live.setRpm(800)')
            async def real():
                tel(); await pg.wait_for_timeout(4000); T = np.array(tel()); f = np.unwrap(T[:, 1] * 2 * np.pi / T[0, 2]) / 2 / np.pi * T[0, 3]; return np.polyfit(T[:, 0] - T[0, 0], f, 1)[0] * 1000 / 6
            a = await real(); await pg.wait_for_function("!document.querySelector('#mdCalAuto').disabled", timeout=60000); await pg.click('#mdCalAuto'); await pg.wait_for_timeout(1200); d = await real()
            ck(abs(a - 810.4) < .5 and abs(d - 800) < .5, f'reloj del equipo 1,3 % adelantado: de {a:.1f} a {d:.1f} rpm con «Calibrar con la PC»'); await b.close()
asyncio.run(main()); print('TODO OK' if not bad else f'{len(bad)} FALLOS'); sys.exit(bool(bad))
