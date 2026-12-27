// Arma web/dist: el sitio + el Studio. Uso: npm run build
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import cfg from './src/config.js';
import { traduceJS, traduceHTML, legible } from './idioma.mjs';
const root = new URL('..', import.meta.url).pathname, out = new URL('dist/', import.meta.url).pathname, src = new URL('src/', import.meta.url).pathname, nm = new URL('node_modules/', import.meta.url).pathname;
rmSync(out, { recursive: true, force: true }); for (const d of ['', 'fonts', 'img', 'studio']) mkdirSync(out + d, { recursive: true });
const junta = (outfile, plugins = []) => build({ entryPoints: [src + 'js/main.js'], outfile, bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'linked', plugins });
await junta(out + 'site.js');
for (const f of ['index.html', 'site.css', 'lengua.js', '_headers']) copyFileSync(src + f, out + f);
const A = nm + '@fontsource-variable/archivo/files/archivo-latin-standard-'; copyFileSync(A + 'normal.woff2', out + 'fonts/archivo.woff2'); copyFileSync(A + 'italic.woff2', out + 'fonts/archivo-i.woff2');
cpSync(src + 'img', out + 'img', { recursive: true });
const otras = (e, i) => `<link rel="alternate" hreflang="es" href="${cfg.sitio}/${e}"><link rel="alternate" hreflang="en" href="${cfg.sitio}/${i}"><link rel="alternate" hreflang="x-default" href="${cfg.sitio}/${e}">`;
// WhatsApp y Facebook solo aceptan la imagen con la dirección completa
if (cfg.sitio) writeFileSync(out + 'index.html', readFileSync(out + 'index.html', 'utf8').replace('content="img/og.jpg"', `content="${cfg.sitio}/img/og.jpg"`).replace('<meta property="og:type"', `<meta property="og:url" content="${cfg.sitio}/"><link rel="canonical" href="${cfg.sitio}/">${otras('', 'en/')}<meta property="og:type"`));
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
const datos = g => g.replace('__VER__', ver).replace('__SHA__', createHash('sha256').update(exe).digest('hex')), base = readFileSync(src + 'grabar.html', 'utf8').replace('<link rel="icon"', () => (cfg.sitio ? `<link rel="canonical" href="${cfg.sitio}/grabar">${otras('grabar', 'en/flash')}` : '') + '<link rel="icon"'), guia = datos(base); writeFileSync(out + 'grabar.html', guia);
// la última versión, para que las copias del Studio guardadas en la computadora sepan que hay una nueva
writeFileSync(out + 'version.json', JSON.stringify({ firmware: ver }) + '\n');
// la misma guía en un solo archivo, para llevar junto al programa sin internet
const b64 = (f, t) => `data:${t};base64,` + readFileSync(out + f).toString('base64');
const suelta = (html, cambios) => cambios.reduce((o, [a, b]) => { if (!o.includes(a)) throw new Error('La guía cambió, falta: ' + a); return o.replace(a, () => b); },
  html.replace(/<script src="[^"]*lengua\.js"><\/script>|<link rel="(?:icon|canonical|alternate)"[^>]*>/g, '').replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + readFileSync(out + 'site.css', 'utf8').replace(/url\((fonts\/[^)]+)\)/g, (_, f) => `url(${b64(f, 'font/woff2')})`) + '</style>')
    .replace(/src="(?:\.\.\/)?(img\/[^"]+)"/g, (_, f) => `src="${b64(f, f.endsWith('png') ? 'image/png' : 'image/jpeg')}"`)
    .replace(/<header class="nav">[\s\S]*?<\/header>/, m => '<header class="nav">' + m.match(/<svg[\s\S]*?<\/svg>/)[0].replace('<svg', '<span class="logo"><svg') + '</span></header>').replace(/<footer>[\s\S]*?<\/footer>/, ''));
const PC = 'href="Trigger%20Lab%20Grabador.exe"';
writeFileSync(root + 'dist/Guia primera grabacion.html', suelta(guia, [['href="descargas/Trigger-Lab-Grabador.exe" download', PC], ['Descargar el grabador para Windows', 'El programa: Trigger Lab Grabador.exe'], ['<a href="studio/index.html">Trigger Lab Studio</a>', '<b>Trigger Lab Studio.html</b>'], ['Si lo bajó de aquí, elija', 'Elija']]));

