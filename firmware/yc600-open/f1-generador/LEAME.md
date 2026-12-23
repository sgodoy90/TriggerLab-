# Trigger Lab · F1 "Generador" para el YC600

Firmware abierto que convierte el YC600 (STM32F030C8T6) en un generador de cigüeñal y leva con
**RPM reales controladas en vivo**. Lee los patrones de la EEPROM del equipo sin modificarlos.

## Qué hace

- **RPM reales**: 800 RPM son 800 RPM, según el número de pasos y el ciclo (360° o 720°) del patrón.
  0 RPM = salidas quietas. Rango 1–30 000 RPM, con 8 bits de fracción en el periodo.
- **Seis canales a la vez**: CH1–CH6 salen del mismo puerto (PB) en una sola escritura, sin desfase.
- **Patrones de la EEPROM**: los mismos 100 lugares del firmware original (formato documentado en
  `docs/FIRMWARE.md`). El ciclo 360°/720° se deduce solo; se puede forzar con `CYCLE`.
- **Patrones desde el Studio**: la pestaña **En vivo** manda el patrón del editor y mueve las RPM con el
  slider, igual que con el Arduino "Studio Live".
- **Pruebas en el equipo** (no dependen del USB): rampa, barrido, ralentí inestable y arranque con
  compresiones.
- **Botones**: ◀ ▶ patrón anterior/siguiente · ▲ ▼ ±50 RPM (al mantener, ±250) · OK generar/parar ·
  Stop/Esc detener.
- **Pantalla**: nombre del patrón, RPM grandes, ciclo y pasos, estado y modo, con los colores del Studio.

## Grabar

Doble clic en `GRABAR-CON-JLINK.bat` con el J-Link conectado al 1×4 (SWDIO pata 34, SWCLK pata 37) y
el YC600 encendido. Usa `yc600-swd.JLinkScript`, que conecta sin NRST y **nunca** desbloquea (borra) el chip.

Para volver a F0 "Explorador" basta con grabar `../f0-explorador/GRABAR-CON-JLINK.bat`.

## Órdenes (texto, 115200 8N1)

| Orden | Qué hace |
|---|---|
| `?` | Identificación y estado (`STUDIO-LIVE 1 n= cycle= rpm= run= mode= slot=`) |
| `ST` | Solo el estado |
| `P <ciclo> <n> <hex>` | Carga un patrón (2–512 pasos; bit0 = CH1 … bit5 = CH6) |
| `R <rpm>` | RPM fija (0 = quieto) |
| `G` / `S` | Generar / detener (salidas en reposo) |
| `RAMP <rpm> <rpm/s>` | Rampa hasta una RPM |
| `SWEEP <a> <b> <rpm/s>` | Barrido ida y vuelta entre a y b |
| `IDLE <rpm> <±rpm> <ms>` | Ralentí que oscila con ese periodo |
| `CRANK <rpm> <cilindros>` | Arranque: cae la velocidad en cada compresión |
| `SLOT <n>` / `LIST` | Carga la posición n de la EEPROM / lista las usadas |
| `CYCLE 360\|720` | Fuerza el ciclo del patrón cargado |
| `INV <hex>` | Invierte canales (bit0 = CH1 …), por si una ECU espera la polaridad contraria |
| `CAL <ppm>` | Corrige el reloj: si el osciloscopio mide 1 % menos de lo pedido, `CAL -10000` |
| `I2C`, `E <dir> <n>`, `DUMP` | Lectura y respaldo de la EEPROM (pestaña Firmware abierto) |
| `LCD SWAP`, `LCD ROT 0-3`, `LCD BGR 0\|1`, `LCD INV 0\|1`, `LCD OFS x y` | Ajustes de pantalla si no se ve bien |

## Si la pantalla no se ve bien

Desde la Terminal de la pestaña **Firmware abierto**:

- En blanco o con basura: `LCD SWAP` (intercambia A0 y SDA).
- Imagen girada o espejada: `LCD ROT 0`, `LCD ROT 1`, `LCD ROT 2`, `LCD ROT 3` (por defecto 3, el del YC600).
- Rojo y azul cambiados: `LCD BGR 1`.
- Colores en negativo: `LCD INV 1`.
- Corrida unos píxeles o con borde raro: `LCD OFS 2 1` (por defecto `1 2`, el del YC600).

Estos ajustes duran hasta apagar. Los valores por defecto (`ROT 3`, `OFS 1 2`) son los medidos en el YC600 real.

## Probar sin placa

```sh
./build.sh
clang++ -std=c++17 -O1 -pthread -o test/sim test/sim.cpp
cd test && ./sim '@300|MEASURE|SLOT 1|R 3000|@300|MEASURE|LIST' ../../../../patrones/
```

El simulador emula TIM3, NVIC, GPIO, USART y la EEPROM con patrones reales, y `MEASURE` comprueba la RPM
medida y que el patrón que sale sea idéntico al cargado.
