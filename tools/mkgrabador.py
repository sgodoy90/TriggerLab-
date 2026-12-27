#!/usr/bin/env python3
"""Arma dist/Trigger Lab Grabador.exe: un solo archivo para Windows con el firmware completo adentro.
Correr después de tools/mkfirmware.py. Necesita: pip install ziglang pillow"""
import pathlib, re, subprocess, sys, tempfile
from PIL import Image
raiz = pathlib.Path(__file__).resolve().parent.parent
g, fw, sal = raiz / 'tools/grabador', raiz / 'firmware/yc600-open/trigger-lab', raiz / 'dist/Trigger Lab Grabador.exe'
ver = re.search(r'#define VERSION "YC600-OPEN TRIGGER LAB ([\d.]+)', (fw / 'main.c').read_text()).group(1)
zig = [sys.executable, '-m', 'ziglang']
with tempfile.TemporaryDirectory() as t:
    t = pathlib.Path(t)
    logo = Image.open(raiz / 'docs/img/marca/trigger-lab-oscuro.png').convert('RGBA'); logo = logo.crop(logo.getchannel('A').getbbox() if logo.getchannel('A').getextrema()[0] < 255 else None)
    logo.resize((856, round(856 * logo.height / logo.width)), Image.LANCZOS).save(t / 'logo.png')
    for f in ('placa', 'conector', 'placa-en', 'conector-en'): Image.open(raiz / f'web/src/img/grabar-{f}.jpg').save(t / f'{f}.jpg', quality=88)
    marca = Image.open(raiz / 'src/logo.png').convert('RGBA'); caja = marca.getchannel('A').getbbox(); marca = marca.crop(caja)
    lado = max(marca.size); ico = Image.new('RGBA', (lado, lado)); ico.paste(marca, ((lado - marca.width) // 2, (lado - marca.height) // 2))
    ico.save(t / 'tl.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    (t / 'ver.txt').write_text(ver)
    q = lambda p: str(p).replace('\\', '/')
    n = ','.join((ver.split('.') + ['0'] * 4)[:4])
    (t / 'g.rc').write_text(f'''1 ICON "{q(t/'tl.ico')}"
1 24 "{q(g/'app.manifest')}"
10 RCDATA "{q(fw/'trigger-lab-completo.hex')}"
11 RCDATA "{q(fw/'yc600-swd.JLinkScript')}"
12 RCDATA "{q(t/'ver.txt')}"
20 RCDATA "{q(t/'logo.png')}"
21 RCDATA "{q(t/'placa.jpg')}"
22 RCDATA "{q(t/'conector.jpg')}"
23 RCDATA "{q(t/'placa-en.jpg')}"
24 RCDATA "{q(t/'conector-en.jpg')}"
1 VERSIONINFO
FILEVERSION {n}
PRODUCTVERSION {n}
BEGIN
BLOCK "StringFileInfo" BEGIN BLOCK "0c0a04b0" BEGIN
VALUE "FileDescription", "Trigger Lab Grabador"
VALUE "ProductName", "Trigger Lab"
VALUE "FileVersion", "{ver}"
VALUE "LegalCopyright", "(C) 2026 Steven Godoy. GPL-3.0-or-later"
END END
BLOCK "VarFileInfo" BEGIN VALUE "Translation", 0xc0a, 1200 END
END
''', encoding='utf-8')
    subprocess.run(zig + ['rc', '/c65001', '/fo', str(t / 'g.res'), str(t / 'g.rc')], check=True)
    subprocess.run(zig + ['cc', '-target', 'x86_64-windows-gnu', '-Os', '-s', '-Wall', '-municode', '-DUNICODE', '-Wl,--subsystem,windows', '-o', str(t / 'g.exe'),
                    str(g / 'ventana.c'), str(g / 'nucleo.c'), str(t / 'g.res'), '-lgdiplus', '-lcomctl32', '-lole32', '-lshell32', '-lgdi32', '-luser32'], check=True)
    sal.write_bytes((t / 'g.exe').read_bytes())
print(f'{sal.relative_to(raiz)}  {ver}  {sal.stat().st_size // 1024} KB')
