# Firmware abierto para el YC600 (STM32F030C8T6)

Especificación y plan. Todo lo marcado ✅ ya está confirmado (por el programa oficial, el manual o pruebas en el equipo); lo marcado ❓ falta medirlo en la placa.

## 1. Lo que ya sabemos (= la especificación)

### Comunicación con la PC ✅
- CH340N a 115 200 baudios, 8N1, sin DTR (solo tiene RTS).
- Tramas `68 LL LL 68 00 00 00 <orden> <datos> CS 16` (ver [PROTOCOLO.md](PROTOCOLO.md)).
- Orden `01` saludo → responder con byte 7 = `01`. Orden `06` guardar en posición → responder `06 01` (ok) o `06 02` (error).
- **El firmware nuevo debe seguir aceptando `01` y `06`**, para que funcionen el programa original y los `.yc` existentes.

### Patrones ✅
- 2–240 pasos; cada paso es un byte con un bit por canal: CH1–CH3 (Hall) = bits 3–5, CH4–CH6 (magnéticos) = bits 0–2.
- Cada posición guarda: pasos, frecuencia inicial (1–8000 Hz), un valor fijo 1,25, nombre ASCII (máx. 17), prefijo chino opcional (glifos 16×16, 32 bytes c/u).
- 99 posiciones en la EEPROM AT24C512C (64 KB, I²C).

### Comportamiento del equipo original ✅
- Lee la EEPROM **solo al arrancar**.
- Ajuste guardado por posición (OK ×3) **tiene prioridad** sobre la frecuencia del patrón.
- Botones: ▲▼ eligen la posición (pulsación larga = página); ◀▶ cambian la frecuencia; OK ×1 confirma, ×2 arranca, ×3 guarda ajustes; STOP ×1 detiene, ×2 vuelve al menú.
- La amplitud Hall se regula con una perilla (analógica, no es del firmware). La salida magnética es de ±12 V y aislada.

### Hardware ✅ / ❓
| Parte | Estado |
|---|---|
| STM32F030C8T6, 64 KB flash, 8 KB RAM, **sin DAC** | ✅ (ahora vacío y sin protección) |
| SWD en el conector 1×4 "+ −" | ✅ funciona con J-Link |
| Patas del USART que van al CH340 (R30/R31) | ❓ |
| Patas SDA/SCL de la EEPROM | ❓ |
| Patas de cada salida CH1–CH6 (optos P1–P12, Q1–Q3) | ❓ |
| Cómo se forma la senoidal magnética (no hay DAC) | ❓ |
| Pantalla (FPC1): módulo **Z180SN019 V0.0 / HD18025010**, 1,8" TFT color (probablemente 128×160, controlador ST7735S o ILI9163, bus SPI o paralelo) | ✅ modelo y conector (14 pines): 1 NC · 2 GND · 3 LED− (a GND) · 4 LED+ (a 3,3 V) · 5 GND · 6 /RESET · 7 A0(RS) · 8 SDA · 9 SCK · 10 VCC 3,3 V · 11 IOVCC 3,3 V · 12 CS · 13 GND · 14 NC. Luz de fondo siempre encendida (sin control del micro). ✅ medido con continuidad: flex 6 /RESET → pata 25 (PB12), flex 9 SCK → pata 26 (PB13, SPI2 SCK), flex 12 CS → pata 27 (PB14); flex 4 LED+ → R35 → 3,3 V; flex 10 y 11 unidos (VCC/IOVCC 3,3 V). Flex 7 A0 y 8 SDA van por debajo del conector a las patas 28/29: SDA = PB15 (28, SPI2 MOSI) y A0 = PA8 (29) es lo esperado (F3 prueba también el orden inverso). ❓ controlador (ST7735S probable; se leerá su ID por SDA) |
| Patas de los 6 botones y de los LED de canal | ❓ |
| ¿Hay cristal externo? (si no, HSI → PLL 48 MHz) | ❓ |
| Qué significa exactamente la "frecuencia" (¿pasos/s?) | ❓ (se calibra con osciloscopio) |

### Lo que guarda la EEPROM ❓
No tiene código. Tiene los 99 patrones, los ajustes guardados y quizá la lista del menú. Respaldarla permite (1) no perder los patrones y (2) que el firmware nuevo use **el mismo formato**, para que todo siga funcionando.

**EEPROM (medido):** J2-2 = SDA → EEPROM SDA → pata 36 (PF7); J2-3 = SCL → EEPROM SCL → pata 35 (PF6). Sin resistencias pull-up externas (I²C por software con pull-up internas).

**Clasificación de patas (F0 0.2, equipo real):** alto = PA3–PA7, PB0 (13–18: botones probables); bajo = PA0, PB1–PB9 (10, 19, 20, 39–43, 45, 46: salidas a optoacopladores/LED probables); libre = el resto (pantalla 25–29, EEPROM 35–36).


## Hallazgos en el equipo real (F0 0.3)

**EEPROM (medido):** J2-2 = SDA → pata 36 (PF7); J2-3 = SCL → pata 35 (PF6). Sin pull-up externas (se usan las internas).

**Botones (medido con «Vigilar botones», activos en bajo con pull-up y capacitor):** PA3 (13) = Derecha · PA4 (14) = Izquierda · PA5 (15) = Arriba · PA6 (16) = Abajo · PA7 (17) = OK · PB0 (18) = Stop/Esc.

**Salidas (asistente con osciloscopio):** PB3 (39) = CH1 · PB4 (40) = CH2 · PB5 (41) = CH3 (Hall, con LED; nivel alto ajustado por el potenciómetro «Hall amplitud») · PB2 (20) = CH4 · PB7 (43) = CH5 · PB6 (42) = CH6 (magnéticas). Activas en alto. PB1, PB8, PB9 (19, 45, 46) y PA0 (10): función por confirmar.

