<img src="docs/img/marca/trigger-lab-claro.png" alt="Trigger Lab" height="48">

# Trigger Lab Studio

**Firmware propio para el generador de señales YC600 y su programa de PC: patrones de cigüeñal y leva, RPM en vivo, salidas VR bipolares ±12 V, IGF simulado para ECU Toyota, fallas, modos de prueba y actualización por USB.**
Un solo archivo HTML, sin instalar nada, en español.

> Proyecto comunitario e independiente. No está afiliado al fabricante del YC600. Es compatible con sus archivos `.yc` y con su protocolo USB.

![Editor](docs/img/editor.png)

**Pantalla del YC600 con firmware Trigger Lab** (capturada del simulador): rueda calculada de la señal y ondas de cigüeñal y leva en vivo.

![Pantalla Trigger Lab](docs/img/pantalla-trigger-lab.png)

Menú propio del equipo: patrones con vista previa, modos de prueba y ajustes, sin necesidad de PC.

![Menú](docs/img/menu-trigger-lab.png)

| En vivo | Captura desde imagen |
|---|---|
| ![En vivo](docs/img/en-vivo.png) | ![Captura](docs/img/captura.png) |

## Qué hace

- **Biblioteca estándar** con los nombres que usa todo el mundo: 60-2, 60-1, 36-2, 36-1, 24-1, 24-2, 12-1, 4-1, con y sin leva, Toyota 4A 4+1 (distribuidor NE 4 + G 1, probado con la ECU 89661-02170), Toyota NE24 + G1/G2/G4, Honda 24+4+1 y 16+4+1 (CKP + TDC + CYP) y distribuidores Hall.
- **Editor de 6 canales:** haga clic o arrastre para dibujar. Muestra grados por paso y detecta sola la rueda ("rueda 36-2").
- **Capturar desde imagen o grabación:** abra o pegue (Ctrl+V) una captura del osciloscopio o un diagrama, o un CSV/WAV exportado. Encierre cada señal y la app reconstruye el patrón: iguala los dientes del cigüeñal y deja la leva en su ángulo.
- **Generador:** arme ruedas N-M y pulsos de leva escribiendo grados.
- **Simular fallas:** leva desfasada (cadena saltada, VVT), diente roto o pulso falso, para ver cómo reacciona la ECU.
- **En vivo:** osciloscopio virtual animado con control de RPM, barridos y la frecuencia en Hz que hay que poner en el YC600, con calibración.
- **Generador Arduino "Studio Live":** un Nano de USD 5 genera el patrón y obedece la RPM desde la pantalla al instante ([HARDWARE.md](docs/HARDWARE.md)).
- **Firmware Trigger Lab 1.4 para el YC600** ([LEAME](firmware/yc600-open/trigger-lab/LEAME.md)): RPM reales en vivo, más de 200 patrones (fábrica, propios y biblioteca), modos de prueba, **fallas simuladas** en vivo, menú propio en español e inglés con ondas en pantalla y **actualización por USB desde el Studio** (el J-Link se usa una sola vez).
  - **Salidas magnéticas bipolares ±12 V** como el equipo original (también 0/12 V).
  - **Amplitud Hall medida** y mostrada en pantalla.
  - **IGF simulado en CH3** para ECU Toyota con encendedor (IGT/IGF): un pulso por cilindro con fase y ancho ajustables, y protección si la amplitud pasa de 7 V.
- **Pestaña Equipo:** actualizar el firmware, ver/abrir/guardar/borrar los patrones del equipo, respaldar la EEPROM y mapear patas.
- **Laboratorio:** identifica el microcontrolador del YC600, respalda su firmware si el chip lo permite, prueba la recarga en caliente y busca órdenes ocultas, todo con informe para compartir. Es el camino hacia el control de RPM en vivo del propio YC600 ([INVESTIGACION.md](docs/INVESTIGACION.md)).
- **Guardar en el YC600 por USB** desde el navegador (Chrome/Edge): pestaña Equipo, a cualquier posición. Los `.yc` también funcionan en el programa original.

## Primeros pasos con el firmware Trigger Lab

1. **Una sola vez:** con el YC600 alimentado **solo por USB** y el J-Link en el conector 1×4, doble clic en
   [`GRABAR-CON-JLINK.bat`](firmware/yc600-open/trigger-lab/GRABAR-CON-JLINK.bat) (graba `trigger-lab-completo.hex`).
2. Abra `trigger-lab-studio.html` en Chrome/Edge y presione **Conectar** (arriba a la derecha). El Studio reconoce solo
   el equipo (Trigger Lab, cargador, firmware de fábrica o Arduino) y la próxima vez se conecta solo al abrirlo.
3. Si el Studio trae un firmware más nuevo, aparece el botón verde **Actualizar a x.y** al lado: un clic y listo.
4. **Probar en vivo**: RPM, modos de prueba y fallas. **Equipo**: patrones guardados, prueba de salidas y respaldo.
   Las herramientas de diagnóstico (mapa de patas, terminal, Laboratorio) están en *Mostrar herramientas avanzadas*.

## Uso rápido (firmware de fábrica)

1. Descargue [`dist/trigger-lab-studio.html`](dist/trigger-lab-studio.html) y ábralo con **Chrome** o **Edge** (para el USB).
2. Elija un patrón de la biblioteca o capture uno.
3. *Conectar* → pestaña **Equipo** → *Guardar en el equipo* → elija la posición. Con el firmware de fábrica, apague y encienda el equipo para que lo tome.

¿Tiene los patrones del programa original? Use **Abrir carpeta…** sobre la carpeta del YC600 y se cargan en la biblioteca (el prefijo chino se quita).

## Notación de ruedas

`60-2` = 60 posiciones, 2 dientes faltantes (58 dientes reales). El programa original del YC600 escribe la misma rueda como `58+2`. **`58-2` sería otra rueda** (56 dientes) y suele ser una confusión. El buscador entiende las dos notaciones.

## Desarrollo

```
src/index.html   interfaz (plantilla)
src/core.js      formato .yc, trama USB, generador, cuantizador, detección de ruedas
src/app.js       interfaz: biblioteca, editor, captura, generador, en vivo, envío
firmware/        Arduino "Studio Live" y firmware abierto para el YC600 (yc600-open/trigger-lab = el principal)
docs/            PROTOCOLO.md (USB y .yc), HARDWARE.md, INVESTIGACION.md, FIRMWARE.md
tests/           pruebas del núcleo (Node) y de la interfaz (Chrome headless)
```

```bash
python3 tools/build.py          # genera dist/trigger-lab-studio.html
node tests/test_core.js         # pruebas del núcleo
python3 tests/test_ui.py        # pruebas de interfaz (requiere playwright y Chrome)
```

## Cómo contribuir

- **Patrones de vehículos:** capture la señal real del vehículo, guárdela como `.yc` y abra un *pull request* en `patrones/` indicando marca, modelo, año, motor, tipo de sensor y quién lo verificó.
- **Formatos de osciloscopio:** se buscan ejemplos de exportaciones (Hantek, Owon, Micsig, PicoScope `.mat`, ZIP de Rotkee) para sumarlos al importador.

## Licencia

MIT, ver [LICENSE](LICENSE). Este repositorio no incluye software, controladores, manuales, fuentes ni patrones del fabricante.

---

**English (short):** Open-source, single-file web editor for crank/cam trigger patterns. It works with the YC600 signal generator (`.yc` files and its USB protocol, documented in [docs/PROTOCOLO.md](docs/PROTOCOLO.md)) and with an Arduino-based real-time stimulator. It can rebuild patterns from oscilloscope screenshots or CSV/WAV recordings.
