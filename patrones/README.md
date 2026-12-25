# Patrones

Archivos `.yc` listos para el YC600 (o para abrir en el Studio). Los de la carpeta raíz se generan desde la biblioteca estándar de `src/core.js`.

Para aportar el patrón de un vehículo, póngalo en `vehiculos/` con un nombre como `Toyota_Corolla_1995_4A-FE.yc` y agregue una fila a la tabla de abajo.

| Archivo | Descripción | Pasos | Ciclo |
|---|---|---|---|
| 60-2.yc | Rueda 60-2 (Bosch y muchos europeos/asiáticos) | 120 | 360° |
| 60-1.yc | Rueda 60-1 | 120 | 360° |
| 36-2.yc | Rueda 36-2 (Toyota, Mitsubishi y otros) | 72 | 360° |
| 36-1.yc | Rueda 36-1 (Ford, Mazda y otros) | 72 | 360° |
| 24-1.yc | Rueda 24-1 | 48 | 360° |
| 24-2.yc | Rueda 24-2 | 48 | 360° |
| 12-1.yc | Rueda 12-1 | 24 | 360° |
| 4-1.yc | Rueda 4-1 | 8 | 360° |
| 60-2 + LEVA 1.yc | 60-2 + leva de 1 pulso | 240 | 720° |
| 36-2 + LEVA 1.yc | 36-2 + leva de 1 pulso | 144 | 720° |
| 36-1 + LEVA 1.yc | 36-1 + leva de 1 pulso | 144 | 720° |
| 24-1 + LEVA 1.yc | 24-1 + leva de 1 pulso | 96 | 720° |
| 12-1 + LEVA 1.yc | 12-1 + leva de 1 pulso | 48 | 720° |
| 36-2 + LEVA 3.yc | 36-2 + leva de 3 dientes | 144 | 720° |
| TOYOTA 4A-FE.yc | Toyota 4A-FE / 5A-FE / 7A-FE (NE 24 + G 1) | 96 | 720° |
| TOYOTA 4A-GE 16V.yc | Toyota 4A-GE 16V (NE 24 + G 1) | 96 | 720° |
| TOYOTA NE24 G1 G2.yc | Toyota NE 24 + G1 + G2 (G2 a 360° de G1) | 96 | 720° |
| DIST HALL 4.yc | Distribuidor Hall de 4 ventanas (4 cil.) | 8 | 720° |
| DIST HALL 4+1.yc | Distribuidor Hall 4 ventanas + 1 de referencia | 24 | 720° |

## Vehículos (aportes de la comunidad)

| Archivo | Vehículo | Motor | Sensores | Verificado por |
|---|---|---|---|---|
| HYUNDAI 1.6 GDI.yc | Hyundai Veloster 2013; Kia / Hyundai Soul (AM) 2008–2014 | G4FD 1.6 GDI | Cigüeñal 60-2 inductivo (CH4), leva de admisión Hall (CH2) y de escape Hall (CH3) | Medido sobre registros de PicoScope de [Rotkee](https://rotkee.com/en/waveform-library). **Probado en una ECU real**: da RPM y no marca códigos de leva, con la polaridad predeterminada |
| HONDA R20A3.yc | Honda Accord 8 | R20A3 | Cigüeñal 60-2 con un diente ancho dentro del hueco (CH1) y leva de 3 pulsos (CH2) | Medido de una grabación de MT Pro. Sin probar en una ECU |
| CHANGAN JL486ZQ2.yc | Changan CS75 1.8 (2013 en adelante) | JL486ZQ2 | Cigüeñal 60-2 inductivo (CH4) y leva Hall de 4 ventanas (CH2) | Medido de una grabación de USB Autoscope compartida por Сергей71. Sin probar en una ECU |
