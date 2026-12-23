# Trigger Lab · firmware para el YC600 (1.5)

Firmware abierto que convierte el YC600 (STM32F030C8T6) en un generador de cigüeñal y leva con
**RPM reales controladas en vivo**, más de 200 patrones, fallas simuladas y **actualización por USB** desde el Studio.

## Qué hace

- **RPM reales**: 800 RPM son 800 RPM, según el número de pasos y el ciclo (360° o 720°) del patrón.
  0 RPM = salidas quietas. Rango 1–30 000 RPM, con 8 bits de fracción en el periodo.
- **Seis canales a la vez**: CH1–CH6 salen del mismo puerto (PB) en una sola escritura, sin desfase.
- **Más de 200 patrones en tres grupos** (ver «Dónde se guardan los patrones»): los 100 de fábrica, 111 propios
  y la biblioteca Trigger Lab incluida en el firmware. El ciclo 360°/720° se deduce solo; se puede forzar con `CYCLE`.
- **Desfase de levas en grados**, con pasos de 0,1°, en vivo y con leva 1 y leva 2 por separado (ver «Desfase de levas»).
- **Fallas simuladas en vivo**, desde el menú del equipo o desde el Studio: sin leva, sin cigüeñal, quitar el diente k, pulso falso, giro inverso, señal intermitente y ruido. Se pueden
  combinar; la pantalla muestra **FALLA** en rojo mientras haya alguna activa.
- **Cargador USB propio**: el J-Link se usa una sola vez. Después, el Studio actualiza el firmware por el mismo USB
  (pestaña **Equipo → Actualizar firmware**), con verificación CRC; si la actualización se corta, el equipo se queda
  en el cargador y se puede repetir.
- **Patrones desde el Studio**: la pestaña **En vivo** manda el patrón del editor y mueve las RPM con el
  slider, igual que con el Arduino "Studio Live".
- **Pruebas en el equipo** (no dependen del USB): rampa, barrido, ralentí inestable y arranque con
  compresiones.
- **Inicio con el logo** de Trigger Lab y barra de carga mientras lee los patrones de la EEPROM.
- **Menú propio**, sin necesidad del Studio (ver abajo).
- **Pantalla Trigger Lab** (SPI2 por hardware, ~25 cuadros por segundo): nombre del patrón, **tipo de rueda
  calculado de la señal** (por ejemplo `60-2 + leva 1`, `24/720 + leva 1`), RPM grandes y **ondas de cigüeñal y leva
  en vivo**. Dos vistas: **ciclo** (un ciclo completo con un cursor que corre a la velocidad real) y **osciloscopio**
  (la onda corre con la misma escala ms/div que el Studio).

## Botones

| Pantalla principal | En los menús |
|---|---|
| ▲ ▼ RPM ±50 (manteniendo, ±250) | ▲ ▼ moverse |
| ◀ ▶ patrón anterior / siguiente | ◀ ▶ cambiar el valor elegido |
| **OK** abre el menú | **OK** elegir / iniciar |
| **STOP/ESC** generar o parar | **ESC** volver |

## Menú

- **Patrones**: primero el grupo (**Biblioteca**, **Mis patrones**, **Fábrica YC600**, con su cantidad); luego la
  lista con número y nombre y, abajo, la **rueda calculada** y las **ondas de cigüeñal y leva** del patrón marcado,
  antes de cargarlo. OK lo carga y empieza a generar.
- **Modo prueba**: RPM fija, Rampa, Barrido, Ralentí inestable y Arranque, cada uno con sus parámetros
  (◀ ▶ los cambia, OK inicia). Son los mismos modos que «Probar en vivo» del Studio.
- **Desfase**: Leva 1 y Leva 2 en grados (◀ ▶), Paso (0,1 / 0,5 / 1 / 5°), Fijar y A cero. Ver «Desfase de levas».
- **Fallas**: Sin leva, Sin cigüeñal, Quitar diente #k, Pulso falso,
  Giro inverso, Intermitente, Ruido y Quitar todas. Actúan al instante, mientras genera.
