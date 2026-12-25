#!/usr/bin/env python3
"""Une src/index.html + src/core.js + src/app.js (+ logo) en un solo archivo: dist/trigger-lab-studio.html"""
import base64
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'src'
html = (src / 'index.html').read_text(encoding='utf-8')
html = html.replace('/*__CORE__*/', (src / 'core.js').read_text(encoding='utf-8'))
html = html.replace('/*__FORMATOS__*/', (src / 'formatos.js').read_text(encoding='utf-8'))
html = html.replace('/*__CAPTURA__*/', (src / 'captura.js').read_text(encoding='utf-8'))
html = html.replace('/*__APP__*/', (src / 'app.js').read_text(encoding='utf-8'))
# el dibujo del equipo y la fuente de su pantalla son los mismos de la web
import re as _r
web = root / 'web/src'
html = html.replace('/*__VIVO_CSS__*/', (src / 'vivo.css').read_text(encoding='utf-8'))
fuente = _r.search(r"from\('([0-9A-F]+)'", (web / 'js/fuente.js').read_text(encoding='utf-8')).group(1)
html = html.replace('/*__VIVO__*/', (src / 'vivo.js').read_text(encoding='utf-8').replace('__FUENTE__', fuente))
html = html.replace('__EQB__', _r.search(r'<svg class="eqb".*?</svg>', (web / 'index.html').read_text(encoding='utf-8'), _r.S).group(0))
html = html.replace('__EQUIPO__', 'data:image/svg+xml;base64,' + base64.b64encode((web / 'img/equipo.svg').read_bytes()).decode())
fw = root / 'firmware/yc600-open/trigger-lab/trigger-lab-app.bin'
if fw.exists():
    import re as _re
    ver = _re.search(r'#define VERSION "YC600-OPEN ([^"]*?) STM32', (root / 'firmware/yc600-open/trigger-lab/main.c').read_text()).group(1)
    html = html.replace("'__FWAPP__'", "'" + base64.b64encode(fw.read_bytes()).decode() + "'").replace("'__FWVER__'", "'" + ver.title() + "'")
# dirección de la web (web/src/config.js → sitio); sin ella el Studio no muestra «Inicio» ni «Publicar»
sitio = _r.search(r"sitio:\s*'([^']*)'", (web / 'config.js').read_text(encoding='utf-8')).group(1)
html = html.replace("WEB = '__WEB__'", f"WEB = '{sitio + '/' if sitio else ''}'")
html = html.replace('__LOGO__', 'data:image/png;base64,' + base64.b64encode((src / 'logo.png').read_bytes()).decode())
out = root / 'dist' / 'trigger-lab-studio.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding='utf-8')
print(f'{out.relative_to(root)}  ({len(html) // 1024} KB)')
