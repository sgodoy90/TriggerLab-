"""Arma las imágenes del firmware Trigger Lab:
  trigger-lab-completo.hex  cargador + firmware + registro de validez (primer grabado por SWD)
  trigger-lab-app.bin       solo el firmware, para actualizar por USB desde el Studio
Uso: python3 tools/mkfirmware.py"""
import struct, zlib
from pathlib import Path
d = Path(__file__).resolve().parent.parent / 'firmware/yc600-open/trigger-lab'
boot = (d / 'bootloader/boot.bin').read_bytes()
app = (d / 'trigger-lab.bin').read_bytes()
APP_BASE, APP_SIZE, REC = 0x08002000, 0xDC00, 0x0800FC00
assert len(boot) <= 0x2000, 'el cargador no cabe en 8 KB'
assert len(app) <= APP_SIZE, 'el firmware no cabe en 55 KB'
if len(app) % 2: app += b'\xff'
crc = zlib.crc32(app) & 0xFFFFFFFF
rec = struct.pack('<4I', 0x50414C54, len(app), crc, 0xFFFFFFFF ^ 0x50414C54)

def ihex(chunks):
    out, upper = [], None
    for base, data in chunks:
        for off in range(0, len(data), 16):
            a = base + off
            if a >> 16 != upper:
                upper = a >> 16
                rec_ = bytes([2, 0, 0, 4, upper >> 8, upper & 255])
                out.append(':' + rec_.hex().upper() + f'{(-sum(rec_)) & 255:02X}')
            b = data[off:off + 16]
            r = bytes([len(b), (a >> 8) & 255, a & 255, 0]) + b
            out.append(':' + r.hex().upper() + f'{(-sum(r)) & 255:02X}')
    out.append(':00000001FF')
    return '\n'.join(out) + '\n'

(d / 'trigger-lab-completo.hex').write_text(ihex([(0x08000000, boot), (APP_BASE, app), (REC, rec)]))
(d / 'trigger-lab-app.bin').write_bytes(app)
print(f'cargador {len(boot)} B · firmware {len(app)} B · crc {crc:08X}')