**Clasificación de patas:** alto = PA3–PA7, PB0 (13–18: botones, ver arriba); bajo = PA0, PB1–PB9 (10, 19, 20, 39–43, 45, 46: salidas a optoacopladores/LED probables); libre = el resto (pantalla 25–29, EEPROM 35–36).

**Formato de la EEPROM (leído de un respaldo real, AT24C512 = 64 KB):**

- 100 posiciones de **0x200 bytes** cada una, desde 0x0000 (posición n en `(n−1)·0x200`); 0xC800–0xFFFF libre salvo 0xFF80–0xFF83 (0xFF80 = última posición elegida).
- `+0x000…0x0FF`: pasos del patrón, **1 byte por paso**, con los mismos bits de canal que el `.yc` (CH1–3 = bits 3–5, CH4–6 = bits 0–2).
- `+0x100…`: nombre: primero los glifos chinos de 16×16 (32 bytes cada uno), luego el texto ASCII.
- `+0x1F7…0x1FF`: `N, 0, glifos·32, 0, largoTexto, frecH, frecL, (V·100)H, (V·100)L`, los mismos campos de la orden 06 «guardar».
- Posición vacía: nombre `------`, N = 0.
- Equipo de prueba: posiciones 1–32 de fábrica, 35 y 36 = TOYOTA 4A-FE subidos desde el Studio (36 con frecuencia 555), resto vacías.

## 2. Arquitectura propuesta

```
┌────────────┐  UART 115200  ┌──────────────────────────────────────────┐
│  CH340N    │◄─────────────►│ proto: compat 01/06 + órdenes nuevas     │
└────────────┘               │ engine: TIM + DMA → GPIO (6 canales)     │
                             │ store: AT24C512 (I²C) mismo formato      │
┌────────────┐   I²C         │ ui: pantalla + botones, menús en español │
│ AT24C512   │◄─────────────►│ (opcional) bootloader serie propio       │
└────────────┘               └──────────────────────────────────────────┘
```

- **Motor de señales:** un temporizador dispara DMA hacia el registro `BSRR` del puerto GPIO con una tabla precalculada (un valor por paso). No hay jitter de software y la RPM se cambia en vivo, modificando solo el período del temporizador.
- **Órdenes nuevas** (propuesta):

| Orden | Datos | Efecto |
|---|---|---|
| `10` | frecuencia (2 bytes) | Cambiar RPM/frecuencia **en vivo** |
| `11` | 0/1 | Detener / generar |
| `12` | igual que `06` sin posición | Cargar patrón **a RAM** y generarlo (sin gastar EEPROM) |
| `13` | posición | Leer una posición (nombre, pasos, frecuencia) |
| `14` | — | Estado: posición, frecuencia, generando, versión |
| `15` | desde, hasta, tiempo | Barrido de RPM |
| `16` | dirección, largo | Leer EEPROM (respaldo) |

- **Bootloader propio** ✅ (1.0): la comunidad actualiza por USB desde el Studio, sin J-Link (`trigger-lab/bootloader/`).

## 3. Fases

1. **F0 · Explorador** ✅ hecho, en `firmware/yc600-open/f0-explorador/` (ver su LEAME.md): firmware mínimo que responde al saludo, **respalda la EEPROM** por USB y permite mover o leer cualquier pata desde el Studio. Sirve para mapear salidas, botones y pantalla, midiendo con el osciloscopio.
2. **F1 · Generador** ✅ escrito y probado en simulador, en `firmware/yc600-open/f1-generador/` (ver su LEAME.md): RPM reales en vivo por USB (compatible con «En vivo» del Studio), patrones de la EEPROM, rampa, barrido, ralentí inestable, arranque, botones y pantalla básica con los colores del Studio (Trigger Lab).
3. **F3 (adelantada) · Pantalla Trigger Lab** ✅ en `firmware/yc600-open/trigger-lab/` (0.3): SPI2 por hardware, rueda calculada de la señal (misma lógica que el Studio, `Core.wheelLabel`), ondas en vivo (vista ciclo con cursor y vista osciloscopio sincronizada con el Studio), `GET`/`VIEW`/`TDIV`, `idx`/`pid` en el estado. **0.4**: logo al encender, menú propio (patrones con vista previa, modos de prueba, pantalla, ajustes guardados en 0xFFC0).
4. **F2 · Almacenamiento** ✅ (1.0): fábrica 1–100 en el formato original, «Mis patrones» 101–211 en el espacio libre de la EEPROM (formato compacto «TP»), biblioteca 301+ en flash; `LIST`/`GETS`/`PUT`/`DEL` y gestor en el Studio.
5. **F3 · Menú completo** ✅ (0.4).
6. **F4 · Extras** ✅ (1.0): fallas simuladas en vivo (leva desfasada, sin leva/cigüeñal, diente faltante, pulso falso, giro inverso, intermitente, ruido) y **cargador USB propio** con actualización desde el Studio.
7. **Siguiente:** Bluetooth (USART2 en PA2/PA15), placa propia.

## 4. Herramientas
- clang/LLVM (`--target=thumbv6m-none-eabi`), C sin HAL ni bibliotecas: `build.sh` compila en cualquier PC con LLVM. STM32CubeIDE no es necesario.
- Simulador en PC (`test/sim.cpp`) con EEPROM virtual para probar órdenes sin placa.
- Grabar con J-Link (*J-Flash Lite* o `JLink.exe` con `loadfile`). El chip ya está sin protección, así que grabar es seguro.
- **Nunca** volver a activar la protección de lectura durante el desarrollo.
