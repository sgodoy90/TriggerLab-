#!/usr/bin/env python3
"""Pruebas de las salidas auxiliares (CH3 y CH6): señal, convivencia con el patrón y guardado.
Antes: clang++ -std=c++17 -O1 -pthread -o sim sim.cpp"""
import re, subprocess, sys
from pathlib import Path
D = Path(__file__).resolve().parent; bad = []
def sim(s): return subprocess.run([str(D / 'sim'), s, str(D / '../../../../patrones') + '/'], cwd=D, capture_output=True, text=True, timeout=120).stdout
def ok(c, t, x=''): print('OK  ' if c else 'FALLO', t, x if not c else ''); c or bad.append(t)
def chk(o):   # [(CH3: hz, alto %, bajo ms) o texto fijo, CH6 …]
    r = []
    for l in re.findall(r'^AUXCHK.*$', o, re.M):
        q = [int(re.search(r'dobles=(\d+)', l)[1])]
        for ch in (3, 6):
            t = re.search(rf'CH{ch} ([^|]*)', l)[1].strip(); m = re.match(r'([\d.]+) Hz alto=([\d.]+)% bajo=([\d.]+) ms', t)
            q.append(tuple(map(float, m.groups())) if m else t)
        r.append(q)
    return r
near = lambda a, b, tol=0.002: abs(a - b) <= tol * max(1, abs(b))
B = '@1200|SLOT 301|R 800|G|'
r = chk(sim(B + 'AUX 3 1 60 2548|AUX 6 2 1500 30|@1500|AUXCHK|AUX 3 3 85 25|AUX 6 3 0 -40|@1500|AUXCHK|AUX 3 2 100000 50|AUX 6 1 120 4971|@800|AUXCHK'))
ok(near(r[0][1][0], 60 * 2548 / 3600), 'VSS: 60 km/h a 2548 pulsos/km = 42,47 Hz', r[0])
ok(near(r[0][2][0], 150) and near(r[0][2][1], 30), 'frecuencia: 150 Hz con 30 % en alto por CH6', r[0])
ok(near(r[1][1][0], 135) and near(r[1][1][2], 1 + 65 * 4 / 165), 'flex: E85 = 135 Hz; 25 °C = 2,576 ms en bajo', r[1])
ok(near(r[1][2][0], 50) and near(r[1][2][2], 1), 'flex: E0 = 50 Hz; −40 °C = 1 ms en bajo', r[1])
ok(near(r[2][1][0], 10000) and near(r[2][2][0], 120 * 4971 / 3600), 'tope de 10 kHz por CH3 y VSS por CH6', r[2])
ok(all(q[0] == 0 for q in r), 'nunca se encienden las dos mitades de una salida VR')
r = chk(sim(B + 'AUX 3 4 1|AUX 6 4 1|@200|AUXCHK|AUX 3 4 0|AUX 6 4 0|@200|AUXCHK|AUX 3 1 0 2548|AUX 6 2 1 50|@200|AUXCHK|AUX 6 2 1000 50|@600|AUXCHK'))
ok(r[0][1:] == ['fijo alto', 'fijo +12'] and r[1][1:] == ['fijo 0V', 'fijo 0'], 'nivel fijo alto y 0 V', r[:2])
ok(r[2][1] == 'fijo alto', '0 km/h: sin pulsos', r[2])
ok(near(r[3][2][0], 100), 'de 0,1 Hz a 100 Hz sin esperar el pulso largo', r[3])
o = sim(B + '@300|PHCHK|AUX 3 2 50000 50|AUX 6 2 50000 50|@600|PHCHK|S|@200|AUXCHK|ST|R 0|G|@600|AUXCHK|VRB 0|@400|AUXCHK')
f = re.findall(r'FLANCOS.*', o); r = chk(o)
c1 = lambda s: re.search(r'CH1 [^|]*', s)[0].strip()
ok(c1(f[0]) == c1(f[1]), 'el cigüeñal no cambia con las dos auxiliares a 5 kHz', f)
ok(r[0][1:] == ['fijo alto', 'fijo 0'] and 'aux=2,50000,50,0/2,50000,50,0' in o, 'STOP también para las auxiliares', r[0])
ok(near(r[1][1][0], 5000), 'a 0 rpm la auxiliar sigue (contacto puesto, motor parado)', r[1])
ok('neg=0' in re.findall(r'AUXCHK.*', o)[2], 'con la salida VR en 0/12 V no hay −12 V')
o = sim('@1200|AUX 3 1 60 2548|AUX 6 1 60 2548|SLOT 301|G|@300|AUX|SLOT 318|@300|PHCHK|AUXCHK|AUX|SLOT 301|@900|AUXCHK'); a = re.findall(r'^AUX .*$', o, re.M); r = chk(o)
u = [int(x) for x in re.findall(r',(\d)(?= 6,|\s*$)', a[-1])]
ok(2 in u and r[0][0] == 0, 'si el patrón usa el canal, manda el patrón', (a, r))
ok(near(r[1][1][0], 42.467) and near(r[1][2][0], 42.467), 'al volver a un patrón que no lo usa, la auxiliar vuelve sola', r)
o = sim(B + 'HALLCAL 5000|AUX 3 1 60 2548|IGF 4 0 30 0|@600|AUX|IGFCHK|AUX 3 1|@600|IGF|AUXCHK'); r = chk(o)
ok(' 3,0,' in re.findall(r'^AUX .*$', o, re.M)[1] and ('pulsos=2' in o or 'pulsos=4' in o), 'encender el IGF apaga la auxiliar del CH3', o[-500:])
ok('IGF cyl=0' in o and near(r[0][1][0], 42.467), 'encender la auxiliar del CH3 apaga el IGF', r)
o = sim(B + 'AUX 3 2 100000 25|AUX 6 3 85 -20|@4500|E FFF0 13|AUX 6 1 401 2548|AUX 6 1 10 99|AUX 6 2 0 50|AUX 5 1|AUX 3 7|AUX 3 3 101 0|AUX')
e = bytes.fromhex(re.search(r'^E FFF0:([0-9A-F]+)', o, re.M)[1])
ok(e[:2] == b'T4' and e[2:7] == bytes([0x12, 0xA0, 0x86, 25, 0]) and e[7:12] == bytes([3, 85, 0, 0xEC, 0xFF]) and (sum(e[:12]) + e[12]) & 255 == 255, 'se guarda solo en la EEPROM, en su bloque', e.hex())
ok(o.count('ERR AUX') == 6 and re.findall(r'^AUX .*$', o, re.M)[-1].startswith('AUX 3,2,100000,25,1 6,3,85,-20,1'), 'valores fuera de rango: rechazados sin cambiar nada', o[-300:])
# 1.6.2: detalles del protocolo
o = sim('@1200|HALLCAL 5000|SLOT 319|R 800|G|IGF 4 0 30 0|CYCLE 360|@900|IGFCHK')
ok('IGF pulsos=2 en grados' in o, 'cambiar el ciclo por USB rehace los pulsos del IGF', o[-200:])
o = sim('@1200|' + 'A' * 1064 + 'S|@200|ST')
ok('ERR largo' in o and 'OK S' not in o and re.search(r'run=1', o), 'la cola de un renglón demasiado largo no se toma como orden', o[-300:])
o = sim('@1200|SLOT 305|AUX 3 1 77 2548|BOOT|@300|E FFC0 16|E FFF0 13'); a, b = (bytes.fromhex(x) for x in re.findall(r'^E FF[CF]0:([0-9A-F]+)', o, re.M))
ok(a[7] | a[14] << 8 == 305 and b[2] & 15 == 1 and b[3] == 77, 'antes de actualizar se guardan el patrón elegido y las auxiliares', a.hex() + ' ' + b.hex())
print('TODO OK' if not bad else f'{len(bad)} FALLOS'); sys.exit(bool(bad))