- **Pantalla**: vista de ondas (ciclo con cursor u osciloscopio) y escala en ms/div.
- **Ajustes**: calibración (ppm), invertir Hall (CH1–3), invertir VR (CH4–6), generar al encender, ciclo
  360/720 del patrón cargado.
- **Invertir Hall / Invertir VR** (en Ajustes): invierte solo los canales que usa el patrón; un canal sin usar queda en reposo (VR en −12 V) y no se enciende su LED. El IGF del CH3 tiene su propia polaridad.
- **IGF (CH3)** y **IGF fase** (en Ajustes): ver «IGF simulado» más abajo.
- **Acerca de**: logo, versión y cantidad de patrones.
- Cada opción muestra a la derecha su estado actual en **verde** (patrón, modo, vista, idioma); las fallas activas
  en **rojo** («Fallas 2 activas»).
- **Idioma**: Ajustes → Idioma/Lang cambia toda la pantalla entre español e inglés (se guarda en el equipo).

## Desfase de levas

Corre la leva respecto del cigüeñal, para alinear un patrón con la señal real, probar un VVT o simular una cadena saltada.

- **Signo**: **+ = leva adelantada** (llega antes); − = atrasada.
- **Leva 1** es CH2/CH5 y **leva 2** es CH3/CH6. Si un canal copia al cigüeñal, no se mueve. Con el IGF encendido, el CH3 es del IGF y tampoco se mueve.
- **Resolución de 0,1°** sin cambiar el patrón: el flanco se dispara con el temporizador a mitad de un paso. A
  velocidades muy altas, cuando un paso dura menos de unos 31 µs, el ajuste se redondea al paso.
- **En vivo**: vale para el patrón cargado y no se guarda solo. La pantalla principal muestra **DESFASE** mientras haya uno.
- **Fijar**: guarda el desfase con el patrón y deja el ajuste en cero. Si el patrón es de Fábrica o de la Biblioteca,
  primero lo copia al primer lugar libre de **Mis patrones**; el original no se toca. Fijar otra vez suma al valor guardado.
- Un firmware anterior a la 1.5 lee el patrón, pero sin su desfase.

Los ajustes y el último patrón se guardan en la EEPROM en un **bloque propio de 16 bytes en 0xFFC0**, fuera de
las 100 posiciones del formato original. Solo se escribe cuando algo cambió.

## Dónde se guardan los patrones

| Números | Grupo | Dónde | Se puede |
|---|---|---|---|
| 1–100 | **Fábrica YC600** | EEPROM, formato original (4 páginas de 128 B por lugar) | ver, cargar; escribir/borrar solo con orden explícita (`PUT`/`DEL`) |
| 101–211 | **Mis patrones** | EEPROM libre desde 0xC800, formato compacto «TP» de 128 B (1 bit por paso y canal, hasta 512 pasos) | ver, cargar, guardar desde el Studio, borrar |
| 301+ | **Biblioteca Trigger Lab** | flash del micro (`lib.h`, generado de `patrones/*.yc`) | ver y cargar; se renueva con cada versión de firmware |

En el Studio, **Equipo → Patrones en el equipo** lista los tres grupos, abre cualquiera en el editor, guarda el patrón del
editor en el primer lugar libre de «Mis patrones» (o en el número que elija), lo carga para generar o lo borra.

## IGF simulado (ECU Toyota con IGT/IGF)

Las ECU Toyota con encendedor (por ejemplo la 89661-02170 del 4A-FE) cortan la inyección si después de varios IGT
no reciben el IGF del encendedor. Con **Ajustes → IGF (CH3)** el CH3 deja de seguir el patrón y entrega un pulso
por cilindro, atado a la rueda:

- **Conexión**: CH3 + a la pata IGF de la ECU, masa común. Los demás canales como siempre (NE en CH4, G en CH5).
- **Amplitud**: la línea IGF es de 5 V. La perilla Hall es de hardware (no se puede fijar por software), pero el
  equipo la mide: con el IGF activo la pantalla muestra `IGF 5.0V` en verde; si pasa de **7 V** muestra `IGF ALTO`
  en rojo y el CH3 queda **fijo en 0 V** (lo que hace el encendedor; no daña la ECU) hasta bajar la perilla.
  Debajo de 3,5 V se muestra en ámbar. Antes, calibrar la medición una vez (Studio → Corregir, o `HALLCAL`).
