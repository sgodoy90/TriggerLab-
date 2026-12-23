# Protocolo USB y formato `.yc` del YC600

Documentado por ingeniería inversa del programa oficial (`YC600.exe`, .NET 4, clases `Form1` y `Form6`), con el único fin de que el equipo funcione con software abierto. Todo lo de aquí está implementado en [`src/core.js`](../src/core.js) y cubierto por [`tests/test_core.js`](../tests/test_core.js).

## 1. Puerto serie

| Parámetro | Valor |
|---|---|
| Chip USB | WCH CH340 (VID `0x1A86`) |
| Velocidad | 115 200 baudios, 8N1, sin control de flujo |
| DTR / RTS | **apagados**. El programa oficial los deja en falso. Si un navegador los enciende, el equipo puede no responder |

## 2. Tramas

Todas las tramas tienen la forma:

```
68  LL_H  LL_L  68  | cuerpo ... | CS  16
```

- `LL` (16 bits, big-endian) = largo del cuerpo contado **desde el byte 4** (es decir, todo lo que va entre el segundo `68` y `CS`).
- `CS` = suma de los bytes desde el índice 4 hasta el anterior a `CS`, módulo 256.
- `16` = fin de trama.

### 2.1 Saludo (PC → equipo)

```
68 00 05 68  00 00 00 01 01  02 16
```

Respuesta esperada: una trama con el byte 7 = `01`.

### 2.2 Guardar un patrón en una posición (PC → equipo)

```
68 LL_H LL_L 68  00 00 00 06  <datos>  CS 16
```

`<datos>`:

| Desplazamiento | Tamaño | Contenido |
|---|---|---|
| 0 | 1 | Posición en el menú del equipo (1–99) |
| 1 | 1 | `00` |
| 2 | 1 | N = cantidad de pasos (2–240) |
| 3 | 1 | `00` |
| 4 | 1 | Bytes de glifos chinos = cantidad de caracteres chinos × 32 (0 si no hay prefijo chino) |
| 5 | 1 | `00` |
| 6 | 1 | Largo del nombre ASCII (máx. 17) |
| 7 | 2 | Frecuencia inicial en Hz, big-endian (1–8000) |
| 9 | 2 | Segundo valor del archivo × 100, big-endian (siempre 1,25 → `00 7D`; significado sin confirmar) |
| 11 | N | Los N pasos (ver §3) |
| 11+N | 32 × k | Mapas de bits 16×16 de los k caracteres chinos (opcional; este proyecto no los usa) |
| … | L | Nombre en ASCII |

Respuesta: byte 7 = `06` y byte 8 = `01` (guardado) o `02` (rechazado).

Tiempos que usa el programa oficial: 500 ms para el saludo, 2000 ms para guardar, 3 reintentos y 400 ms entre reintentos. Para que los patrones nuevos aparezcan en el menú hay que apagar y encender el equipo.

**El programa oficial no usa órdenes para leer las posiciones, cambiar la frecuencia, arrancar ni detener**: solo las dos tramas de arriba. El firmware podría entender otras; la investigación está en [INVESTIGACION.md](INVESTIGACION.md).

## 3. Pasos y canales

Cada paso es un byte con un bit por canal. **El orden no es el obvio:**

| Canal | Conector | Bit | Valor |
|---|---|---|---|
| CH1 | Hall | 3 | 8 |
| CH2 | Hall | 4 | 16 |
| CH3 | Hall | 5 | 32 |
| CH4 | Magnético | 0 | 1 |
| CH5 | Magnético | 1 | 2 |
| CH6 | Magnético | 2 | 4 |

Confirmado en `Form1.save_chart_file` (pesos `[8,16,32,1,2,4]` para los canales 1–6) y en `Form1.chart_from_file`.

Un "pulso" completo es un paso alto seguido de un paso bajo. El equipo repite los N pasos en bucle. En los canales magnéticos, un paso alto produce el semiciclo positivo y el paso bajo que le sigue, el negativo. Varios pasos bajos seguidos dejan la salida en cero, que es como se forma el hueco de una rueda.

## 4. Archivo `.yc`

Texto UTF-8 **con BOM**, una sola línea terminada en `\r\n`, cinco secciones separadas por `|`:

```
N,p1,p2,…,pN | largo,prefijo_chino | largo,nombre | frecuencia,1.25 | b1,b2,b3,b4,b5,b6
```

Ejemplo (rueda 36-2 en 360°, CH1 + CH4):

```
﻿72,9,0,9,0,…,9,0,0,0,0,0|0,|4,36-2|10,1.25|True,True,True,True,True,True
```

- Los seis `True/False` son una marca de polaridad que el editor oficial usa solo para dibujar (la opción "Waveform flipping"). No se envían al equipo.
- El nombre del archivo que genera el programa oficial es `prefijo + nombre + .yc`.

## 5. Notación de ruedas

El programa oficial nombra las ruedas como "dientes reales + faltantes" (`58+2`). La notación habitual en el mundo del tuning es "posiciones − faltantes" (`60-2`). Es la misma rueda. Este proyecto usa `60-2`, y el buscador entiende las dos.

## 6. Pendiente de confirmar

- Qué significa exactamente la "frecuencia" en Hz (¿pasos por segundo?, ¿pares alto+bajo?). La pestaña **En vivo** tiene una calibración Hz ↔ RPM para medirlo una vez.
- El significado del valor fijo `1.25`.
- El ancho real de la pantalla del equipo para nombres largos.
