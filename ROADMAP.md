# Hoja de ruta

## 1.5 · Desfases angulares (hecho)
- Desfase en **grados** (positivo = leva adelantada), con pasos de 0,1° y sin cambiar el patrón.
- **Leva 1** (CH2/CH5) y **leva 2** (CH3/CH6) por separado, desde el equipo y desde el Studio.
- «**Fijar en el patrón**»: guarda el desfase con el patrón, en Mis patrones.
- Probado en el simulador. Falta confirmarlo con osciloscopio en el equipo real.

## 1.6 · Señales auxiliares en CH3 y CH6 (hecho)
- **VSS** en km/h y pulsos por km, **frecuencia y PWM libres**, **flex fuel**, **nivel fijo** y el **IGF**, en un mismo menú.
- Solo cuando el patrón cargado no usa ese canal.
- Probado en el simulador. Falta confirmarlo con osciloscopio en el equipo real, sobre todo el CH6 a frecuencias altas.

## 1.6.3 · El Studio en fase con el equipo (hecho)
- El equipo informa su posición exacta y su hora; el osciloscopio del Studio la sigue sin deriva y sin saltos.
- «**Calibrar con la PC**»: mide el error del reloj del equipo y corrige las RPM, sin osciloscopio.
- Las fallas, la inversión y la segunda leva se ven en la pantalla del equipo y en el Studio.
- Probado con el Studio real conectado al firmware simulado (`test/vivo/`). Falta repetirlo en el equipo real.

## 1.7 · El dibujo es el equipo (hecho)
- «Probar en vivo» nuevo: el dibujo del YC600 muestra la pantalla de verdad y sus botones manejan el equipo.
- Las seis salidas como pistas, con la onda quieta: se arrastra una leva para desfasarla y se hace clic en un diente para quitarlo.

## 1.7.2 · La comunidad (hecho)
- **triggerlab.studio**: biblioteca por marca y motor, convertidor de capturas, pedidos y cuentas gratis.
- Grabador para Windows, que quita la protección de fábrica solo con permiso. Probado en simulación; falta confirmarlo en equipos de fábrica.
- Capturas con ruido, colores parecidos y fotos de teléfono; el Studio entra en el teléfono.

## 1.7.3 · Dientes añadidos (hecho)
- Se reconocen las ruedas parejas con un diente de más (Honda K **12+1**, GM **6+1**) en capturas, en el Studio y en la pantalla del equipo.
- Cada canal se apaga y se prende, y una captura sale solo por la salida de su sensor.

## En español y en inglés (hecho)
- La web, la guía, el Studio, los correos y el grabador para Windows. Se arma sola al compilar, desde `web/i18n/en.json`.

## 1.8 · VVT y tolerancia
- VVT dinámico: barrido, saltos y curva por RPM.
- Prueba de tolerancia de sincronía: corre la leva de a 1° y anota el rango que acepta la ECU.
- Onda VR escalonada (+12 / 0 / −12 V).

## Con hardware adicional
- Entrada para **IGT** (IGF que responde a cada chispa y medición del avance real) y **OCV** (VVT en lazo cerrado).

## Pendientes
- El Studio no siempre vuelve a encontrar el YC600 después de apagarlo: revisar si Windows pierde el CH340.
- Ángulos de Honda 24+4+1 y Toyota NE24: confirmar con capturas de distribuidores reales.
- Más formatos de osciloscopio: Hantek, Owon, Micsig (hacen falta archivos de ejemplo).