- **Forma**: 5 V en reposo con pulsos a 0 V (como el encendedor). «Pulsos hacia arriba» la invierte.
- **Fase**: grados desde el inicio del patrón hasta el pulso del primer cilindro (◀ ▶ de a 15°, rápido 45°).
  Por defecto 0°: con el pulso NE, donde la ECU da la chispa (probado en la 89661-02170 del 4A-FE).
- El IGF no sigue al IGT de la ECU (el equipo no tiene entrada); para esa versión haría falta una pata de entrada.
- Se guarda en la EEPROM en un bloque propio de 8 bytes en **0xFFE0**.

## Grabar

**Primera vez (una sola vez, con J-Link):** doble clic en `GRABAR-CON-JLINK.bat` (solo con USB, sin los 12 V) con el
J-Link conectado al 1×4 (SWDIO pata 34, SWCLK pata 37) y el YC600 encendido. Graba `trigger-lab-completo.hex`
(cargador + firmware). Usa `yc600-swd.JLinkScript`, que conecta sin NRST y **nunca** desbloquea (borra) el chip.

**Después, por USB:** Trigger Lab Studio → **Equipo** → *Conectar* → **Actualizar firmware**. El Studio trae el
firmware incluido (o se elige un `trigger-lab-app.bin`). El equipo entra solo al cargador, se borra y escribe el
firmware en bloques con CRC, se verifica y arranca. Si algo se corta, al encender se queda en el cargador
(pantalla con el logo y la barra) y basta con repetir.

**Entrar al cargador a mano:** mantener **OK + STOP** al encender.

### Mapa de la flash

| Dirección | Contenido |
|---|---|
| 0x08000000–0x08001FFF | Cargador USB (8 KB, nunca se borra a sí mismo) |
| 0x08002000–0x0800FBFF | Firmware Trigger Lab |
| 0x0800FC00 | Registro de validez (`TLAP`, largo, CRC32) |

Para volver a F0 "Explorador" basta con grabar `../f0-explorador/GRABAR-CON-JLINK.bat`.

## Órdenes (texto, 115200 8N1)

