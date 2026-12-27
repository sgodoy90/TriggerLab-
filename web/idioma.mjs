// SPDX-License-Identifier: GPL-3.0-or-later · Copyright (C) 2026 Steven Godoy
// La versión en inglés se arma al compilar: se cambian los textos del código y de las páginas por los de i18n/en.json.
// La clave es el texto en español. {0}, {1}… son los valores que van en el medio; <1>, <2>… las etiquetas que hay adentro.
import { parse } from 'acorn';
import { parse as parseHTML } from 'parse5';
const letras = /\p{L}{2,}/u, limpio = s => s.replace(/\s+/g, ' ').trim();
// ¿parece un texto para leer, y no un nombre interno? Solo se usa para avisar qué falta traducir
export const legible = s => letras.test(s) && !/^(https?:|mailto:|data:|\.\/|\/|#|<svg|M[\d ]|Trigger Lab [\d.]+$|[a-z]+\.[a-z]+$)/.test(s) && (/[áéíóúñ¿¡«»]/i.test(s) || /\p{L}{2,}[ ,.:]+\p{L}{2,}/u.test(s) || /^\p{Lu}\p{Ll}{2,}[.…:]?$/u.test(s));
const hijos = n => Object.entries(n).flatMap(([k, v]) => (k === 'type' ? [] : Array.isArray(v) ? v : [v])).filter(v => v && typeof v.type === 'string' && typeof v.start === 'number');

/* ---------- código ---------- */
export function traduceJS(src, dic, visto = () => {}) {
  const arbol = parse(src, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true });
  const lit = s => JSON.stringify(s).replace(/<\/(script)/gi, '<\\/$1').replace(/\u2028|\u2029/g, '');
  const gen = (n, a, b) => { let o = '', p = a; for (const [x, y, t] of cambios(n)) { o += src.slice(p, x) + t; p = y; } return o + src.slice(p, b); };
  function cambios(n) {
    if (n.type === 'Literal' && typeof n.value === 'string') { visto(n.value); return n.value in dic && dic[n.value] !== n.value ? [[n.start, n.end, lit(dic[n.value])]] : []; }
    if (n.type === 'TemplateLiteral') {
      const k = n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${i}}` : '')).join(''); visto(k);
      if (k in dic && dic[k] !== k) { const usa = new Set(); const t = dic[k].replace(/[`\\]|\$(?=\{)/g, '\\$&').replace(/\{(\d)\}/g, (_, i) => { usa.add(+i); const e = n.expressions[i]; return '${' + gen(e, e.start, e.end) + '}'; }); if (usa.size !== n.expressions.length) throw new Error('Faltan valores en la traducción de: ' + k); return [[n.start, n.end, '`' + t + '`']]; }
      return n.expressions.flatMap(cambios);
    }
    if (n.type === 'CallExpression' && n.callee.name === 'es') return [];   // es('…'): dato del servidor o del equipo
    if (n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration') return [];
    return hijos(n).sort((x, y) => x.start - y.start).flatMap(cambios);
  }
  return gen(arbol, 0, src.length);
}

/* ---------- páginas ---------- */
const DENTRO = new Set(['b', 'i', 'em', 'strong', 'a', 'span', 'small', 'br', 'kbd', 'code', 'sup']), ATR = ['title', 'placeholder', 'alt', 'aria-label', 'content', 'label'], SIN = new Set(['script', 'style', 'svg', 'template']);
export function traduceHTML(html, dic, visto = () => {}, js = null) {
  const doc = parseHTML(html, { sourceCodeLocationInfo: true }), ed = [];
  const pon = (a, b, t) => ed.push([a, b, t]), todos = n => (n.childNodes || []).flatMap(c => [c, ...todos(c)]);
  const abre = n => {   // la etiqueta de apertura con sus atributos traducidos
    const l = n.sourceCodeLocation, s = l.startTag || l; let o = html.slice(s.startOffset, s.endOffset);
    for (const at of n.attrs || []) { const q = l.attrs?.[at.name]; if (!q || !ATR.includes(at.name) || (at.name === 'content' && !/description|og:title|claude:search/.test(html.slice(s.startOffset, s.endOffset)))) continue; visto(at.value); if (at.value in dic) o = o.replace(html.slice(q.startOffset, q.endOffset), () => `${at.name}="${dic[at.value].replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`); }
    return o;
  };
  (function ve(n) {
    if (SIN.has(n.tagName)) { if (n.tagName === 'script' && js && n.childNodes[0]) { const l = n.childNodes[0].sourceCodeLocation; pon(l.startOffset, l.endOffset, js(html.slice(l.startOffset, l.endOffset))); } return; }
    const l = n.sourceCodeLocation, kids = n.childNodes || [];
    if (l && n.tagName) { const s = l.startTag || l, o = abre(n); if (o !== html.slice(s.startOffset, s.endOffset)) pon(s.startOffset, s.endOffset, o); }
    const texto = kids.some(c => c.nodeName === '#text' && letras.test(c.value));
    if (texto && l?.startTag && l?.endTag && todos(n).every(c => c.nodeName === '#text' || DENTRO.has(c.tagName))) {
      const eti = []; const arma = m => (m.childNodes || []).map(c => { if (c.nodeName === '#text') return c.value; const k = eti.push(c); return c.childNodes.length || !['br'].includes(c.tagName) ? `<${k}>${arma(c)}</${k}>` : `<${k}/>`; }).join('');
      const k = limpio(arma(n)); visto(k);
      if (k in dic) pon(l.startTag.endOffset, l.endTag.startOffset, dic[k].replace(/&(?![a-z#0-9]+;)/g, '&amp;').replace(/<(\/?)(\d+)(\/?)>/g, (_, f, i) => (f ? `</${eti[i - 1].tagName}>` : abre(eti[i - 1]))));
      else eti.forEach(ve);
      return;
    }
    for (const c of kids) { if (c.nodeName === '#text') { const k = limpio(c.value); if (!letras.test(k)) continue; visto(k); if (k in dic) { const q = c.sourceCodeLocation, o = html.slice(q.startOffset, q.endOffset); pon(q.startOffset, q.endOffset, o.match(/^\s*/)[0] + dic[k].replace(/&(?![a-z#0-9]+;)/g, '&amp;') + o.match(/\s*$/)[0]); } } else ve(c); }
  })(doc);
  let o = '', p = 0; for (const [a, b, t] of ed.sort((x, y) => x[0] - y[0])) { if (a < p) throw new Error('Cambios encimados cerca de ' + html.slice(a, a + 60)); o += html.slice(p, a) + t; p = b; } return o + html.slice(p);
}
