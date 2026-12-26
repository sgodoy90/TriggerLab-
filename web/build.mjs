// Arma web/dist: el sitio + el Studio. Uso: npm run build
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
// guía de la primera grabación y su programa para Windows (tools/mkgrabador.py)
const exe = readFileSync(root + 'dist/Trigger Lab Grabador.exe'), ver = readFileSync(root + 'firmware/yc600-open/trigger-lab/main.c', 'utf8').match(/YC600-OPEN TRIGGER LAB ([\d.]+)/)[1];
if (!exe.includes(readFileSync(root + 'firmware/yc600-open/trigger-lab/trigger-lab-completo.hex'))) throw new Error('El grabador es de otra versión: python3 tools/mkgrabador.py');
mkdirSync(out + 'descargas', { recursive: true }); writeFileSync(out + 'descargas/Trigger-Lab-Grabador.exe', exe);
const guia = readFileSync(src + 'grabar.html', 'utf8').replace('__VER__', ver).replace('__SHA__', createHash('sha256').update(exe).digest('hex')); writeFileSync(out + 'grabar.html', guia);
// la última versión, para que las copias del Studio guardadas en la computadora sepan que hay una nueva
writeFileSync(out + 'version.json', JSON.stringify({ firmware: ver }) + '\n');
// la misma guía en un solo archivo, para llevar junto al programa sin internet
const b64 = (f, t) => `data:${t};base64,` + readFileSync(out + f).toString('base64');
writeFileSync(root + 'dist/Guia primera grabacion.html', guia.replace(/<link rel="icon"[^>]*>/, '').replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + readFileSync(out + 'site.css', 'utf8').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(${b64(f, 'font/woff2')})`) + '</style>')
  .replace(/src="(img\/[^"]+)"/g, (_, f) => `src="${b64(f, f.endsWith('png') ? 'image/png' : 'image/jpeg')}"`)
  .replace(/<header class="nav">[\s\S]*?<\/header>/, m => '<header class="nav">' + m.match(/<svg[\s\S]*?<\/svg>/)[0].replace('<svg', '<span class="logo"><svg') + '</span></header>')
  .replace(/<footer>[\s\S]*?<\/footer>/, '').replace('href="descargas/Trigger-Lab-Grabador.exe" download', 'href="Trigger%20Lab%20Grabador.exe"').replace('Descargar el grabador para Windows', 'El programa: Trigger Lab Grabador.exe').replace('<a href="studio/index.html">Trigger Lab Studio</a>', '<b>Trigger Lab Studio.html</b>').replace('Si lo bajó de aquí, elija', 'Elija'));
console.log('web/dist listo');
