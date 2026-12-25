# Web de Trigger Lab

Portada, **convertidor** (imagen, CSV o WAV → trigger), **comunidad** y el Studio, en un solo sitio.

- `src/` — la página. `js/hero.js` es la rueda 3D, `js/trace.js` mide las señales, `js/convert.js` y `js/community.js` son las dos herramientas.
- `src/config.js` — enlaces (repositorio, guía, donaciones, servicio de instalación). **Lo que está vacío no se muestra.**
- `worker/` — el servidor (Cloudflare Workers) y la base de datos (D1).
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
npx wrangler secret put ADMIN              # contraseña de moderación, larga
npx wrangler secret put ANTHROPIC_API_KEY  # sin esto la web funciona igual, pero sin IA
```

El dominio propio se agrega en Cloudflare: Workers → triggerlab → Settings → Domains. Después, escribirlo en `sitio` de
`src/config.js` (sin eso, WhatsApp y Facebook muestran los enlaces sin imagen) y el correo en `contacto`, y volver a publicar.

**Anti-robots (recomendado antes de difundirla):** crear un widget en Cloudflare Turnstile, poner su clave pública en
`TURNSTILE_SITEKEY` (`wrangler.jsonc`) y la privada con `npx wrangler secret put TURNSTILE_SECRET`.

## Gasto de la IA

Solo la IA cuesta por uso. Los topes están en `wrangler.jsonc`: `IA_POR_PERSONA` (8 por día) y `IA_POR_DIA` (150 entre
todos). El modelo es `IA_MODELO`. Ponga además un límite de gasto mensual en la consola de Claude.

## Moderación

Con 5 reportes de personas distintas, un trigger se oculta hasta revisarlo.

```bash
curl -H "Authorization: Bearer $ADMIN" https://SU-DOMINIO/api/admin                      # lo reportado
curl -H "Authorization: Bearer $ADMIN" -d '{"slug":"…","accion":"mostrar"}' https://SU-DOMINIO/api/admin   # u ocultar, borrar
```

## Privacidad

La IP no se guarda: se usa una huella con sal para los límites (se borran a la semana) y los votos. En IPv6 cuenta la red /64.
Lo que se le dice al visitante está en `#privacidad` (`src/index.html`): si cambia lo que se guarda, cambiarlo ahí también. Las capturas se vuelven a codificar en el
navegador, así que no llevan ubicación ni datos del teléfono. La imagen que se analiza con IA se envía a la API de Claude y
no queda en la base; solo se guarda una captura si la persona la adjunta al compartir.
