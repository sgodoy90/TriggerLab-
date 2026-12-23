"""Genera firmware/yc600-open/f1-generador/font.h: fuente 8×16 (ASCII 32–126) desde DejaVu Sans Mono Bold.
Uso: python3 tools/mkfont.py [salida.h] [ruta.ttf]
El cero se toma de DejaVu Sans Bold (sin punto ni barra) para que no se confunda con el 8 en la pantalla."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
out_path = sys.argv[1] if len(sys.argv) > 1 else 'firmware/yc600-open/trigger-lab/font.h'
ttf = sys.argv[2] if len(sys.argv) > 2 else '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'
f = ImageFont.truetype(ttf, 13)
f0 = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 13)
W, H = 8, 16
out = ['/* Fuente 8x16, ASCII 32-126, generada por tools/mkfont.py (DejaVu Sans Mono Bold, licencia libre). */',
       '/* Cada carácter: 16 filas, 1 byte por fila, bit 7 = columna izquierda. */',
       'static const uint8_t FONT[95][16] = {']
for c in range(32, 127):
    im = Image.new('L', (W, H), 0)
    if c == ord('0'):
        ImageDraw.Draw(im).text(((W - f0.getlength('0')) / 2, 0), '0', font=f0, fill=255)
    else:
        ImageDraw.Draw(im).text((0, 0), chr(c), font=f, fill=255)
    rows = []
    for y in range(H):
        b = 0
        for x in range(W):
            if im.getpixel((x, y)) > (130 if c == ord('0') else 100): b |= 0x80 >> x
        rows.append(b)
    out.append('  {' + ','.join(f'0x{b:02X}' for b in rows) + '}, /* ' + (repr(chr(c)) if c not in (92, 42) else str(c)) + ' */')
out.append('};')
Path(__file__).resolve().parent.parent.joinpath(out_path).write_text('\n'.join(out) + '\n')
print('font.h listo')
