# Web de Trigger Lab

Portada, **convertidor** (imagen, archivo de osciloscopio o WAV → trigger), **comunidad**, guía de la primera grabación y el Studio, en un solo sitio.

- `src/` — la página. `js/hero.js` es la rueda 3D, `js/trace.js` mide las señales, `js/convert.js` y `js/community.js` son las dos herramientas.
- `src/config.js` — enlaces (repositorio, guía, donaciones, servicio de instalación). **Lo que está vacío no se muestra.**
- `worker/` — el servidor (Cloudflare Workers) y la base de datos (D1). `cuentas.js` es el registro.
- `src/js/catalogo.js` — cómo se ordena la biblioteca: marcas con sus otros nombres («vw», «chevy»), motores y años. Para
  agregar una marca, se agrega ahí. Lo usan la página y el servidor.
- Todo se mide en el navegador, sin IA. Si se activa (es opcional y cuesta por uso), la IA **reconoce** qué señal es cada una y dónde está. Los ángulos los **mide** `trace.js` con el mismo motor del Studio
  (`../src/core.js`). Si la IA y la medición no coinciden, la página lo dice.

## Probar en la PC

```bash
cd web && npm install
npm run dev       # http://localhost:8787, con base de datos local
npm test          # motor, servidor y recorrido en Chrome (la IA se simula)
```

## Publicar (una sola vez)

Hace falta una cuenta de Cloudflare y, para la IA, una clave de la API de Claude (https://platform.claude.com).

```bash
npx wrangler login
npx wrangler d1 create triggerlab          # copiar el database_id en wrangler.jsonc
npx wrangler d1 execute triggerlab --remote --file worker/schema.sql
npm run deploy
npx wrangler secret put SAL                # obligatorio: cualquier texto largo al azar, y no cambiarlo después
npx wrangler secret put ADMIN              # contraseña de moderación: al azar y de 16 caracteres o más, o no funciona
npx wrangler secret put CORREO_KEY         # clave de Resend, para el registro (ver abajo)
npx wrangler secret put ANTHROPIC_API_KEY  # sin esto la web funciona igual, pero sin IA
```

El dominio es **triggerlab.studio**, registrado en Vercel. Antes del primer `npm run deploy` tiene que estar agregado en
Cloudflare (Domains → Onboard a domain, plan Free) y con los servidores de nombres de Cloudflare puestos en Vercel. Para
usar otro: `sitio` y `contacto` en `src/config.js`, `CORREO_DE` en `wrangler.jsonc` y `--domain` en `package.json`.
`hola@triggerlab.studio` se reenvía a un correo personal con Email Routing de Cloudflare.

**Registro gratis:** se entra con un código que llega por correo, sin contraseña. Lo manda [Resend](https://resend.com):
crear la cuenta, verificar ahí el dominio y poner el remitente en `CORREO_DE` (`wrangler.jsonc`). El plan gratis manda 100
correos al día; `CODIGOS_POR_DIA` corta antes. Mientras falte `CORREO_KEY` o `CORREO_DE`, la web funciona sin registro:
cualquiera publica y actualiza. Con registro, buscar y bajar triggers sigue abierto; publicar, anotar pruebas y actualizar
el YC600 desde el Studio de la web piden entrar. Es un pedido, no un candado: el firmware es GPL-3.0 y está en el repositorio.

**Actualizaciones:** al publicar la web se publica también el firmware, que va dentro del Studio. `version.json` le dice a las
copias guardadas en la computadora que hay uno nuevo.

**Anti-robots (recomendado antes de difundirla):** crear un widget en Cloudflare Turnstile, poner su clave pública en
`TURNSTILE_SITEKEY` (`wrangler.jsonc`) y la privada con `npx wrangler secret put TURNSTILE_SECRET`.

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
- Los secretos se cargan con `wrangler secret put`, nunca en el repositorio.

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
