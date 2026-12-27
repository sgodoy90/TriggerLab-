<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/marca/trigger-lab-oscuro.png">
  <img src="docs/img/marca/trigger-lab-claro.png" alt="Trigger Lab" height="48">
</picture>

# Trigger Lab

**Firmware libre para el generador de señales YC600, su programa Trigger Lab Studio y una biblioteca de triggers hecha
entre todos.** Convierte el YC600 en un simulador de cigüeñal y leva para banco de ECU con RPM reales controladas en vivo,
más de 200 patrones, fallas simuladas, salidas magnéticas bipolares ±12 V, IGF para ECU Toyota y actualización por USB.

### 👉 [triggerlab.studio](https://triggerlab.studio)

| Dónde | Qué encuentra |
|---|---|
| [**Abrir el Studio**](https://triggerlab.studio/studio/) | Funciona en el navegador, no hay que instalar nada. Cuenta gratis, sin contraseña |
| [**Comunidad**](https://triggerlab.studio/#comunidad) | Triggers por marca y motor, y en qué ECU los probaron |
| [**Convertir una captura**](https://triggerlab.studio/#convertir) | De la foto o el archivo del osciloscopio a un trigger |
| [**Grabar el YC600**](https://triggerlab.studio/grabar) | Guía con fotos y programa para Windows |

Hecho por **Steven Godoy**.

> Proyecto comunitario e independiente. No está afiliado al fabricante del YC600 y no incluye su software,
> firmware, manuales ni patrones.

![Pantalla del YC600 con Trigger Lab](docs/img/pantalla-trigger-lab.png)

[![La web de Trigger Lab](docs/img/web.jpg)](https://triggerlab.studio)

| Trigger Lab Studio · Probar en vivo | Editor de patrones |
|---|---|
| ![En vivo](docs/img/en-vivo.png) | ![Editor](docs/img/editor.png) |

---

## ⚠️ Lea esto antes de grabar

- **Grabar Trigger Lab borra el firmware de fábrica del YC600 y no hay vuelta atrás.** El chip viene con
  protección de lectura (RDP nivel 1): su firmware **no se puede leer ni respaldar**, y para grabarlo
  hay que quitar esa protección, lo que borra la flash. Después de eso, el equipo solo funciona con Trigger Lab (o con un
  firmware que le entregue el fabricante).
- **Los patrones de la EEPROM no se pierden.** Los 100 patrones de fábrica quedan intactos y Trigger Lab los
  lee y los genera.
- **Solo está probado en el YC600 con microcontrolador STM32F030C8T6.** Abra el equipo y confirme el chip
  antes de grabar. Otras revisiones de la placa pueden tener otras conexiones.
- **Uso bajo su propia responsabilidad** (ver [Licencia](#licencia)). Pruebe primero en una ECU de banco, no
  en un vehículo.

---

## Qué hace

**En el equipo (firmware 1.7)**
- **RPM reales** de 1 a 30 000, controladas con los botones o en vivo desde el Studio.
- **Más de 200 patrones:** los 100 de fábrica, 111 lugares para patrones propios y la biblioteca Trigger Lab
  (60-2, 36-2, 36-1, 24-1, 12-1, 4-1, con y sin leva, Toyota 4A 4+1, Toyota NE24 + G1/G2/G4, Honda 24+4+1 y
  16+4+1, distribuidores Hall…).
- **Salidas magnéticas bipolares ±12 V** como el equipo original (o 0/12 V), aisladas.
- **Salidas Hall** con amplitud ajustable por la perilla, **medida y mostrada en pantalla**.
- **Señales auxiliares por CH3 y CH6**, cuando el patrón no los usa: **VSS** (km/h), **frecuencia o PWM** de 0,1 Hz a
  10 kHz, sensor **flex fuel** (etanol y temperatura) o un nivel fijo.
- **IGF simulado en CH3** para ECU Toyota con encendedor (IGT/IGF), que cortan la inyección sin él.
- **Desfase de levas en grados**, con pasos de 0,1°, en vivo y con dos levas por separado: para alinear un patrón,
  probar un VVT o simular una cadena saltada. Se puede fijar en el patrón.
- **Fallas en vivo:** sin leva, sin cigüeñal, diente faltante, pulso
  falso, giro inverso, señal intermitente y ruido.
- **Modos de prueba:** RPM fija, rampa, barrido, ralentí inestable y arranque con compresiones.
- **Pantalla con las ondas de cigüeñal y leva en vivo** y la rueda reconocida (por ejemplo `60-2 + leva 1`).
- **Menú propio en español e inglés.** No hace falta la PC para usarlo.
- **Actualización por USB:** el J-Link se usa una sola vez.

**En la PC (Trigger Lab Studio)**
- **Un botón para conectar.** Reconoce el equipo y se reconecta solo.
- **Probar en vivo:** RPM, modos de prueba, desfase de levas, fallas y un osciloscopio virtual que sigue al equipo.
- **Crear patrones:** editor de 6 canales, **diseñador de ruedas** (N-M más pulsos de leva en grados) y
  **captura desde una imagen** del osciloscopio o desde un archivo del osciloscopio: PicoScope
  (`.psdata`), Rigol, Siglent, Keysight, Tektronix, LeCroy, USB Autoscope (`.mwf`), MT Pro (`.mt4`), CSV o WAV.
- **Pestaña Equipo:** actualizar el firmware, ver, abrir, guardar y borrar los patrones del equipo, probar las
  salidas y respaldar la EEPROM.
- **En el teléfono** también se puede ver la biblioteca y editar; para conectar el equipo hace falta una computadora.
- Compatible con los archivos `.yc` del programa original.

**Entre todos ([triggerlab.studio](https://triggerlab.studio))**
- **Biblioteca de la comunidad:** ordenada por marca, motor y año, sin repetidos, y con las ECU reales donde se probó cada trigger.
- **Convertidor sin IA:** mide los flancos de la captura en el navegador. La imagen no se manda a ningún lado.
- **Pedidos:** si falta el trigger de un motor, se pide y quien lo tenga lo sube.
- También se abre desde el Studio, en la pestaña **Comunidad** de la biblioteca.

---

## Qué necesita

| Para | Necesita |
|---|---|
| Grabar el firmware (**una sola vez**) | Un **J-Link** que entregue 3,3 V (V9 o compatible; es el que alimenta la placa) y el programa **SEGGER J-Link Software** para Windows ([descarga](https://www.segger.com/downloads/jlink/)) |
| Usar el equipo | Fuente de **12 a 24 V DC** |
| Usar el Studio | PC con **Google Chrome** o **Microsoft Edge** (usan el USB del navegador) y el cable USB del YC600 |

El YC600 usa un chip USB **CH340**. Windows 10 y 11 suelen instalar el controlador solos; si el equipo no
aparece como puerto COM, instale el controlador CH340 del fabricante del chip (WCH).

---

## 1. Grabar el firmware (primera vez)

![Dónde se conecta](web/src/img/grabar-placa.jpg)

1. Instale el programa de SEGGER (ver la tabla de arriba) y baje el grabador desde
   [triggerlab.studio/grabar](https://triggerlab.studio/grabar). Trae el firmware adentro.
2. Abra el equipo y conecte los cuatro hilos del J-Link al conector marcado `+` y `−`:

   | En la placa | J-Link (20 pines) |
   |---|---|
   | 1 (cuadrada, `+`) | 1 · 3,3 V (V, VCC o 3V3) |
   | 2 · SWDIO | 7 · SWDIO |
   | 3 · SWCLK | 9 · SWCLK |
   | 4 (`−`) | 4 · GND |

   Guíese por el nombre: en el J-Link las señales pueden venir en el orden contrario (espejo). Si SWDIO y SWCLK quedan
   cambiados no se daña nada, solo no conecta.
3. **Deje la fuente de 12 V desconectada** y conecte el J-Link a la PC: la placa se alimenta de sus 3,3 V. El cable USB del
   YC600 no hace falta todavía; sin la fuente no enciende el equipo.
4. Abra el grabador y presione **Comprobar conexión**: solo lee, no graba. Con los cuatro pasos en verde, marque la
   casilla y presione **Grabar**.
5. Al terminar, quite el J-Link y encienda el equipo con su fuente: tiene que salir el logo de Trigger Lab.

La guía completa, con fotos, está en [triggerlab.studio/grabar](https://triggerlab.studio/grabar). Para usarla sin internet,
baje [`dist/Guia primera grabacion.html`](dist/Guia%20primera%20grabacion.html). Desde aquí, las actualizaciones se hacen por
USB desde el Studio.

> **No use J-Link Commander ni J-Flash "a mano"** con el perfil `STM32F030C8`: borran un chip de fábrica sin preguntar.
> El grabador lo evita, y solo quita la protección de fábrica cuando usted marca la casilla. Tampoco active la protección
> de lectura ("Secure chip"). Detalles en [`tools/jlink/LEAME.md`](tools/jlink/LEAME.md).

## 2. Conectar el Studio

1. Abra [triggerlab.studio/studio](https://triggerlab.studio/studio/) con **Chrome** o **Edge** y entre con su correo. Para
   trabajar sin internet, baje [`dist/trigger-lab-studio.html`](dist/trigger-lab-studio.html) y ábralo desde su computadora:
   esa copia no pide cuenta.
2. Encienda el YC600 con su fuente y conecte el USB.
3. Pulse **Conectar** (arriba a la derecha), elija el **USB-SERIAL CH340** y acepte.
4. Si el Studio trae un firmware más nuevo, aparece el botón verde **Actualizar a x.y**: un clic y espere sin
   desconectar.

La próxima vez que abra el Studio se conecta solo.

## 3. Conectar el equipo a la ECU

| Canal | Tipo | Uso habitual | Salida |
|---|---|---|---|
| **CH1** | Hall | Cigüeñal (CKP) | 0 V a la amplitud de la perilla (desde 1,2 V hasta ~1 V menos que la fuente; máx. ~14 V) |
| **CH2** | Hall | Leva (CMP) | igual |
| **CH3** | Hall | Leva 2, **IGF** o señal auxiliar | igual |
| **CH4** | Magnético (VR) | Cigüeñal (CKP) | ±12 V, aislada |
| **CH5** | Magnético (VR) | Leva (CMP) | ±12 V, aislada |
| **CH6** | Magnético (VR) | Leva 2 | ±12 V, aislada |

- Los patrones mandan la misma señal por la salida Hall y la magnética: el cigüeñal sale por CH1 **y** CH4, la
  leva por CH2 **y** CH5. Use la que corresponda al sensor del vehículo.
- **Hall:** las masas son comunes. Ajuste la perilla al voltaje que espera la ECU (normalmente 5 V o 12 V). Si
  los LED Hall no encienden, la perilla está al mínimo.
- **Magnético:** cada salida es aislada. Conecte `+` y `−` a las dos patas del sensor en la ECU. Si la ECU no
  sincroniza, pruebe **Ajustes → Invertir VR** (es como dar vuelta los cables del sensor).
- La onda magnética es cuadrada (±12 V), no senoidal. Las ECU detectan el cruce por cero, así que sincronizan
  igual.

## 4. Uso diario

### Botones del equipo

| Pantalla principal | En los menús |
|---|---|
| ▲ ▼ RPM ±50 (mantener: ±250) | ▲ ▼ moverse |
| ◀ ▶ patrón anterior o siguiente | ◀ ▶ cambiar el valor |
| **OK** abre el menú | **OK** elegir o iniciar |
| **STOP/ESC** generar o parar | **ESC** volver |

**Menú:** Patrones · Modo prueba · Fallas · Desfase · Auxiliares · Pantalla · Ajustes · Acerca de. El estado de cada opción se ve en
verde, y las fallas activas en rojo.

### Desde el Studio
- **Elegir un patrón:** búsquelo en la biblioteca de la izquierda (por ejemplo «36-2» o «4A») y pulse
  **Generar** en *Probar en vivo*.
- **Cambiar las RPM:** con el control o escribiendo el número. Si las cambia con los botones del equipo, el
  Studio las sigue.
- **Modos de prueba y fallas:** en *Probar en vivo*. Actúan al instante y también se ven en la pantalla del
  equipo.
- **Guardar un patrón propio en el equipo:** *Equipo → Guardar en el equipo*. Se guarda en «Mis patrones»
  (números 101 a 211) y queda disponible sin la PC.
- **Crear un patrón:**
  - **Editor:** dibuje los dientes con el mouse.
  - **Rueda:** escriba la rueda (por ejemplo 36-2) y los pulsos de leva en grados.
  - **Capturar:** abra o pegue (Ctrl+V) una captura del osciloscopio y encierre cada señal.

### Velocidad (VSS) y otras señales
1. Cargue un patrón que no use el CH3 (Hall) o el CH6 (magnético).
2. En el equipo, **OK → Auxiliares**; en el Studio, **Probar en vivo → Señales auxiliares**. Elija **VSS**.
3. Ponga los km/h y los **pulsos por km** del vehículo (2548 en muchos japoneses de 4 pulsos).
4. Conecte CH3 + o CH6 + a la entrada de la ECU, con masa común. El CH3 sale con la amplitud de la **perilla Hall**.

### IGF para ECU Toyota
Las ECU Toyota con encendedor (IGT/IGF), por ejemplo la del 4A-FE, **cortan la inyección si no reciben IGF**.

1. Con el multímetro en **CH3 +**, ajuste la perilla Hall a **5 V**. En el Studio, escriba ese valor en
   *Ajustes del equipo → Amplitud Hall → Corregir*.
2. Conecte **CH3 +** a la pata **IGF** de la ECU, con masa común. ¡No la confunda con **IGT**!
3. Active **Auxiliares → CH3 Hall: IGF**, con 4 cilindros (o 6 u 8). Valores probados: **fase 0°, ancho 30°**.

La pantalla muestra `IGF 5.0V` en verde. Si la amplitud pasa de 7 V, muestra `IGF ALTO` y el CH3 queda en 0 V
para proteger la ECU. Más detalles en el [LEAME del firmware](firmware/yc600-open/trigger-lab/LEAME.md#igf-simulado-ecu-toyota-con-igtigf).

## 5. Actualizar

Abra el Studio de [la web](https://triggerlab.studio/studio/), que siempre trae la última versión, conecte y pulse
**Actualizar a x.y**. La copia guardada en la computadora avisa cuando hay una más nueva. Sus patrones y ajustes se conservan. Si la actualización se corta, conecte otra vez y
repítala: el equipo se queda esperando en el cargador.

---

## Problemas frecuentes

| Problema | Solución |
|---|---|
| «Conectar» no hace nada | Use **Chrome** o **Edge**. Firefox y Safari no tienen USB serie. |
| La ventana para elegir el puerto sale vacía | El equipo tiene que estar **encendido con su fuente**: el chip USB se alimenta del equipo. Encienda primero el YC600 y después conecte el USB (o desconecte y vuelva a conectar el cable). Revise en el *Administrador de dispositivos* que aparezca el CH340. |
| Después de apagar el equipo no se reconecta solo | El navegador olvida el permiso del CH340 cuando desaparece. Pulse **Conectar** una vez. |
| Los LED Hall no encienden | La perilla de amplitud Hall está al mínimo. |
| La ECU no reacciona | Revise el canal (Hall o magnético), pruebe **Invertir VR**, confirme que el patrón es el de ese motor y, en Toyota con IGT/IGF, active el **IGF**. |
| El equipo quedó en «cargador» | Una actualización se cortó. Conecte y pulse **Instalar firmware**. |

---

## Para desarrolladores

```
src/index.html    interfaz del Studio (plantilla)
src/core.js       formato .yc, trama USB, generador, detección de ruedas
src/app.js        interfaz: biblioteca, editor, captura, rueda, en vivo, equipo
firmware/yc600-open/trigger-lab/   firmware del YC600 (C, STM32F030) y su cargador USB
web/              sitio web: portada, convertidor (mide sin IA) y comunidad (ver web/README.md)
patrones/         patrones .yc de la biblioteca (se compilan dentro del firmware)
docs/             PROTOCOLO.md (USB y .yc), FIRMWARE.md, HARDWARE.md, INVESTIGACION.md
tests/            pruebas del núcleo (Node) y de la interfaz (Chrome headless)
```

```bash
python3 tools/build.py                       # arma dist/trigger-lab-studio.html
sh firmware/yc600-open/trigger-lab/build.sh  # compila el firmware (clang, thumbv6m)
python3 tools/mkfirmware.py                  # arma el .hex completo y lo incluye en el Studio
python3 tools/mkgrabador.py                  # arma el grabador para Windows (pip install ziglang pillow)
sh tools/grabador/prueba/correr.sh           # lo prueba en Wine contra un J-Link simulado
node tests/test_core.js                      # pruebas del núcleo
python3 tests/test_ui.py                     # pruebas de interfaz (playwright y Chrome)
```

El firmware se prueba sin hardware con el simulador de `firmware/yc600-open/trigger-lab/test/`
(`sim.cpp`, `test_phase.py`, `test_aux.py`, `test_boot.py`).

## Hoja de ruta

Lo que viene (VVT dinámico, prueba de tolerancia, entrada IGT) está en [ROADMAP.md](ROADMAP.md).

## Cómo contribuir

El programa también es de la comunidad: funciones nuevas, correcciones, traducciones y formatos de osciloscopio entran por
*pull request*. Cómo hacerlo, paso a paso, en [CONTRIBUTING.md](CONTRIBUTING.md).

- **Triggers:** se suben en [triggerlab.studio](https://triggerlab.studio/#convertir), sin saber de programación.
- **Errores e ideas:** abra un [*issue*](https://github.com/sgodoy90/TriggerLab-/issues/new/choose).

## Licencia

Hecho por **Steven Godoy**. Copyright (C) 2026 Steven Godoy y quienes aportan.

**GPL-3.0 o posterior**, ver [LICENSE](LICENSE). Puede usarlo, modificarlo y distribuirlo; si distribuye una versión
modificada, tiene que compartir su código bajo la misma licencia. El nombre, el logo y el crédito del autor
tienen reglas aparte ([MARCA.md](MARCA.md)). El software se entrega «tal cual», sin garantías. Este repositorio no incluye
software, firmware, controladores, manuales ni patrones del fabricante del YC600.

---

## English (short)

**Trigger Lab** is open-source replacement firmware for the YC600 crank/cam signal generator (STM32F030C8T6),
plus **Trigger Lab Studio**, a web app (Chrome/Edge, Web Serial), and a community trigger library at
[triggerlab.studio](https://triggerlab.studio). Made by Steven Godoy. Features: real RPM controlled
live, 200+ patterns (factory, user and built-in library), bipolar ±12 V VR outputs, measured Hall amplitude,
simulated Toyota IGF on CH3, live fault injection, test modes (ramp, sweep, unstable idle, cranking), a
bilingual on-device menu (Spanish/English) and USB firmware updates.

**Warning:** flashing Trigger Lab permanently erases the factory firmware (the chip is read-protected and
cannot be backed up). The pattern EEPROM is preserved. Flash once with a J-Link using
the Windows flasher from [triggerlab.studio/grabar](https://triggerlab.studio/grabar) (the J-Link powers the board, keep the
12 V supply unplugged), then open [the Studio](https://triggerlab.studio/studio/) and click **Conectar**. Not affiliated with the YC600
manufacturer. GPL-3.0-or-later.
