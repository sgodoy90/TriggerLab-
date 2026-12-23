# Generador en tiempo real "Studio Live" (Arduino)

El YC600 solo acepta patrones guardados: su protocolo USB no tiene órdenes para cambiar la RPM, arrancar ni detener (ver [PROTOCOLO.md](PROTOCOLO.md)). Para controlar todo desde la pantalla (RPM, barridos, patrón cambiando al instante) este proyecto incluye un firmware abierto para Arduino.

> ⚠️ **Estado:** el firmware compila y se probó en simulación (órdenes, cálculo del temporizador y salidas). Todavía no se ha medido en una placa real. Antes de conectarlo a una ECU, verifique las salidas con un osciloscopio.

## Qué se necesita

- Arduino Nano o Uno (ATmega328P a 16 MHz). Los clones con CH340 funcionan igual.
- Arduino IDE para cargar [`firmware/studio-live/studio-live.ino`](../firmware/studio-live/studio-live.ino). No usa librerías externas.
- Chrome o Edge para la pestaña **En vivo** de YC600 Studio.

## Pines

| Canal en el Studio | Pin Arduino | Uso típico |
|---|---|---|
| CH1 | D2 | Cigüeñal (Hall) |
| CH2 | D3 | Leva (Hall) |
| CH3 | D4 | Leva 2 (Hall) |
| CH4 | D5 | Cigüeñal (magnético) |
| CH5 | D6 | Leva (magnético) |
| CH6 | D7 | Leva 2 (magnético) |
| — | GND | Masa común con la ECU |

Los seis canales salen del mismo puerto del microcontrolador y cambian **en el mismo instante**, así que la relación cigüeñal/leva es exacta.

## Conexión a la ECU

Las salidas del Arduino son 0–5 V y no tienen protección. **No las conecte directo a una entrada que tenga pull-up a 12 V.**

**Entradas Hall u ópticas** (el sensor real es de colector abierto y la ECU pone el pull-up):

```
Dx ──[1 kΩ]──B  NPN (2N2222 / BC547)
                C ──────────── señal de la ECU
                E ──── GND (común con la ECU)
```

El transistor invierte la señal: cuando el pin está alto, la línea de la ECU queda baja. Si la ECU necesita la polaridad contraria, use el botón ⇅ (invertir) del canal en el editor.

**Entradas magnéticas (VR):** muchas ECU aceptan una onda cuadrada de 0–5 V acoplada en alterna:

```
Dx ──[1 kΩ]──||── VR+ de la ECU       (capacitor de 1 µF, no polarizado)
GND ─────────────── VR− de la ECU
```

Es una aproximación: algunas ECU necesitan más amplitud o una forma senoidal. Para esos casos, el YC600 sigue siendo la mejor opción en los canales magnéticos.

## Protocolo (texto, 115 200 baudios)

| Orden | Efecto |
|---|---|
| `?` | Responde `STUDIO-LIVE 1 n=… cycle=… rpm=… run=…` |
| `P <ciclo> <n> <hex>` | Carga un patrón: ciclo 360 o 720, n pasos, 2 dígitos hex por paso (bit0 = CH1 … bit5 = CH6) |
| `R <rpm>` | Cambia la RPM al instante (0–20 000) |
| `G` / `S` | Generar / detener |

Ojo: en este protocolo los bits van en orden de canal. No es el orden del YC600; el Studio hace la conversión.

Límite: 100 000 pasos por segundo. Por ejemplo, 60-2 en 720° (240 pasos) llega a 50 000 rpm, de sobra.
