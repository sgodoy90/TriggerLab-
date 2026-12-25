# ⚠️ No use J-Link Commander con `device STM32…` sobre un YC600 original

**Incidente (dic. 2026):** un script de este repositorio conectaba con
`JLink.exe -CommandFile` y `device STM32F030C8`. Al detectar la protección de lectura (RDP nivel 1),
el J-Link **desbloqueó el chip automáticamente, sin mostrar ningún diálogo**:

```
Active read protection detected.
Device will be unsecured now.
Device unlocked successfully.
```

En los STM32, pasar de RDP nivel 1 a nivel 0 hace un **borrado completo de la flash**. El firmware
original del YC600 se perdió. El YC600 de fábrica viene con RDP nivel 1, así que **su firmware no se puede
leer ni respaldar**.

Por eso estos scripts se retiraron. Los `.bat` que quedan solo muestran este aviso.

## Si solo quiere saber el nivel de protección
- Use **STM32CubeProgrammer + ST-Link**, pestaña **OB**: muestra el RDP y **no cambia nada** salvo que usted
  pulse *Apply*. Nunca pase de BB a AA.
- No use herramientas que "conecten" con un perfil de STM32 en modo automático sin confirmar antes que no
  desbloquean.

## Para grabar Trigger Lab en un equipo de fábrica
Use `dist/Trigger Lab Grabador.exe` (código en `tools/grabador/`). Conecta con `yc600-swd.JLinkScript`, así el J-Link no
desbloquea nada por su cuenta. La protección se quita solo si la persona marca la casilla, escribiendo las opciones del
chip como indica el manual RM0360; el único valor que escribe es `0xAA` (sin protección).

## Equipos ya desbloqueados
El chip queda vacío y sin protección, y la placa y la EEPROM de patrones quedan intactas. Para volver a
usar el equipo hay que cargar un firmware: el del fabricante (si lo entrega) o el firmware abierto de
este proyecto (en desarrollo, ver `docs/INVESTIGACION.md`).
