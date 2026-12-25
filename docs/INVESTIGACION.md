# Control en vivo del YC600: plan de investigación

**Objetivo:** cambiar la RPM, arrancar y detener el YC600 desde el Studio, sin usar los botones del equipo.

**Punto de partida:** el programa oficial solo usa dos órdenes USB, saludo (`01`) y guardar (`06`); ver [PROTOCOLO.md](PROTOCOLO.md). No existe una orden pública para la frecuencia. Hay cuatro caminos, de menor a mayor esfuerzo. Los pasos 1 a 3 se hacen desde la pestaña **Laboratorio** del Studio, y cada uno deja un informe para compartir.

## Hardware confirmado (fotos y mediciones de la placa)

| Ref. | Componente | Función |
|---|---|---|
| U6 | **STM32F030C8T6** (LQFP48, Cortex-M0 48 MHz, 64 KB flash, 8 KB RAM) | Microcontrolador principal |
| U4 | **CH340N** (SOP-8) | USB-C ↔ serie. Solo tiene RTS (no DTR). Sale al STM32 por R30/R31 (10 kΩ) |
| U5 | **AT24C512C** (marca "ATMLH540 / 2FC…", 64 KB, I²C) | Memoria de los 99 patrones |
| J2 | Conector 1×4 junto a U5: "+" = 3 V … GND | **I²C de la EEPROM** (3 V, SDA, SCL, GND): por confirmar el orden de SDA/SCL |
| sin ref. | Conector 1×4 abajo del STM32, marcado "+" y "−", pistas directas al micro | **SWD del STM32** (confirmado): 1 `+` 3,3 V · 2 SWDIO (pata 34) · 3 SWCLK (pata 37) · 4 `−` GND. Paso 2,54 mm. Con el J-Link V9 la placa se alimenta por aquí; el USB sin la fuente no la enciende |
| P1–P12 | Optoacopladores UMW 817C (PC817) | Aislamiento de las salidas |
| FPC1 | Conector flexible | Pantalla LCD |
| U1 | CJT1117B-3.3 | Regulador de 3,3 V |
| Q1–Q3 | Transistores SOT-23 | Por identificar |

Para contar las patas del STM32 en esta placa (texto "STM32F" derecho): el circulito queda abajo a la izquierda; abajo 1–12 (izq.→der.), derecha 13–24 (abajo→arriba), arriba 25–36 (der.→izq.), izquierda 37–48 (arriba→abajo).

Patas útiles del STM32F030C8 (LQFP48): **7** NRST · **30** PA9 (USART1 TX) · **31** PA10 (USART1 RX) · **34** PA13 = SWDIO · **37** PA14 = SWCLK · **44** BOOT0 · **47** VSS · **48** VDD.

Para confirmar que J2 es el SWD: con el equipo **desconectado**, mida continuidad entre cada pin de J2 y las patas 34 (SWDIO) y 37 (SWCLK) del micro.

## Pista importante

Si el puerto se abre con DTR/RTS **encendidos** (como hace Chrome por defecto), el equipo **no responde**; con DTR/RTS apagados funciona. Eso es típico de un circuito de arranque automático en el que esas líneas manejan el RESET y el pin BOOT0 del microcontrolador, como en los STM32/GD32. Si se confirma, el chip se puede identificar y su firmware se podría respaldar y reemplazar **por el mismo cable USB**.

## ⚠️ Incidente: firmware original borrado por J-Link

El YC600 de fábrica tiene el STM32 en **RDP nivel 1** (lectura protegida). Al conectar con J-Link Commander
en modo script y perfil `STM32F030C8`, el J-Link **desbloqueó el chip sin preguntar**, lo que borra toda
la flash. El firmware original **no se puede respaldar** (por la protección) y, una vez desbloqueado, se
pierde. La EEPROM de patrones (U5) no se toca. Ver `tools/jlink/LEAME.md`.

**Conclusión para la comunidad:** no intente leer el firmware de un YC600 que quiera seguir usando. El
camino es el firmware abierto, desarrollado en un equipo dedicado.

## 1. Identificar el microcontrolador · sin riesgo

*Laboratorio → Identificar chip.* Prueba 9 combinaciones de DTR/RTS para arrancar el cargador de fábrica de STM32/GD32/AT32 y solo pide datos de lectura: modelo (PID), versión y si la memoria se puede leer. No envía órdenes de borrado ni de escritura; hay una prueba automática que lo verifica.

