# Web de Trigger Lab

Portada, **convertidor** (imagen, archivo de osciloscopio o WAV → trigger), **comunidad**, guía de la primera grabación y el Studio, en un solo sitio.

- `src/` — la página. `js/hero.js` es la rueda 3D, `js/trace.js` mide las señales, `js/convert.js` y `js/community.js` son las dos herramientas.
- `src/config.js` — enlaces (repositorio, donaciones, servicio de instalación). **Lo que está vacío no se muestra.**
- `worker/` — el servidor (Cloudflare Workers) y la base de datos (D1). `cuentas.js` es el registro.
- `src/js/catalogo.js` — cómo se ordena la biblioteca: marcas con sus otros nombres («vw», «chevy»), motores y años. Para
  agregar una marca, se agrega ahí. Lo usan la página y el servidor.
- Todo se mide en el navegador, sin IA. Si se activa (es opcional y cuesta por uso), la IA **reconoce** qué señal es cada una y dónde está. Los ángulos los **mide** `trace.js` con el mismo motor del Studio
  (`../src/core.js`). Si la IA y la medición no coinciden, la página lo dice.

## Dos idiomas

Todo se escribe en español. Al compilar, `build.mjs` arma la versión en inglés en `dist/en/` (la web, la guía y el Studio) cambiando
cada texto por el de `i18n/en.json`; la clave es el texto en español. **Si falta la traducción de un texto, la compilación se
detiene y dice cuál es.** Para agregarlo: `{0}`, `{1}` son los valores que van en el medio y `<1>…</1>` las etiquetas.

- Un dato que viaja al servidor o al equipo no se traduce: se escribe `es('…')`.
- Los mensajes del servidor y el correo con el código están en `worker/en.js`; la página pide inglés con la cabecera `x-idioma`.
- Una imagen con texto lleva su versión al lado, con `-en` en el nombre.
- La primera vez se muestra en inglés solo a quien no tiene el español en su navegador ni la hora de un país donde se habla
  (`src/lengua.js`); después se recuerda lo que elija.

## Probar en la PC

```bash
cd web && npm install
npm run dev       # http://localhost:8787, con base de datos local
npm test          # motor, servidor y recorrido en Chrome (la IA se simula)
```

## Publicar

La web vive en Cloudflare (Worker `triggerlab`, base D1 `triggerlab`) y se publica desde este repositorio con Workers Builds:
carpeta `web`, `npm run build` y `npx wrangler deploy`. A mano, con permiso en la cuenta: `npm run deploy`.

Para montarla en otra cuenta: `npx wrangler d1 create triggerlab`, poner su `database_id` en `wrangler.jsonc`, cargar
`worker/schema.sql` con `npx wrangler d1 execute triggerlab --remote --file worker/schema.sql` y guardar los secretos:

| Secreto | Para qué |
|---|---|
| `SAL` | Obligatorio. Texto largo al azar; no se cambia después |
| `CORREO_KEY` | Clave de Resend, para el registro. Sin ella la web funciona sin cuentas |
| `ADMIN_CORREO` | El correo de quien administra: su cuenta ve el panel y modera |
| `TURNSTILE_SECRET` | Comprobación contra robots; la clave pública va en `TURNSTILE_SITEKEY` |
| `ADMIN` | Opcional: moderar por línea de comandos (16 caracteres o más) |
| `ANTHROPIC_API_KEY` | Opcional y se paga por uso: activa «Analizar con IA» |

El dominio **triggerlab.studio** está registrado en Vercel y usa los servidores de nombres de Cloudflare. `hola@triggerlab.studio`
se reenvía a un correo personal con Email Routing. Para usar otro: `sitio` y `contacto` en `src/config.js`, `CORREO_DE` y
`routes` en `wrangler.jsonc`.

