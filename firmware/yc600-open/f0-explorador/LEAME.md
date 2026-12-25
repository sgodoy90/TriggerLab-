# YC600-OPEN · F0 "Explorador"

Firmware de **diagnóstico** para la placa YC600 (STM32F030C8T6). Todavía no genera señales de
cigüeñal/leva. Sirve para tres cosas:

1. **Respaldar la EEPROM** (AT24C512, 64 KB) con los 99 patrones y ajustes, verificado con CRC32.
2. **Mapear la placa**: qué pata del STM32 maneja cada canal, LED, la pantalla y los botones.
3. Probar patas a mano (alta, baja, entrada, pull-up, onda cuadrada).

Todo se usa desde **YC600 Studio → pestaña "Firmware abierto"**.

## Archivos

| Archivo | Qué es |
|---|---|
| `yc600-f0-explorador.bin` | Imagen para grabar en `0x08000000` |
| `yc600-f0-explorador.hex` | La misma imagen en Intel HEX (lleva la dirección dentro) |
| `main.c`, `stm32f030c8.ld`, `build.sh` | Código fuente y compilación (clang/LLVM, sin dependencias) |
| `GRABAR-CON-JLINK.bat`, `yc600-swd.JLinkScript` | Grabación de un clic sin NRST |
| `test/sim.cpp`, `test/sim.hpp` | Simulador en PC con EEPROM virtual, para probar sin placa |

## Grabar con J-Link: doble clic en `GRABAR-CON-JLINK.bat`

El conector SWD del YC600 no trae la pata NRST, y J-Flash falla con
"InitTarget() returned with error code -1 / connect under reset failed".
`GRABAR-CON-JLINK.bat` usa J-Link Commander con `yc600-swd.JLinkScript`, que conecta directo por
SWD y **anula el desbloqueo automático** de SEGGER (el que borró el firmware original): si el chip
estuviera protegido, la grabación falla en vez de borrar. Graba, verifica, reinicia y arranca.

## Alternativa: J-Flash Lite (solo si se suelda NRST, pata 7, al RESET del J-Link)

El chip ya está **sin protección** (RDP nivel 0, quedó en blanco), así que grabar no borra nada que
no esté ya borrado.

1. Conecte el J-Link al conector 1×4 sin rótulo marcado "+ −" (SWDIO = pata 34, SWCLK = pata 37,
   GND, 3,3 V). La placa se alimenta de los 3,3 V del J-Link, sin la fuente de 12 V.
2. Abra **J-Flash Lite** (no J-Link Commander).
3. Device: `STM32F030C8` · Interface: `SWD` · Speed: `1000 kHz` → OK.
4. Data file: `yc600-f0-explorador.hex` (o el `.bin` con Prog. addr `0x08000000`).
5. **Program Device**. Debe terminar en "Done".
6. Desconecte el J-Link, apague y encienda el YC600.

**Nunca** active protección de lectura (RDP / "Secure chip") ni use scripts de J-Link Commander con
este chip: así se perdió el firmware original.

La pantalla del equipo quedará en blanco o con basura. Es normal: F0 todavía no la maneja.

## Primer uso

1. YC600 Studio → **Firmware abierto** → **Conectar**. Debe decir
   `YC600-OPEN F0 EXPLORADOR 0.1 STM32F030C8`.
2. **Respaldar EEPROM (.bin)**. Guarde el archivo en dos lugares antes de cualquier otra prueba.
3. **Clasificar patas**: `libre` = nadie la fuerza (candidata a salida), `alto`/`bajo` = algo externo
   la sostiene (botón con resistencia, I2C, etc.), `raro` = comportamiento inesperado.
4. **Iniciar recorrido**: cada pata `libre` oscila a 5 Hz unos segundos. Mire LED de canal,
   osciloscopio en las salidas CH1–CH6 y la pantalla; anote en la tabla qué movió cada pata.
   Las patas firmes a 3,3 V o masa se saltan solas.
5. **Vigilar botones**: pulse cada botón; la fila de la pata que cambia se ilumina.
6. **Copiar mapa** y compártalo: con eso se escribe F1 (generador con RPM en vivo por USB).

## Órdenes (texto, 115200 8N1, fin de línea `\n`)

| Orden | Respuesta |
|---|---|
| `?` | Identificación |
| `SCAN` | Una línea `PATA LQFP clase` por pata, luego `OK SCAN` |
| `I2C [sda scl]` | Busca y **valida** la EEPROM (reposo alto, una dirección falsa no responde, dos lecturas iguales): `OK I2C SDA=.. SCL=.. ADDR=..`. Con patas indicadas prueba solo esas |
| `E <dir hex> <n≤256>` | Lee bytes de la EEPROM |
| `DUMP` | 2048 líneas `AAAA:<64 hex>` y `END <crc32>` (ESC cancela) |
| `P <pata> 0\|1\|Z\|U` | Fija una pata; responde lo que lee |
| `T <pata> <hz>` | Onda cuadrada en una pata (1–500 Hz) |
| `WALK [ms]` | Recorre las patas (500–60000 ms cada una). Libres: empuje-tirón; con resistencia a 3,3 V: solo tira a masa; con resistencia a masa: empuje-tirón tras comprobarla. Las firmes se saltan (`SALTA … fuerte`) |
| `MON` | Informa cambios de las patas; cualquier tecla sale |
| `STOP` | Detiene todo y deja las patas como entrada |

PA9/PA10 (USB) y PA13/PA14 (SWD) están protegidas y no se pueden mover. La EEPROM está en **PF7 = SDA (pata 36)** y **PF6 = SCL (pata 35)**, sin resistencias externas (usa las pull-up internas); medido con continuidad desde J2. El recorrido nunca las mueve.

Un respaldo que llega completo pero con toda la memoria en el mismo valor (por ejemplo todo `00`) no es válido: el Studio lo rechaza.

## Compilar y simular

```sh
./build.sh                                   # → .bin y .hex
clang++ -std=c++17 -O1 -pthread -o test/sim test/sim.cpp
./test/sim '?|I2C|E 0 16|'                   # órdenes separadas por |
INTERACTIVE=1 ./test/sim                     # escribir órdenes a mano
```
