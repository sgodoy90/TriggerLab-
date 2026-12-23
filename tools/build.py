#!/usr/bin/env python3
"""Une src/index.html + src/core.js + src/app.js (+ logo) en un solo archivo: dist/trigger-lab-studio.html"""
import base64
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'src'
html = (src / 'index.html').read_text(encoding='utf-8')
html = html.replace('/*__CORE__*/', (src / 'core.js').read_text(encoding='utf-8'))
html = html.replace('/*__APP__*/', (src / 'app.js').read_text(encoding='utf-8'))
fw = root / 'firmware/yc600-open/trigger-lab/trigger-lab-app.bin'
if fw.exists():
    import re as _re
    ver = _re.search(r'#define VERSION "YC600-OPEN ([^"]*?) STM32', (root / 'firmware/yc600-open/trigger-lab/main.c').read_text()).group(1)
    html = html.replace("'__FWAPP__'", "'" + base64.b64encode(fw.read_bytes()).decode() + "'").replace("'__FWVER__'", "'" + ver.title() + "'")
html = html.replace('__LOGO__', 'data:image/png;base64,' + base64.b64encode((src / 'logo.png').read_bytes()).decode())
out = root / 'dist' / 'trigger-lab-studio.html'
out.parent.mkdir(exist_ok=True)
out.write_text(html, encoding='utf-8')
print(f'{out.relative_to(root)}  ({len(html) // 1024} KB)')
