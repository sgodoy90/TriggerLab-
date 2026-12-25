"""Genera firmware/yc600-open/trigger-lab/lib.h: la biblioteca fija que va dentro del STM32,
a partir de los .yc de la carpeta patrones/ (y sus subcarpetas). Formato compacto «TP» (igual que
«Mis patrones» en la EEPROM): cada canal distinto se guarda una sola vez, 1 bit por paso.
Uso: python3 tools/mklib.py"""
from pathlib import Path
root = Path(__file__).resolve().parent.parent

def parse_yc(text):
    head = text.lstrip('﻿').split('|')[0].split(',')
    n = int(head[0]); return [int(x) for x in head[1:n + 1]]

def to_ch(b): return ((b >> 3) & 7) | ((b & 7) << 3)

def guess_cycle(p):
    n = len(p)
    if n % 2: return 360
    best, bc = 0, -1
    for ch in range(6):
        c = sum(1 for i in range(n) if ((p[i] ^ p[(i + 1) % n]) >> ch) & 1)
        if c > bc: bc, best = c, ch
    if bc < 4: return 360
    h = n // 2
    return 720 if all(((p[i] ^ p[i + h]) >> best) & 1 == 0 for i in range(h)) else 360

def encode(p, cyc, name):
    """Registro TP: 'T','P', n(2, LE), ciclo720, k, mapa(3 bytes: 3 bits por canal), largo nombre,
    nombre(16), suma, 0, y luego k flujos de bits (1 bit por paso, LSB primero)."""
    n = len(p); sigs = []; mp = 0
    for ch in range(6):
        bits = [(v >> ch) & 1 for v in p]
        if not any(bits): continue
        if bits in sigs: idx = sigs.index(bits)
        else: sigs.append(bits); idx = len(sigs) - 1
        mp |= (idx + 1) << (3 * ch)
    nb = (n + 7) // 8
    data = bytearray()
    for bits in sigs:
        b = bytearray(nb)
        for i, v in enumerate(bits):
            if v: b[i >> 3] |= 1 << (i & 7)
        data += b
    nm = name.encode('ascii', 'replace')[:16]
    h = bytearray(28)
    h[0:2] = b'TP'; h[2] = n & 255; h[3] = n >> 8; h[4] = 1 if cyc == 720 else 0; h[5] = len(sigs)
    h[6] = mp & 255; h[7] = (mp >> 8) & 255; h[8] = (mp >> 16) & 255; h[9] = len(nm); h[10:10 + len(nm)] = nm
    h[26] = (sum(h[:26]) + sum(data)) & 255
    return bytes(h + data)

if __name__ == '__main__':
    # los de vehiculos/ van al final y en el orden en que se agregaron: el equipo recuerda el último patrón por número y no
    # debe correrse al agregar uno. Un vehículo nuevo se anota al final de esta lista.
    ORDEN = ['HYUNDAI 1.6 GDI', 'HONDA R20A3', 'CHANGAN JL486ZQ2']
    veh = lambda f: ORDEN.index(f.stem.upper()) + 1 if f.parent.name == 'vehiculos' else 0
    files = sorted((root / 'patrones').rglob('*.yc'), key=lambda f: (veh(f), f.stem.upper()))
    recs = []
    for f in files:
        p = [to_ch(b) for b in parse_yc(f.read_text(encoding='utf-8-sig'))]
        if not 2 <= len(p) <= 512: continue
        recs.append(encode(p, guess_cycle(p), f.stem.upper()))
    blob = b''.join(recs); ofs = []; o = 0
    for r in recs: ofs.append(o); o += len(r)
    out = ['/* Biblioteca fija de Trigger Lab, generada por tools/mklib.py desde patrones/ (no editar a mano) */',
           f'#define LIB_N {len(recs)}',
           'static const uint16_t LIB_OFS[] = {' + ','.join(map(str, ofs)) + '};',
           'static const uint8_t LIB_DATA[] = {']
    for i in range(0, len(blob), 24): out.append('  ' + ','.join(f'0x{b:02X}' for b in blob[i:i + 24]) + ',')
    out.append('};')
    (root / 'firmware/yc600-open/trigger-lab/lib.h').write_text('\n'.join(out) + '\n')
    print(f'lib.h: {len(recs)} patrones, {len(blob)} bytes')
