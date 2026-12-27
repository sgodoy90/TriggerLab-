# Aportar a Trigger Lab

Cualquiera puede proponer cambios. Nada entra solo: cada propuesta la revisa y la acepta Steven Godoy.

## ¿Solo quiere compartir un trigger?

No hace falta Git. Súbalo en [triggerlab.studio](https://triggerlab.studio/#convertir) y queda en la biblioteca con su nombre.

## ¿Encontró un error o tiene una idea?

Abra un [*issue*](https://github.com/sgodoy90/TriggerLab-/issues/new/choose). Para algo grande, cuéntelo ahí **antes** de
programarlo: así se acuerda cómo hacerlo y nadie trabaja de más.

## ¿Quiere programarlo?

1. Haga un *fork* del repositorio (botón **Fork** en GitHub).
2. Cree una rama con un nombre claro: `git checkout -b importar-hantek`.
3. Haga el cambio. Uno por *pull request*: es más fácil de revisar.
4. Corra las pruebas de abajo y agregue una para lo nuevo.
5. Abra el *pull request*. Diga qué cambia, cómo lo probó y en qué equipo o ECU.

| Parte | Dónde | Pruebas |
|---|---|---|
| Studio | `src/` | `node tests/test_core.js` y `python3 tests/test_ui.py` |
| Medición de capturas y formatos | `src/captura.js`, `src/formatos.js` | `cd web && npm install && node --test tests/trace.test.mjs` |
| Web y servidor | `web/` | `cd web && npm install && npm test` |
| Firmware | `firmware/yc600-open/trigger-lab/` | `test/test_phase.py`, `test/test_aux.py` y `test/test_boot.py` |

Los archivos de `dist/` los genera el proyecto: no los incluya en su propuesta.

## Lo que no se acepta

- Activar la protección de lectura del chip, o cualquier cosa que impida volver a grabarlo.
- Que el cargador se borre a sí mismo, o que se toquen los 100 patrones de fábrica sin que la persona lo pida.
- Firmware, programas, patrones o manuales del fabricante del YC600, ni de otras marcas.
- Grabaciones con datos de clientes, placas o números de chasis.
- Claves, contraseñas o servicios de seguimiento.
- Quitar el crédito del autor o cambiar el logo ([MARCA.md](MARCA.md)).

## Licencia de lo que aporta

Al enviar un *pull request* acepta que su aporte se publique bajo la GPL-3.0 o posterior con los términos de
[MARCA.md](MARCA.md), y confirma que es suyo o que puede compartirlo. Su nombre queda en el historial.

## Un fallo de seguridad

No abra un *issue* público: escriba a hola@triggerlab.studio.
