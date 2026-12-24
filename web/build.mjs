// Arma web/dist: el sitio + el Studio. Uso: npm run build
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, copyFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
const root = new URL('..', import.meta.url).pathname, out = new URL('dist/', import.meta.url).pathname, src = new URL('src/', import.meta.url).pathname, nm = new URL('node_modules/', import.meta.url).pathname;
rmSync(out, { recursive: true, force: true }); for (const d of ['', 'fonts', 'img', 'studio']) mkdirSync(out + d, { recursive: true });
await build({ entryPoints: [src + 'js/main.js'], outfile: out + 'site.js', bundle: true, minify: true, format: 'esm', target: 'es2022', define: { VISTA: String(process.env.VISTA === '1') }, legalComments: 'linked' });
for (const f of ['index.html', 'site.css', '_headers']) copyFileSync(src + f, out + f);
const A = nm + '@fontsource-variable/archivo/files/archivo-latin-standard-'; copyFileSync(A + 'normal.woff2', out + 'fonts/archivo.woff2'); copyFileSync(A + 'italic.woff2', out + 'fonts/archivo-i.woff2');
cpSync(src + 'img', out + 'img', { recursive: true });
execSync('python3 tools/build.py', { cwd: root }); copyFileSync(root + 'dist/trigger-lab-studio.html', out + 'studio/index.html');
console.log('web/dist listo');
