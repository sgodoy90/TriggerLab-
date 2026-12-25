#!/bin/sh
# (entorno limpio: Wine 9 se cae con algunas variables heredadas)
# Prueba el grabador en Wine contra un J-Link de mentira. Necesita: pip install ziglang, wine64
set -e
cd "$(dirname "$0")"; T=$(mktemp -d)
CC="python3 -m ziglang cc -target x86_64-windows-gnu -O1 -Wall"
$CC -o "$T/JLink.exe" jlink_falso.c; $CC -DUNICODE -municode -c -o "$T/n.o" ../nucleo.c; $CC -o "$T/prueba.exe" prueba.c "$T/n.o"
P="${WINEPREFIX:-$HOME/.wine}/drive_c/Program Files/SEGGER/JLink_V990"; mkdir -p "$P"; cp "$T/JLink.exe" "$P/"
F=../../../firmware/yc600-open/trigger-lab
env -i HOME="$HOME" PATH=/usr/bin:/bin DISPLAY="$DISPLAY" WINEDEBUG=-all wine "$T/prueba.exe" "$F/trigger-lab-completo.hex" "$F/yc600-swd.JLinkScript"
