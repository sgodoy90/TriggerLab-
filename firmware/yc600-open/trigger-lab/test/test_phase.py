"""Desfase de levas (1.5) medido en el simulador. Uso: python3 test/test_phase.py"""
import re, subprocess, sys
from pathlib import Path
D = Path(__file__).resolve().parent; P = str(D / '../../../../patrones') + '/'; bad = 0
def ck(ok, t):
    global bad; print(('OK   ' if ok else 'FALLO ') + t); bad += not ok
def run(script):
    o = subprocess.run([str(D / 'sim'), '@1200|' + script, P], capture_output=True, text=True, timeout=240).stdout
    fl = []
    for l in o.splitlines():
        if l.startswith('FLANCOS'):
            d = {int(m[1]): [float(x) for x in m[2].split()] for m in re.finditer(r'CH(\d) \d+:([\d. ]+)', l)}; d['perdidos'] = int(re.search(r'perdidos=(\d+)', l)[1]); fl.append(d)
    return o, fl
W = '|@900|PHCHK|'
near = lambda a, b, t=0.06: abs((a - b + 360) % 720 - 360) <= t
o, f = run('SLOT 319|R 800|G' + W + W.join(f'PH 1 {v}' for v in (1, 65, -3, -1275, 1800, -1799)) + W)
ck(all(near(f[i + 1][2][0], 127.5 - v / 10) and f[i + 1][1] == f[0][1] for i, v in enumerate((1, 65, -3, -1275, 1800, -1799))), 'leva 1 de 0,1° a 180° a cada lado, sin mover el cigüeñal ' + str([x[2][0] for x in f]))
o, f = run('SLOT 318|R 800|G|PH 1 23|PH 2 -77' + W + 'FAULT REV 1' + W + 'FAULT OFF|INV 38' + W + 'INV 0|FAULT NOCAM 1' + W + 'FAULT OFF|PH 0 0' + W)
ck(near(f[0][5][0], 177.7) and near(f[0][6][0], 607.7) and near(f[0][3][0], 607.7), 'leva 1 y leva 2 por separado, en Hall y en magnético')
ck(sorted(round(x, 1) for x in f[1][5]) == sorted(round(x, 1) for x in f[0][5]), 'giro inverso: el flanco cae en el mismo ángulo')
ck(5 not in f[3] and 6 not in f[3] and 4 in f[3], 'con «sin leva» no aparece ningún flanco de leva'); ck(near(f[4][6][0], 600) and all(x['perdidos'] == 0 for x in f), 'a cero vuelve al original; ningún flanco perdido')
o, f = run('HALLCAL 5000|SLOT 318|R 800|G|IGF 4 0 30 0|PH 2 100' + W + 'IGFCHK')
ck(near(f[0][6][0], 590) and sorted(re.search(r'pulsos=4 en grados: (.*)', o)[1].split()) == ['0.0', '180.0', '360.0', '540.0'], 'el IGF del CH3 no se mueve con la leva 2')
for r in (100, 3000, 12000, 30000):
    o, f = run(f'SLOT 302|SLOT 319|R {r}|G|PH 1 40' + W); ck(near(f[0][2][0], 123.5, 0.1 if r <= 12000 else 4), f'{r} rpm: flanco en {f[0][2][0]}°')
o, f = run('SLOT 319|R 800|G|PH 1 65|PHFIX 4AFE CENTRADO|@400|ST' + W + 'PH 1 10' + W + 'PHFIX|@300|SLOT 319' + W + 'SLOT 101|@200|ST' + W + 'GETS 101|GETS 319|PUT 102 360 4 01000100 VIEJO|SLOT 102|ST|PHFIX|P 720 8 0302010000000000|PH 1 -900|PHFIX NUEVO|@200|LIST|@1500')
ck('OK PHFIX 101' in o and near(f[0][2][0], 121) and 'ph=0,0 pf=65,0' in o, 'Fijar copia el de la biblioteca a Mis patrones, con su desfase'); ck(near(f[1][2][0], 120) and near(f[2][2][0], 127.5), 'el ajuste en vivo se suma; el original de la biblioteca queda igual')
ck(near(f[3][2][0], 120) and 'pf=75,0' in o, 'fijar otra vez acumula en el mismo lugar y se recuerda al volver a cargarlo'); ck(re.search(r'PAT 720 96 \w+ ph=75,0', o) and re.search(r'PAT 720 96 \w+ ph=0,0', o), 'GETS informa el desfase guardado'); ck('SLOT 103 NUEVO' in o and 'SLOT 101 4AFE CENTRADO' in o, 'patrón del Studio: se guarda con el nombre pedido')
o, f = run('SLOT 323|GETS 323|R 800|G' + W); ck('HYUNDAI 1.6 GDI' in o and near(f[0][2][0], 324) and near(f[0][3][0], 96) and near(f[0][4][0], 6), 'Hyundai 1.6 GDI: 60-2 y dos levas en su lugar, posición 323')
o, f = run('SLOT 324|GETS 324|R 800|G' + W); ck('HONDA R20A3' in o, 'Honda R20A3 en la posición 324')
o, f = run('SLOT 325|GETS 325|R 800|G' + W); ck('CHANGAN JL486ZQ2' in o, 'Changan JL486ZQ2 en la posición 325')
o, f = run('SLOT 319|R 800|G|CAMOFS 2' + W); ck(near(f[0][2][0], 142.5), 'CAMOFS viejo: 2 pasos de atraso = 15°')
print('TODO OK' if not bad else f'{bad} fallo(s)'); sys.exit(bool(bad))
