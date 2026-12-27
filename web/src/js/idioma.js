// SPDX-License-Identifier: GPL-3.0-or-later
// La web se escribe en español; web/build.mjs arma la versión en inglés cambiando los textos por los de i18n/en.json y EN por true.
export const EN = false;
export const es = s => s;   // marca un dato que viaja al servidor o se compara con él: queda como está en los dos idiomas
