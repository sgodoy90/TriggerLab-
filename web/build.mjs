// Arma web/dist: el sitio + el Studio. Uso: npm run build
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import cfg from './src/config.js';
const root = new URL('..', import.meta.url).pathname, out = new URL('dist/', import.meta.url).pathname, src = new URL('src/', import.meta.url).pathname, nm = new URL('node_modules/', import.meta.url).pathname;
rmSync(out, { recursive: true, force: true }); for (const d of ['', 'fonts', 'img', 'studio']) mkdirSync(out + d, { recursive: true });
await build({ entryPoints: [src + 'js/main.js'], outfile: out + 'site.js', bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'linked' });
for (const f of ['index.html', 'site.css', '_headers']) copyFileSync(src + f, out + f);
const A = nm + '@fontsource-variable/archivo/files/archivo-latin-standard-'; copyFileSync(A + 'normal.woff2', out + 'fonts/archivo.woff2'); copyFileSync(A + 'italic.woff2', out + 'fonts/archivo-i.woff2');
cpSync(src + 'img', out + 'img', { recursive: true });
// WhatsApp y Facebook solo aceptan la imagen con la dirección completa
if (cfg.sitio) writeFileSync(out + 'index.html', readFileSync(out + 'index.html', 'utf8').replace('content="img/og.jpg"', `content="${cfg.sitio}/img/og.jpg"`).replace('<meta property="og:type"', `<meta property="og:url" content="${cfg.sitio}/"><link rel="canonical" href="${cfg.sitio}/"><meta property="og:type"`));
else console.warn('Aviso: falta «sitio» en src/config.js; sin eso los enlaces compartidos salen sin imagen.');
execSync('python3 tools/build.py', { cwd: root }); 
// el Studio de la web vuelve a la portada y publica con direcciones relativas
const st = readFileSync(root + 'dist/trigger-lab-studio.html', 'utf8'), marca = /const WEB = '[^']*';/;
if (!marca.test(st)) throw new Error('No se encontró la dirección de la web en el Studio');
writeFileSync(out + 'studio/index.html', st.replace(marca, "const WEB = '../index.html';"));
console.log('web/dist listo');