- **Si la lectura está permitida:** aparece **Respaldar firmware original (.bin)**. Con ese respaldo, cualquier experimento posterior es reversible.
- **Si la lectura está bloqueada:** el chip se puede reprogramar igual, pero el firmware original se pierde para siempre. No lo haga sin una segunda unidad.
- **Si no responde:** DTR/RTS no están conectados a BOOT0/RESET en esta placa. Hay dos formas de entrar igual:
  - **BOOT0 a mano:** busque la resistencia que va de la pata 44 (BOOT0) a masa. Con el equipo apagado, conecte la pata 44 a 3,3 V a través de **10 kΩ**, encienda y repita "Identificar chip" (si el CH340 está en PA9/PA10, que es lo esperable). Quite la resistencia al terminar.
  - **SWD con un ST-Link** (unos USD 3–10) en J2: STM32CubeProgrammer se conecta y muestra el nivel de protección (RDP). **Solo lea; no cambie RDP**: pasar de nivel 1 a 0 borra toda la flash.

## 2. Recarga en caliente · bajo riesgo

*Laboratorio → Recarga en caliente.* Con el equipo generando, se reenvía el mismo patrón a la misma posición con otra frecuencia.

- **Si la salida cambia en vivo:** ya hay control de RPM. Se agrega un modo "RPM en vivo" que reenvía el patrón cada vez que mueve el control. Se escribe en flash, así que conviene limitarlo a unas pocas veces por segundo.
- **Si se detiene o reinicia:** sirve para "cambiar y volver a arrancar", pero no para barridos.
- **Si no cambia:** el equipo carga el patrón en memoria al arrancar; se descarta este camino.

**Resultado medido (dic. 2026):** el equipo confirma el guardado y lo escribe en la EEPROM, pero **el cambio solo se aplica al reiniciar**. Si se envían dos frecuencias seguidas, queda la última. Con el firmware original no hay control en tiempo real; sirve para ahorrar botones. Además, **si una posición tiene un ajuste guardado en el equipo (OK tres veces), ese ajuste tiene prioridad** sobre la frecuencia del patrón enviado: la posición sigue mostrando su frecuencia guardada aunque se reenvíe el patrón. Las posiciones sin ajuste guardado toman la frecuencia del patrón al reiniciar. *Conclusión:* el firmware original lee la EEPROM solo al arrancar; **el control en tiempo real requiere modificar el firmware o uno propio**. La pestaña **En vivo** tiene un botón para mandar la RPM elegida a una posición.

## 3. Órdenes ocultas · con riesgo

*Laboratorio → Buscar órdenes ocultas.* Envía las órdenes `00`–`3F` una por una y anota las respuestas. Cada 6 órdenes comprueba que el equipo siga respondiendo, y si deja de hacerlo, se detiene y avisa en cuál fue.

- Riesgo: una orden desconocida podría borrar los patrones guardados (se vuelven a enviar desde el Studio) o dejar el equipo en un modo raro hasta apagarlo.
- Si aparece una orden que responde, se estudia qué datos acepta.

## 4. Caminos con hardware

**A. Pulsar los botones electrónicamente (funciona seguro, cualquier firmware).**
Un Arduino con optoacopladores (PC817) soldados en paralelo a los pulsadores ◀ ▶ OK STOP. El Studio calcula cuántas pulsaciones hacen falta para llegar a la RPM pedida y las "presiona". No desgasta los botones ni depende del protocolo. Hay que abrir el equipo y soldar 5 cables.

**B. Firmware abierto para el YC600 (STM32F030C8).**
El micro es barato, bien documentado y se programa por SWD o por su cargador serie, así que es viable. Antes hay que:
1. Respaldar el original (si RDP = 0) o asumir que se pierde (si RDP = 1). Lo ideal es desarrollar en una **segunda unidad**.
2. Mapear qué patas del micro van a cada salida, al amplificador magnético, al LCD (FPC1), a los botones y a U5. Se hace midiendo continuidad y con fotos de ambos lados de la placa.
3. Escribir el firmware: generación por temporizador y DMA, LCD, botones, almacenamiento en U5, y **un protocolo USB nuevo con órdenes en vivo** (RPM, arrancar/detener, barrido, cargar patrón a RAM sin gastar la memoria).

Es el camino más "pro" y el más largo.

**C. Generador abierto (ya disponible).**
El Arduino "Studio Live" ([HARDWARE.md](HARDWARE.md)) ya hace control en vivo para entradas Hall, y para entradas magnéticas con un acople sencillo.

## Qué compartir

Abra un *issue* con:
1. El informe del Laboratorio (botón **copiar**).
2. Fotos de la placa, si abrió el equipo.
3. Lo que observó en la prueba de recarga en caliente.

**No suba el archivo `.bin` del firmware original**: es del fabricante. Guárdelo como respaldo propio.
