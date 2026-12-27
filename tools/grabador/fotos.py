#!/usr/bin/env python3
"""Marca la conexión sobre la foto real de la placa (placa-original.jpg, sin retocar):
  web/src/img/grabar-placa.jpg      la placa entera con el conector señalado
  web/src/img/grabar-conector.jpg   el conector ampliado con cada hilo
  y las dos en inglés, con -en
Uso: python3 tools/grabador/fotos.py   (necesita playwright con Chromium)"""
import base64, io, pathlib
from PIL import Image
from playwright.sync_api import sync_playwright
aqui = pathlib.Path(__file__).resolve().parent
raiz = aqui.parent.parent
sal = raiz / 'web/src/img'
# Orden de las dos patas del medio, de «+» a «−» (confirmado en la placa el 25 de diciembre de 2026)
MEDIO = ('SWDIO', 'SWCLK')
uri = lambda b, t: f'data:image/{t};base64,' + base64.b64encode(b).decode()
foto = (aqui / 'placa-original.jpg').read_bytes()
fuente = base64.b64encode((raiz / 'web/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2').read_bytes()).decode()
css = f'''<style>@font-face{{font-family:A;src:url(data:font/woff2;base64,{fuente}) format("woff2");font-weight:100 900;font-stretch:62% 125%}}
body{{margin:0}}svg{{display:block;font-family:A}}</style>'''
ROJO, NEGRO, AMAR, AZUL = '#e0231d', '#121315', '#f2b705', '#2f7de1'

placa = f'''<svg id="s" width="1280" height="720" viewBox="0 0 1280 720"><defs><mask id="m"><rect width="1280" height="720" fill="#fff"/><rect x="156" y="528" width="208" height="112" rx="6" fill="#000"/></mask></defs>
<image href="{uri(foto, 'jpeg')}" width="1280" height="720"/><rect width="1280" height="720" fill="#0b0c0e" opacity=".5" mask="url(#m)"/>
<rect x="156" y="528" width="208" height="112" rx="6" fill="none" stroke="#fff" stroke-width="6"/>
<path d="M260 528V452" stroke="#fff" stroke-width="5"/><rect x="40" y="372" width="440" height="80" fill="#fff"/><text x="260" y="425" text-anchor="middle" font-size="38" font-weight="750" fill="{NEGRO}">Se conecta aquí</text>
<rect x="526" y="356" width="196" height="196" rx="8" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="12 9"/><rect x="742" y="416" width="330" height="70" fill="#121315" opacity=".92"/><text x="762" y="462" font-size="30" font-weight="650" fill="#fff">Chip STM32F030C8</text>
<path d="M722 451h20" stroke="#fff" stroke-width="4"/>
<path d="M724 182h212v68H724z" fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="12 9"/><rect x="742" y="96" width="234" height="66" fill="#121315" opacity=".92"/><text x="762" y="140" font-size="30" font-weight="650" fill="#fff">J2: este no es</text><path d="M850 162v20" stroke="#fff" stroke-width="4"/></svg>'''

# conector ampliado: el recorte 150..370 × 532..602 de la foto, a 5×
Z, X0, Y0, W, H = 5, 150, 500, 220, 140
hx = [(x - X0) * Z for x in (190, 237, 284, 330)]
hy = (560 - Y0) * Z
medio = [(n, f'pata {i}', AMAR if n == 'SWDIO' else AZUL) for i, n in enumerate(MEDIO, 2)]
pat = [('+ 3,3 V', 'pata 1', ROJO)] + medio + [('GND', 'pata 4', NEGRO)]
o = [f'<svg id="s" width="{W*Z}" height="{H*Z+190}" viewBox="0 0 {W*Z} {H*Z+190}"><rect width="{W*Z}" height="{H*Z+190}" fill="#fff"/><defs><clipPath id="c"><rect width="{W*Z}" height="{H*Z}"/></clipPath></defs>'
     f'<g clip-path="url(#c)"><image href="{uri(foto, "jpeg")}" x="{-X0*Z}" y="{-Y0*Z}" width="{1280*Z}" height="{720*Z}"/></g>']
cx = [146, 415, 685, 954]; ex = [62, 415, 685, 1038]      # los extremos se corren para no tapar «+» y «−»
for i, (x, (n, s, c)) in enumerate(zip(hx, pat)):
    yb = H * Z + 14
    ruta = f'M{x} {hy}V{hy+100}L{ex[i]} {hy+190}V{yb}'
    o.append(f'<path d="{ruta}" fill="none" stroke="#fff" stroke-width="26" stroke-linejoin="round" stroke-linecap="round"/><path d="{ruta}" fill="none" stroke="{c}" stroke-width="16" stroke-linejoin="round" stroke-linecap="round"/>'
             f'<circle cx="{x}" cy="{hy}" r="34" fill="none" stroke="#fff" stroke-width="16"/><circle cx="{x}" cy="{hy}" r="34" fill="none" stroke="{c}" stroke-width="9"/>')
    tinta = NEGRO if c == AMAR else '#fff'
    o.append(f'<rect x="{cx[i]-126}" y="{yb}" width="252" height="156" fill="{c}"/><text x="{cx[i]}" y="{yb+72}" text-anchor="middle" font-size="58" font-weight="800" fill="{tinta}">{n}</text><text x="{cx[i]}" y="{yb+124}" text-anchor="middle" font-size="38" font-weight="550" fill="{tinta}">{s}</text>')
o.append('</svg>')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1300, 'height': 1000})
    for nombre, svg, tipo in (('grabar-placa.jpg', placa, 'jpeg'), ('grabar-conector.jpg', ''.join(o), 'jpeg')):
        pg.set_content(css + svg); pg.evaluate('document.fonts.load("700 20px A")'); pg.wait_for_timeout(300)
        Image.open(io.BytesIO(pg.locator('#s').screenshot())).convert('RGB').save(sal / nombre, quality=88)
        print(nombre, (sal / nombre).stat().st_size)
    # las mismas en inglés, para /en/flash y para el grabador en inglés
    en = lambda s: s.replace('Se conecta aquí', 'Connect here').replace('J2: este no es', 'J2: not here').replace('+ 3,3 V', '+ 3.3 V').replace('>pata ', '>pad ')
    for nombre, svg in (('grabar-placa-en.jpg', en(placa)), ('grabar-conector-en.jpg', en(''.join(o)))):
        pg.set_content(css + svg); pg.evaluate('document.fonts.load("700 20px A")'); pg.wait_for_timeout(300)
        Image.open(io.BytesIO(pg.locator('#s').screenshot())).convert('RGB').save(sal / nombre, quality=88)
    b.close()