**Registro gratis:** se entra con un código que llega por correo, sin contraseña. Lo manda [Resend](https://resend.com):
crear la cuenta, verificar ahí el dominio y poner el remitente en `CORREO_DE` (`wrangler.jsonc`). El plan gratis manda 100
correos al día; `CODIGOS_POR_DIA` corta antes. Mientras falte `CORREO_KEY` o `CORREO_DE`, la web funciona sin registro:
cualquiera publica y actualiza. Con registro, buscar y bajar triggers sigue abierto; publicar, anotar pruebas y usar el Studio
de la web piden entrar. La copia del Studio guardada en la computadora abre sin cuenta, para trabajar sin internet. Es un pedido, no un candado: el firmware es GPL-3.0 y está en el repositorio.

**Actualizaciones:** al publicar la web se publica también el firmware, que va dentro del Studio. `version.json` le dice a las
copias guardadas en la computadora que hay uno nuevo.

**Panel** (`#panel`, desde la cuenta de `ADMIN_CORREO`): visitantes por día, qué abrieron, país, aparato, de dónde llegan,
miembros y triggers reportados. El contador es propio y sin cookies: la huella de cada visitante cambia cada día.

## Gasto de la IA

Solo la IA cuesta por uso. Los topes están en `wrangler.jsonc`: `IA_POR_PERSONA` (8 por día) y `IA_POR_DIA` (150 entre
todos). El modelo es `IA_MODELO`. Ponga además un límite de gasto mensual en la consola de Claude.

## Biblioteca

Cada trigger va en la ficha de su marca y motor, o en «Ruedas genéricas». El servidor unifica los nombres (`4afe` = `4A-FE`),
rechaza el mismo patrón en la misma ficha aunque venga girado, y ordena primero los más confirmados. Antes de publicar, la
página compara la forma y avisa si ya está.

## Compartir, pedidos y aportes

Convertir en la web es a cambio de publicar. El Studio ofrece compartir una rueda al guardarla o mandarla al YC600, solo si no
está en la biblioteca y una sola vez; nunca manda nada solo. Un pedido se resuelve cuando alguien publica un trigger de ese motor.
La lista de aportes ordena por triggers probados, no por cantidad.

## Seguridad

- Sin contraseñas. Del código y de la sesión solo se guarda una huella; el código vence en 10 minutos y a los 5 intentos.
- Cookie `HttpOnly`, `Secure`, `SameSite=Lax`, con prefijo `__Host-`. Las escrituras de otra web se rechazan por `Origin`.
- `FRENO` (`wrangler.jsonc`): 150 pedidos por minuto y por conexión a `/api`. Además hay topes diarios por persona.
- Lo que escribe la gente entra siempre como texto, sin enlaces. El Studio valida cada patrón antes de dibujarlo.
- Los secretos se cargan en Cloudflare, nunca en el repositorio.
- El panel y la moderación responden solo a la cuenta de `ADMIN_CORREO`, que entra con el código que llega a ese correo.

## Moderación

Con 5 reportes de personas distintas, un trigger se oculta hasta revisarlo.

```bash
curl -H "Authorization: Bearer $ADMIN" https://SU-DOMINIO/api/admin                      # lo reportado
curl -H "Authorization: Bearer $ADMIN" -d '{"slug":"…","accion":"mostrar"}' https://SU-DOMINIO/api/admin   # u ocultar, borrar
```

Para borrar un pedido: `{"slug":"<id del pedido>","accion":"borrar-pedido"}`.

## Privacidad

La IP no se guarda: se usa una huella con sal para los límites (se borran a la semana) y los votos. En IPv6 cuenta la red /64.
Lo que se le dice al visitante está en `#privacidad` (`src/index.html`): si cambia lo que se guarda, cambiarlo ahí también. Las capturas se vuelven a codificar en el
navegador, así que no llevan ubicación ni datos del teléfono. La imagen que se analiza con IA se envía a la API de Claude y
no queda en la base; solo se guarda una captura si la persona la adjunta al compartir.
