/* SPDX-License-Identifier: GPL-3.0-or-later · recorre el grabador contra el JLink de mentira */
#include "../nucleo.h"
#include <stdio.h>
#include <string.h>
static unsigned char fl[65536], bien[65536]; static int mal_;
static void av(const wchar_t *f) { (void)f; }
static void pon(int sonda, int mv, int hilos, int nivel, int corte, int corrupto, unsigned id, int lleno) {
  FILE *a = fopen("C:\\falso\\estado.txt", "w"); fprintf(a, "%d %d %d %d %d %d %x", sonda, mv, hilos, nivel, corte, corrupto, id); fclose(a);
  memset(fl, 0xFF, sizeof fl); if (lleno == 1) memset(fl, 0x5A, 20000); if (lleno == 2) memcpy(fl, bien, sizeof fl);
  a = fopen("C:\\falso\\flash.bin", "wb"); fwrite(fl, 1, sizeof fl, a); fclose(a);
}
static void lee(void) { FILE *a = fopen("C:\\falso\\flash.bin", "rb"); fread(fl, 1, sizeof fl, a); fclose(a); }
static void es(const char *n, int ok) { printf("%s  %s\n", ok ? "OK " : "MAL", n); if (!ok) { mal_++; printf("     falla=%d chip=%d pasos=%d%d%d%d\n", E.falla, E.chip, E.paso[0], E.paso[1], E.paso[2], E.paso[3]); } }
static char hex[400000], scr[4000];
int main(int c, char **v) {
  if (c < 3) return 2;
  FILE *a = fopen(v[1], "rb"); int n = (int)fread(hex, 1, sizeof hex, a); fclose(a); a = fopen(v[2], "rb"); int m = (int)fread(scr, 1, sizeof scr, a); fclose(a);
  const unsigned F0 = 0x20006440; CreateDirectoryA("C:\\falso", 0);
  hex[500] ^= 1; es("un archivo dañado no se acepta", !nucleo_inicio(hex, n, scr, m)); hex[500] ^= 1;
  es("carga el firmware incluido", nucleo_inicio(hex, n, scr, m));
  pon(1, 3330, 1, 0, 0, 0, F0, 0); es("chip vacío: listo para grabar", comprobar(av) && E.chip == CH_VACIO && !strcmp(E.serie, "12345678") && E.volt > 3.32 && E.volt < 3.34);
  es("graba y verifica", grabar(av, 0)); lee(); memcpy(bien, fl, sizeof fl); es("quedó grabado de verdad", fl[0] != 0xFF && fl[0x2000] != 0xFF);
  es("reconoce Trigger Lab y su versión", comprobar(av) && E.chip == CH_PROPIO && E.version[0] == '1'); printf("     versión %s\n", E.version);
  pon(0, 3330, 1, 0, 0, 0, F0, 0); es("sin J-Link", !comprobar(av) && E.falla == F_SIN_SONDA && E.paso[PASO_SONDA] == P_MAL);
  pon(1, 12, 1, 0, 0, 0, F0, 0); es("placa sin corriente", !comprobar(av) && E.falla == F_SIN_CORRIENTE && E.paso[PASO_SONDA] == P_BIEN);
  pon(1, 3330, 0, 1, 0, 0, F0, 1); es("hilos cambiados", !comprobar(av) && E.falla == F_SIN_CHIP);
  pon(1, 3330, 1, 1, 0, 0, 0x20036410, 1); es("otro chip: no se toca", !comprobar(av) && E.falla == F_OTRO_CHIP && !grabar(av, 1)); lee(); es("  y sigue intacto", fl[0] == 0x5A);
  pon(1, 3330, 1, 2, 0, 0, F0, 1); es("protección nivel 2: avisa y no toca", !comprobar(av) && E.falla == F_NIVEL2 && !grabar(av, 1));
  pon(1, 3330, 1, 1, 0, 0, F0, 1); es("de fábrica: lo reconoce", comprobar(av) && E.chip == CH_FABRICA); lee(); es("  comprobar no borra nada", fl[0] == 0x5A);
  es("  sin aceptar no graba", !grabar(av, 0)); lee(); es("  y no borra", fl[0] == 0x5A);
  es("  aceptando, desprotege y graba", grabar(av, 1)); lee(); es("  contenido correcto", !memcmp(fl, bien, sizeof fl)); es("  después lo ve como propio", comprobar(av) && E.chip == CH_PROPIO);
  pon(1, 3330, 1, 1, 1, 0, F0, 1); comprobar(av); es("corte al quitar la protección: avisa", !grabar(av, 1) && E.falla == F_SIGUE_PROTEGIDO); es("  y al repetir termina bien", comprobar(av) && grabar(av, 1));
  pon(1, 3330, 1, 0, 0, 1, F0, 0); comprobar(av); es("un byte mal grabado se detecta", !grabar(av, 0) && E.falla == F_VERIFICAR);
  pon(1, 3330, 1, 0, 0, 0, F0, 1); es("otro firmware sin protección: guarda copia", comprobar(av) && E.chip == CH_OTRO && E.respaldo[0]); a = _wfopen(E.respaldo, L"rb"); memset(fl, 0, sizeof fl); if (a) { fread(fl, 1, sizeof fl, a); fclose(a); } es("  la copia es igual", fl[0] == 0x5A && fl[60000] == 0xFF); es("  sin aceptar no graba", !grabar(av, 0)); DeleteFileW(E.respaldo);
  pon(1, 3330, 1, 0, 0, 0, F0, 0); comprobar(av); pon(1, 3330, 1, 1, 0, 0, F0, 1); es("cambian la placa por una de fábrica: vuelve a pedir permiso", !grabar(av, 0)); lee(); es("  y no la borra", fl[0] == 0x5A);
  puts(mal_ ? "HAY FALLAS" : "TODO OK"); return mal_;
}