| Orden | Qué hace |
|---|---|
| `?` | Identificación y estado (`STUDIO-LIVE 1 n= cycle= rpm= run= mode= slot= idx= pid=`; `idx` = paso actual, `pid` cambia con cada patrón) |
| `ST` | Solo el estado |
| `P <ciclo> <n> <hex>` | Carga un patrón (2–512 pasos; bit0 = CH1 … bit5 = CH6) |
| `R <rpm>` | RPM fija (0 = quieto) |
| `G` / `S` | Generar / detener (salidas en reposo) |
| `RAMP <rpm> <rpm/s>` | Rampa hasta una RPM |
| `SWEEP <a> <b> <rpm/s>` | Barrido ida y vuelta entre a y b |
| `IDLE <rpm> <±rpm> <ms>` | Ralentí que oscila con ese periodo |
| `CRANK <rpm> <cilindros>` | Arranque: cae la velocidad en cada compresión |
| `SLOT <n>` | Carga el patrón n (1–100 fábrica, 101–211 propios, 301+ biblioteca) |
| `LIST` | Lista los usados (`SLOT n nombre` …, termina en `OK LIST <fábrica> <propios> <biblioteca>`) |
| `GETS <n>` | Devuelve el patrón n sin cargarlo (`PAT` + `NAME`; `ph=a,b` si tiene un desfase fijo) |
| `PUT <n> <ciclo> <pasos> <hex> <nombre>` | Guarda un patrón en el lugar n (101–211 compacto; 1–100 en el formato original) |
| `DEL <n>` | Borra el lugar n |
| `PH <1\|2\|0> <±décimas>` | Desfase de la leva 1, la leva 2 o las dos, en décimas de grado: `PH 1 65` = leva 1 adelantada 6,5°. Contesta `OK PH a b` |
| `PHFIX [nombre]` | Fija el desfase en el patrón. Contesta `OK PHFIX <lugar>` o `ERR PHFIX …` |
| `CAMOFS <±pasos>` | Orden anterior a la 1.5: mueve las dos levas en pasos del patrón y con el **signo contrario** (+ = atrasada) |
| `FAULT NOCAM\|NOCRANK\|EXTRA\|REV 0\|1` | Sin leva / sin cigüeñal / pulso falso / giro inverso |
| `FAULT TOOTH <k>` | Quita el diente k del cigüeñal (0 = ninguno) |
| `FAULT DROP 1 [ms_corte ms_periodo]` · `FAULT DROP 0` · `FAULT NOISE <0-255>` | Señal intermitente · ruido (0 = sin ruido) |
| `FAULT OFF` | Quita todas las fallas; no toca el desfase (el estado trae `flt=`, `ph=` en vivo, `pf=` fijo y `cams=` levas que usa el patrón) |
| `BOOT` | Reinicia en el cargador USB |
| `LANG 0\|1` | Idioma de la pantalla: 0 español, 1 inglés (`SAVE` lo guarda) |
| `CFG` | Ajustes actuales (`CFG lang= auto= cal= view= tdiv= inv=`), para que el Studio los muestre |
| `IGF [cil] [fase] [ancho] [inv]` | IGF simulado en CH3: `IGF 4 30 30 0` = 4 cilindros, pulso a 30° del inicio del patrón, 30° de ancho; `IGF 0` lo apaga; `IGF` solo muestra el estado (`on=`, `lock=` y amplitud) |
| `CYCLE 360\|720` | Fuerza el ciclo del patrón cargado |
| `GET` | Devuelve el patrón cargado (`PAT ciclo n hex`) y `NAME nombre\|rueda`, para que el Studio muestre lo mismo |
| `VIEW 0\|1` | Pantalla: 0 = ciclo con cursor, 1 = osciloscopio |
| `TDIV <ms>` | Escala de la vista osciloscopio (igual que el Studio: ventana de 10 divisiones) |
| `INV <hex>` | Invierte canales (bit0 = CH1 …), por si una ECU espera la polaridad contraria |
| `CAL <ppm>` | Corrige el reloj: si el osciloscopio mide 1 % menos de lo pedido, `CAL -10000` |
| `SAVE` / `AUTORUN 0\|1` | Guarda los ajustes en el equipo / generar al encender |
| `I2C`, `E <dir> <n>`, `DUMP` | Lectura y respaldo de la EEPROM (pestaña Firmware abierto) |
| `LCD SWAP`, `LCD ROT 0-3`, `LCD BGR 0\|1`, `LCD INV 0\|1`, `LCD OFS x y` | Ajustes de pantalla si no se ve bien |

## Si la pantalla no se ve bien

Desde la Terminal de la pestaña **Firmware abierto**:

- En blanco o con basura: `LCD SWAP` (intercambia A0 y SDA).
- Imagen girada o espejada: `LCD ROT 0`, `LCD ROT 1`, `LCD ROT 2`, `LCD ROT 3` (por defecto 3, el del YC600).
- `LCD SWAP` pasa la pantalla a SPI por software (más lenta).
- Rojo y azul cambiados: `LCD BGR 1`.
- Colores en negativo: `LCD INV 1`.
- Corrida unos píxeles o con borde raro: `LCD OFS 2 1` (por defecto `1 2`, el del YC600).

Estos ajustes duran hasta apagar. Los valores por defecto (`ROT 3`, `OFS 1 2`) son los medidos en el YC600 real.

## Probar sin placa

```sh
./build.sh
clang++ -std=c++17 -O1 -pthread -o test/sim test/sim.cpp
cd test && ./sim '@3000|MEASURE|SLOT 1|R 3000|@300|MEASURE|SHOT /tmp/pantalla.ppm' ../../../../patrones/
```

El simulador emula TIM3, NVIC, GPIO, USART y la EEPROM con patrones reales, `MEASURE` comprueba la RPM medida
y que el patrón que sale sea idéntico al cargado, y `SHOT` guarda una imagen de la pantalla emulada.
