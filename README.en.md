<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/marca/trigger-lab-oscuro.png">
  <img src="docs/img/marca/trigger-lab-claro.png" alt="Trigger Lab" height="48">
</picture>

# Trigger Lab

[Español](README.md) · **English**

**Open-source firmware for the YC600 signal generator, its companion app Trigger Lab Studio, and a trigger library built by
everyone.** It turns the YC600 into a crank and cam simulator for ECU bench work, with real RPM controlled live, more than
200 patterns, simulated faults, bipolar ±12 V magnetic outputs, IGF for Toyota ECUs and updates over USB.

### 👉 [triggerlab.studio/en](https://triggerlab.studio/en/)

| Where | What you will find |
|---|---|
| [**Open the Studio**](https://triggerlab.studio/en/studio/) | Runs in the browser, nothing to install. Free account, no password |
| [**Community**](https://triggerlab.studio/en/#comunidad) | Triggers by make and engine, and the ECUs they were tested on |
| [**Convert a capture**](https://triggerlab.studio/en/#convertir) | From an oscilloscope photo or file to a trigger |
| [**Flash the YC600**](https://triggerlab.studio/en/flash) | Guide with photos and a Windows program |

Made by **Steven Godoy**.

> Independent community project. Not affiliated with the YC600 manufacturer. It does not include their software, firmware,
> manuals or patterns.

![YC600 screen running Trigger Lab](web/src/img/pantalla-en.png)

[![Trigger Lab Studio, Live test](web/src/img/studio-en.webp)](https://triggerlab.studio/en/)

---

## ⚠️ Read this before flashing

- **Flashing Trigger Lab erases the YC600 factory firmware, and there is no way back.** The chip ships with read protection
  (RDP level 1): its firmware **cannot be read or backed up**, and flashing requires removing that protection, which erases the
  flash. After that, the device only works with Trigger Lab (or with firmware supplied by the manufacturer).
- **The EEPROM patterns are not lost.** The 100 factory patterns stay intact, and Trigger Lab reads and runs them.
- **Only tested on the YC600 with the STM32F030C8T6 microcontroller.** Open the device and confirm the chip before flashing.
  Other board revisions may be wired differently.
- **Use at your own risk** (see [License](#license)). Test on a bench ECU first, not on a vehicle.

---

## What it does

**On the device (firmware 1.7)**
- **Real RPM** from 1 to 30,000, controlled with the buttons or live from the Studio.
- **More than 200 patterns:** the 100 factory ones, 111 slots for your own and the Trigger Lab library (60-2, 36-2, 36-1, 24-1,
  12-1, 4-1, with and without cam, Toyota 4A 4+1, Toyota NE24 + G1/G2/G4, Honda 24+4+1 and 16+4+1, Hall distributors…).
- **Bipolar ±12 V magnetic outputs** like the original device (or 0/12 V), isolated.
- **Hall outputs** with an amplitude set by the knob, **measured and shown on screen**.
- **Auxiliary signals on CH3 and CH6** when the pattern does not use them: **VSS** (km/h), **frequency or PWM** from 0.1 Hz to
  10 kHz, **flex fuel** sensor (ethanol and temperature) or a fixed level.
- **Simulated IGF on CH3** for Toyota ECUs with an igniter (IGT/IGF), which cut injection without it.
- **Cam phasing in degrees**, in 0.1° steps, live and with two separate cams: to line up a pattern, try a VVT or simulate a
  jumped chain. It can be locked into the pattern.
- **Live faults:** no cam, no crank, missing tooth, false pulse, reverse rotation, intermittent signal and noise.
- **Test modes:** steady RPM, ramp, sweep, unstable idle and cranking with compression.
- **Screen with live crank and cam waveforms** and the recognized wheel (for example `60-2 + cam 1`).
- **On-device menu in English and Spanish.** To switch: **OK → Ajustes → Idioma/Lang**. No PC needed to use it.
- **Updates over USB:** the J-Link is used only once.

**On the PC (Trigger Lab Studio)**
- **One button to connect.** It recognizes the device and reconnects by itself.
- **Live test:** RPM, test modes, cam phasing, faults and a virtual oscilloscope that follows the device.
- **Create patterns:** 6-channel editor, **wheel designer** (N-M plus cam pulses in degrees) and **capture from an oscilloscope
  image** or file: PicoScope (`.psdata`), Rigol, Siglent, Keysight, Tektronix, LeCroy, USB Autoscope (`.mwf`), MT Pro (`.mt4`),
  CSV or WAV.
- **Device tab:** update the firmware; see, open, save and delete the device patterns; test the outputs and back up the EEPROM.
- **On a phone** you can also browse the library and edit; connecting the device takes a computer.
- Compatible with the `.yc` files of the original program.

**Together ([triggerlab.studio](https://triggerlab.studio/en/))**
- **Community library:** sorted by make, engine and year, with no duplicates, and with the real ECUs each trigger was tested on.
- **Converter without AI:** it measures the edges of the capture in your browser. The image is not sent anywhere.
- **Requests:** if the trigger for an engine is missing, ask for it and whoever has it uploads it.
- It also opens from the Studio, under **Community** in the library.

---

## What you need

| To | You need |
|---|---|
| Flash the firmware (**once**) | A **J-Link** that supplies 3.3 V (V9 or compatible; it powers the board) and the **SEGGER J-Link Software** for Windows ([download](https://www.segger.com/downloads/jlink/)) |
| Use the device | A **12 to 24 V DC** supply |
| Use the Studio | A PC with **Google Chrome** or **Microsoft Edge** (they use the browser's USB) and the YC600 USB cable |

The YC600 uses a **CH340** USB chip. Windows 10 and 11 usually install the driver by themselves; if the device does not show up
as a COM port, install the CH340 driver from the chip manufacturer (WCH).

---

## 1. Flash the firmware (first time)

![Where it connects](web/src/img/grabar-placa-en.jpg)

1. Install the SEGGER software (see the table above) and download the flasher from
   [triggerlab.studio/en/flash](https://triggerlab.studio/en/flash). The firmware is inside.
2. Open the device and attach the four J-Link wires to the header marked `+` and `−`:

   | On the board | J-Link (20 pins) |
   |---|---|
   | 1 (square, `+`) | 1 · 3.3 V (V, VCC or 3V3) |
   | 2 · SWDIO | 7 · SWDIO |
   | 3 · SWCLK | 9 · SWCLK |
   | 4 (`−`) | 4 · GND |

   Go by the name: on the J-Link the signals may come in the opposite order (mirrored). If SWDIO and SWCLK are swapped nothing
   gets damaged, it just will not connect.
3. **Keep the 12 V supply disconnected** and connect the J-Link to the PC: the board runs on its 3.3 V. The YC600 USB cable is
   not needed yet; without the supply it does not turn the device on.
4. Open the flasher and click **Check connection**: that only reads, it does not flash. With all four steps in green, tick the box
   and click **Flash**.
5. When it finishes, remove the J-Link and turn the device on with its supply: the Trigger Lab logo should appear.

The full guide, with photos, is at [triggerlab.studio/en/flash](https://triggerlab.studio/en/flash). To use it offline, download
[`dist/First flash guide.html`](dist/First%20flash%20guide.html). From here on, updates are done over USB from the Studio.

> **Do not use J-Link Commander or J-Flash "by hand"** with the `STM32F030C8` profile: they erase a factory chip without asking.
> The flasher prevents that, and only removes the factory protection when you tick the box. Do not enable read protection
> ("Secure chip") either.

## 2. Connect the Studio

1. Open [triggerlab.studio/en/studio](https://triggerlab.studio/en/studio/) in **Chrome** or **Edge** and sign in with your email.
   To work offline, download [`dist/trigger-lab-studio-en.html`](dist/trigger-lab-studio-en.html) and open it from your computer:
   that copy does not ask for an account.
2. Turn the YC600 on with its supply and plug in the USB.
3. Click **Connect** (top right), choose **USB-SERIAL CH340** and accept.
4. If the Studio includes newer firmware, the green **Update to x.y** button appears: one click, and wait without unplugging.

Next time you open the Studio it connects by itself.

## 3. Connect the device to the ECU

| Channel | Type | Usual role | Output |
|---|---|---|---|
| **CH1** | Hall | Crank (CKP) | 0 V up to the knob amplitude (from 1.2 V to ~1 V below the supply; max. ~14 V) |
| **CH2** | Hall | Cam (CMP) | same |
| **CH3** | Hall | Cam 2, **IGF** or auxiliary signal | same |
| **CH4** | Magnetic (VR) | Crank (CKP) | ±12 V, isolated |
| **CH5** | Magnetic (VR) | Cam (CMP) | ±12 V, isolated |
| **CH6** | Magnetic (VR) | Cam 2 | ±12 V, isolated |

- Patterns send the same signal on the Hall and the magnetic output: the crank is on CH1 **and** CH4, the cam on CH2 **and** CH5.
  Use the one that matches the vehicle sensor.
- **Hall:** grounds are shared. Set the knob to the voltage the ECU expects (usually 5 V or 12 V). If the Hall LEDs do not light
  up, the knob is at its minimum.
- **Magnetic:** each output is isolated. Connect `+` and `−` to the two sensor pins of the ECU. If the ECU does not sync, try
  **Settings → Invert VR** (the same as swapping the sensor wires).
- The magnetic waveform is square (±12 V), not a sine. ECUs detect the zero crossing, so they sync all the same.

## 4. Everyday use

| Main screen | In the menus |
|---|---|
| ▲ ▼ RPM ±50 (hold: ±250) | ▲ ▼ move |
| ◀ ▶ previous or next pattern | ◀ ▶ change the value |
| **OK** opens the menu | **OK** choose or start |
| **STOP/ESC** run or stop | **ESC** back |

- **Pick a pattern:** search the library on the left of the Studio (for example “36-2” or “4A”) and click **Run** under *Live test*.
- **Save your own pattern on the device:** *Device → Save to the device*. It goes to “My patterns” (numbers 101 to 211) and works
  without the PC.
- **Create a pattern:** draw it in the **Editor**, type it in **Wheel** (for example 36-2 plus the cam pulses in degrees), or take it
  from an oscilloscope image or file with **Capture**.

### Speed (VSS) and other signals
1. Load a pattern that does not use CH3 (Hall) or CH6 (magnetic).
2. On the device, **OK → Aux outputs**; in the Studio, **Live test → Auxiliary signals**. Choose **VSS**.
3. Enter the km/h and the vehicle's **pulses per km** (2548 on many Japanese cars with 4 pulses).
4. Connect CH3 + or CH6 + to the ECU input, with a common ground. CH3 comes out at the **Hall knob** amplitude.

### IGF for Toyota ECUs
Toyota ECUs with an igniter (IGT/IGF), such as the 4A-FE one, **cut injection if they do not get IGF**.

1. With a multimeter on **CH3 +**, set the Hall knob to **5 V**.
2. Connect **CH3 +** to the ECU **IGF** pin, with a common ground. Do not confuse it with **IGT**!
3. Turn on **CH3 Hall: IGF** in the auxiliary signals, with 4 cylinders (or 6 or 8). Tested values: **phase 0°, width 30°**.

If the amplitude goes above 7 V, CH3 stays at 0 V to protect the ECU.

---

## Common problems

| Problem | Solution |
|---|---|
| “Connect” does nothing | Use **Chrome** or **Edge**. Firefox and Safari have no USB serial. |
| The port list is empty | The device must be **turned on with its supply**: the USB chip is powered by the device. Turn the YC600 on first and then plug in the USB. Check that the CH340 shows up in *Device Manager*. |
| It does not reconnect after turning the device off | The browser forgets the CH340 permission when it disappears. Click **Connect** once. |
| The Hall LEDs do not light up | The Hall amplitude knob is at its minimum. |
| The ECU does not react | Check the channel (Hall or magnetic), try **Invert VR**, confirm the pattern is the one for that engine and, on Toyota with IGT/IGF, turn on **IGF**. |
| The device stayed in “bootloader” | An update was cut short. Connect and click **Install firmware**. |

---

## Contributing

The code, its comments and the technical documents are in Spanish; issues and pull requests in English are welcome. How to build
and test everything is in the [Spanish README](README.md#para-desarrolladores) and in [CONTRIBUTING.md](CONTRIBUTING.md). The
English version is generated at build time from [`web/i18n/en.json`](web/i18n/en.json): to improve a text, change it there.

- **Triggers:** upload them at [triggerlab.studio](https://triggerlab.studio/en/#convertir), no programming needed.
- **Bugs and ideas:** open an [issue](https://github.com/sgodoy90/TriggerLab-/issues/new/choose).

## License

Made by **Steven Godoy**. Copyright (C) 2026 Steven Godoy and contributors.

**GPL-3.0 or later**, see [LICENSE](LICENSE). You may use, modify and distribute it; if you distribute a modified version, you must
share its code under the same license. The name, the logo and the author credit have separate rules ([MARCA.md](MARCA.md), in
Spanish). The software is provided "as is", without warranty.