/* ---------- la versión en inglés: dist/en/ ---------- */
const dic = JSON.parse(readFileSync(new URL('i18n/en.json', import.meta.url), 'utf8')), usadas = new Set(), faltan = new Set();
const visto = k => { if (k in dic) usadas.add(k); else if (legible(k)) faltan.add(k); }, js = s => traduceJS(s, dic, visto);
const cambia = (s, ...l) => l.reduce((o, [a, b]) => { if (!o.includes(a)) throw new Error('No se encontró en la página en inglés: ' + a); return o.replaceAll(a, () => b); }, s);
mkdirSync(out + 'en/studio', { recursive: true });
await junta(out + 'en/site.js', [{ name: 'ingles', setup(b) { b.onLoad({ filter: /\.js$/ }, a => { if (a.path.includes('node_modules')) return; let s = readFileSync(a.path, 'utf8'); if (a.path.endsWith('/js/idioma.js')) s = cambia(s, ['EN = false', 'EN = true']); return { contents: js(s), loader: 'js' }; }); } }]);
// las imágenes que llevan texto tienen su versión con -en
const enPagina = html => cambia(traduceHTML(html, dic, visto), ['<html lang="es">', '<html lang="en">'], ['"site.css"', '"../site.css"'], ['"lengua.js"', '"../lengua.js"'])
  .replace(/(src|href|content)="((?:https:\/\/[^"/]+\/)?)(img|fonts|descargas)\/([^"]+)"/g, (_, at, raiz, d, f) => { const i = f.replace(/(\.\w+)$/, '-en$1'); return `${at}="${raiz || '../'}${d}/${existsSync(src + d + '/' + i) ? i : f}"`; })
  .replace(/<a class="len"[^>]*>EN<\/a>/, m => `<a class="len" href="${m.includes('flash') ? '../grabar.html' : '../'}" hreflang="es" lang="es" title="Esta página en español">ES</a>`)
  .replace(/href="grabar\.html"/g, 'href="flash.html"');
writeFileSync(out + 'en/index.html', cambia(enPagina(readFileSync(out + 'index.html', 'utf8')), [`<link rel="canonical" href="${cfg.sitio}/">`, `<link rel="canonical" href="${cfg.sitio}/en/">`], [`og:url" content="${cfg.sitio}/"`, `og:url" content="${cfg.sitio}/en/"`], ['/by-sa/4.0/deed.es', '/by-sa/4.0/deed.en']));
const guiaEn = cambia(datos(enPagina(base)), [`<link rel="canonical" href="${cfg.sitio}/grabar">`, `<link rel="canonical" href="${cfg.sitio}/en/flash">`], ['Trigger-Lab-Grabador.exe" download', 'Trigger-Lab-Grabador.exe" download="Trigger-Lab-Flasher.exe"']); writeFileSync(out + 'en/flash.html', guiaEn);
writeFileSync(root + 'dist/First flash guide.html', suelta(guiaEn, [['href="../descargas/Trigger-Lab-Grabador.exe" download="Trigger-Lab-Flasher.exe"', PC], ['Download the flasher for Windows', 'The program: Trigger Lab Grabador.exe'], ['<a href="studio/index.html">Trigger Lab Studio</a>', '<b>Trigger Lab Studio (English).html</b>'], ['If you downloaded it from here, choose', 'Choose']]));
const stEn = cambia(traduceHTML(cambia(st, ['const EN = false', 'const EN = true']), dic, visto, js), ['<html lang="es">', '<html lang="en">'], ['id="lengua" lang="en" title="This page in English">EN<', 'id="lengua" lang="es" title="Esta página en español">ES<']);
writeFileSync(out + 'en/studio/index.html', stEn.replace(marca, "const WEB = '../index.html';")); writeFileSync(root + 'dist/trigger-lab-studio-en.html', stEn.replace(marca, m => m.replace(/\/';$/, "/en/';")));
const sobran = Object.keys(dic).filter(k => !usadas.has(k)); if (sobran.length) console.warn(`Sin usar en i18n/en.json (${sobran.length}):\n  ` + sobran.map(k => k.slice(0, 90)).join('\n  '));
if (faltan.size) throw new Error(`Falta la traducción de ${faltan.size} textos en i18n/en.json:\n  ` + [...faltan].map(k => JSON.stringify(k)).join('\n  '));
console.log('web/dist listo, en español y en inglés');
