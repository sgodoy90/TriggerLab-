"""Prueba del cargador + firmware ejecutando el código ARM real en el emulador Thumb.
Uso: python3 test/test_boot.py   (desde firmware/yc600-open/trigger-lab, después de build y mkfirmware)"""
import sys, time, zlib
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from thumbsim import Stm32

D = Path(__file__).resolve().parent.parent
ok_all = True
def check(c, msg):
    global ok_all
    print(('OK   ' if c else 'FALLO ') + msg); ok_all &= bool(c)

t0 = time.time()
sim = Stm32()
sim.load_hex(D / 'trigger-lab-completo.hex')
sim.reset()
check(sim.r[15] < 0x08002000, f'arranca en el cargador (PC={sim.r[15]:08X})')

# 1) firmware válido: el cargador salta y el firmware corre con la tabla de vectores en RAM
got = sim.run_until(lambda: b'TRIGGER LAB 1.' in sim.tx)
check(got, 'el cargador salta al firmware y éste imprime su versión')
check(sim.mem_mode == 3, 'el firmware mapeó la RAM en 0x0 (tabla de vectores copiada)')
check(sim.isr_count[15] > 50, f'SysTick atendido por la tabla en RAM ({sim.isr_count[15]} veces)')

# 2) orden BOOT desde el USB: reinicia y queda en el cargador
sim.run_until(lambda: sim.isr_count[15] > 1500)            # pasa la pantalla de inicio
sim.tx.clear(); sim.rx += b'BOOT\n'
got = sim.run_until(lambda: b'TLBOOT 1.0 listo' in sim.tx)
check(got and sim.resets >= 1, 'BOOT reinicia y entra al cargador por la palabra mágica')
check(sim.isr_count[43] >= 1, 'la recepción USB del firmware usó la interrupción por la tabla en RAM')

def cmd(line, until, n=20_000_000):
    sim.tx.clear(); sim.rx += line.encode() + b'\n'
    sim.run_until(lambda: (until in sim.tx or b'ERR' in sim.tx) and sim.tx.endswith(b'\n'), n)
    return sim.tx.decode(errors='replace').strip()

r = cmd('?', b'TLBOOT 1.0 app=')
check('app=1' in r, f'informa firmware válido ({r})')

# 3) actualización completa por USB con la misma imagen
app = (D / 'trigger-lab-app.bin').read_bytes()
r = cmd('E', b'OK E', 60_000_000)
check(r == 'OK E', 'borrado del firmware')
check(cmd('?', b'app=') .endswith('size=56320') and 'app=0' in sim.tx.decode(), 'tras borrar, el firmware queda inválido')
errors = 0
for off in range(0, len(app), 256):
    chunk = app[off:off + 256]
    r = cmd(f'W {0x08002000 + off:08X} {chunk.hex().upper()} {zlib.crc32(chunk):08X}', b'OK W')
    errors += not r.startswith('OK W')
check(errors == 0, f'{(len(app) + 255) // 256} bloques escritos y verificados')
r = cmd(f'W 08002000 0000 {zlib.crc32(b"\0\0"):08X}', b'OK W')
check(r.startswith('ERR no borrado'), f'rechaza escribir sobre flash ya escrita ({r})')
r = cmd(f'W 08000000 0000 {zlib.crc32(b"\0\0"):08X}', b'OK W')
check(r.startswith('ERR rango'), 'no deja escribir sobre el cargador')
r = cmd(f'F {len(app)} {zlib.crc32(app) ^ 1:08X}', b'OK F')
check(r.startswith('ERR crc'), 'rechaza un CRC final equivocado')
r = cmd(f'F {len(app)} {zlib.crc32(app):08X}', b'OK F')
check(r == 'OK F', 'registro de validez escrito')
sim.tx.clear(); sim.rx += b'G\n'
got = sim.run_until(lambda: b'TRIGGER LAB 1.' in sim.tx)
check(got, 'G arranca el firmware actualizado')

# 4) actualización cortada: tras borrar, un apagón deja al equipo en el cargador
sim.rx += b'BOOT\n'; sim.run_until(lambda: b'TLBOOT 1.0 listo' in sim.tx)
cmd('E', b'OK E', 60_000_000)
sim.tx.clear(); sim.reset()
got = sim.run_until(lambda: b'TLBOOT 1.0 listo' in sim.tx)
check(got, 'sin firmware válido, al encender se queda en el cargador (recuperable)')

# 5) OK + STOP al encender fuerzan el cargador aunque el firmware sea válido
sim2 = Stm32(); sim2.load_hex(D / 'trigger-lab-completo.hex'); sim2.keys_ok_stop = True; sim2.reset()
got = sim2.run_until(lambda: b'TLBOOT 1.0 listo' in sim2.tx)
check(got, 'OK + STOP al encender entran al cargador')
check(sim.erases <= 3 * 57 and sim.flash[:8] == bytes.fromhex(open(D / 'bootloader/boot.bin', 'rb').read()[:8].hex()), 'el cargador nunca se borró')

print(f'\n{"TODO OK" if ok_all else "HAY FALLOS"}  ({time.time() - t0:.0f} s, {sim.instr + sim2.instr} instrucciones)')
sys.exit(0 if ok_all else 1)
