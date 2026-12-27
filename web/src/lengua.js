// SPDX-License-Identifier: GPL-3.0-or-later
// Idioma de la web. Se recuerda el que cada quien elige; la primera vez sale en inglés solo si el navegador no tiene el español
// y la hora de la computadora no es la de un país donde se habla: hay muchas PC en inglés en los talleres de aquí.
(() => {
  const p = location.pathname, en = /^\/en(\/|$)/.test(p), otra = en ? p.replace(/^\/en\/flash/, '/grabar').replace(/^\/en/, '') || '/' : ('/en' + p).replace(/^\/en\/grabar/, '/en/flash');
  let q = null; try { q = localStorage.getItem('tl.idioma'); } catch {}
  let z = ''; try { z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch {}
  const aca = /^(America\/(Argentina\/.+|Asuncion|Bahia_Banderas|Bogota|Buenos_Aires|Cancun|Caracas|Catamarca|Chihuahua|Ciudad_Juarez|Cordoba|Costa_Rica|El_Salvador|Guatemala|Guayaquil|Havana|Hermosillo|Jujuy|La_Paz|Lima|Managua|Matamoros|Mazatlan|Mendoza|Merida|Mexico_City|Monterrey|Montevideo|Ojinaga|Panama|Puerto_Rico|Punta_Arenas|Rosario|Santiago|Santo_Domingo|Tegucigalpa|Tijuana)|Europe\/Madrid|Atlantic\/Canary|Africa\/(Ceuta|Malabo)|Pacific\/(Easter|Galapagos))$/.test(z);
  const quiere = q || (en || aca || /bot|crawl|spider|preview/i.test(navigator.userAgent) || (navigator.languages || []).some(l => /^(es|ca|gl|eu)\b/i.test(l)) ? '' : 'en');
  if (/^https?:$/.test(location.protocol) && quiere && quiere !== (en ? 'en' : 'es')) location.replace(otra + location.search + location.hash);
  // el botón pasa a la misma parte en el otro idioma
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a.len'); if (!a) return; try { localStorage.setItem('tl.idioma', a.hreflang); } catch {} if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); location.href = otra + location.hash; });
})();
