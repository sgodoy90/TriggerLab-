"""Genera firmware/yc600-open/trigger-lab/logo.h: logo de Trigger Lab en mapas de bits de 1 bit
(marca TL en rojo/blanco y la palabra TRIGGER LAB en blanco) a partir de docs/img/marca/trigger-lab-oscuro.png.
Uso: python3 tools/mklogo.py"""
from pathlib import Path
from PIL import Image
root = Path(__file__).resolve().parent.parent
im = Image.open(root / 'docs/img/marca/trigger-lab-oscuro.png').convert('RGBA')
W, H = im.size
px = im.load()
cols = [sum(1 for y in range(H) if px[x, y][3] > 80) for x in range(W)]
gap = next(x for x in range(40, W) if all(cols[x + k] == 0 for k in range(15)))   # fin de la marca TL
start = next(x for x in range(gap, W) if cols[x] > 0)                               # inicio de las letras

def masks(img, w, h):
    img = img.resize((w, h), Image.LANCZOS); p = img.load()
    red = []; wht = []
    for y in range(h):
        for x in range(w):
            r, g, b, a = p[x, y]
            red.append(1 if a > 110 and r > 150 and g < 110 else 0)
            wht.append(1 if a > 110 and not (r > 150 and g < 110) else 0)
    pack = lambda bits: [sum(bits[i + k] << (7 - k) for k in range(8) if i + k < len(bits)) for i in range(0, len(bits), 8)]
    return pack(red), pack(wht)

mark = im.crop((0, 0, gap, H)); mh = 40; mw = round(gap * mh / H)
word = im.crop((start, 0, W, H)); ww = 150; wh = round(H * ww / (W - start))
mr, mwt = masks(mark, mw, mh)
_, wwt = masks(word, ww, wh)
c = lambda a: ','.join(f'0x{v:02X}' for v in a)
out = f'''/* Logo Trigger Lab en 1 bit, generado por tools/mklogo.py (no editar a mano) */
#define LOGO_MW {mw}
#define LOGO_MH {mh}
#define LOGO_WW {ww}
#define LOGO_WH {wh}
static const uint8_t LOGO_MARK_RED[] = {{{c(mr)}}};
static const uint8_t LOGO_MARK_WHT[] = {{{c(mwt)}}};
static const uint8_t LOGO_WORD[] = {{{c(wwt)}}};
'''
(root / 'firmware/yc600-open/trigger-lab/logo.h').write_text(out)
print('logo.h', mw, mh, ww, wh, len(mr) * 2 + len(wwt), 'bytes')
# vista previa
prev = Image.new('RGB', (160, 128), (13, 16, 20))
def blit(bits, w, h, x0, y0, col):
    for i in range(w * h):
        if bits[i // 8] & (0x80 >> (i % 8)): prev.putpixel((x0 + i % w, y0 + i // w), col)
blit(mr, mw, mh, (160 - mw) // 2, 14, (224, 0, 0)); blit(mwt, mw, mh, (160 - mw) // 2, 14, (230, 235, 242))
blit(wwt, ww, wh, 5, 62, (230, 235, 242))
prev.resize((480, 384), Image.NEAREST).save('/tmp/splash-prev.png')
