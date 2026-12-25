/* SPDX-License-Identifier: GPL-3.0-or-later
   JLink.exe de mentira para las pruebas: imita el texto de J-Link Commander V9.90 y un STM32F030C8 con sus reglas de
   protección (RM0360). Estado en C:\falso\estado.txt y C:\falso\flash.bin. Termina con 77 si recibe algo peligroso. */
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static struct { int sonda, mv, hilos, nivel, corte, corrupto; unsigned id; } S; static unsigned char f[65536];
static void guarda(void) { FILE *a = fopen("C:\\falso\\estado.txt", "w"); fprintf(a, "%d %d %d %d %d %d %x", S.sonda, S.mv, S.hilos, S.nivel, S.corte, S.corrupto, S.id); fclose(a); a = fopen("C:\\falso\\flash.bin", "wb"); fwrite(f, 1, 65536, a); fclose(a); }
static int hx(const char *p, int n) { char b[9] = {0}; memcpy(b, p, (size_t)n); return (int)strtoul(b, 0, 16); }
int main(int c, char **v) {
  const char *cmd = 0, *scr = 0; int salir = 0, nogui = 0; setvbuf(stdout, 0, _IONBF, 0);
  for (int i = 1; i + 1 < c; i += 2) { if (!strcmp(v[i], "-CommandFile")) cmd = v[i + 1]; if (!strcmp(v[i], "-JLinkScriptFile")) scr = v[i + 1]; if (!strcmp(v[i], "-ExitOnError")) salir = atoi(v[i + 1]); if (!strcmp(v[i], "-NoGui")) nogui = atoi(v[i + 1]); }
  FILE *a = fopen("C:\\falso\\estado.txt", "r"); if (!a || fscanf(a, "%d %d %d %d %d %d %x", &S.sonda, &S.mv, &S.hilos, &S.nivel, &S.corte, &S.corrupto, &S.id) != 7) return 70; fclose(a);
  a = fopen("C:\\falso\\flash.bin", "rb"); if (!a) return 71; fread(f, 1, 65536, a); fclose(a);
  if (!nogui) return 77;
  a = scr ? fopen(scr, "r") : 0; if (!a) { puts("sin script: esto desbloquearia el chip"); return 77; } { static char t[4096]; fread(t, 1, 4095, a); fclose(a); if (!strstr(t, "InitTarget")) return 77; }
  puts("SEGGER J-Link Commander V9.90 (Compiled Oct 28 2026 16:08:50)\nDLL version V9.90\n\nJ-Link Command File read successfully.\nProcessing script file...");
  if (!S.sonda) { puts("J-Link connection not established yet but required for command.\nConnecting to J-Link via USB...FAILED: No J-Links connected to PC"); return salir ? 1 : 0; }
  printf("Connecting to J-Link via USB...O.K.\nFirmware: J-Link V9 compiled May  7 2021 16:26:12\nHardware version: V9.40\nS/N: 12345678\nLicense(s): RDI,FlashBP,FlashDL,JFlash,GDB\nVTref=%d.%03dV\n", S.mv / 1000, S.mv % 1000);
  if (S.mv < 2400 || !S.hilos) { puts("Connecting to target via SWD\nCannot connect to target."); return salir ? 1 : 0; }
  puts("Connecting to target via SWD\nInitTarget() start\nYC600: conexion SWD directa\nInitTarget() end\nFound SW-DP with ID 0x0BB11477\nCortex-M0 identified.");
  int key = 0, opt = 0, cr = 0, optbor = 0, relee = -1; char l[600]; a = fopen(cmd, "r"); if (!a) return 72;
  while (fgets(l, sizeof l, a)) {
    unsigned d, x; char n[400]; l[strcspn(l, "\r\n")] = 0; printf("J-Link>%s\n", l);
    if (relee >= 0 && strcmp(l, "qc") && strncmp(l, "sleep", 5)) { puts("Communication lost"); return 1; }
    if (sscanf(l, "mem32 %x %x", &d, &x) == 2) printf("%08X = %08X \n", d, d == 0x4002201C ? 0xFFFFFF00u | (S.nivel == 2 ? 6u : S.nivel ? 2u : 0u) : d == 0x40015800 ? S.id : 0);
    else if (sscanf(l, "w4 %x %x", &d, &x) == 2) {
      if (d == 0x40022004) key = x == 0x45670123 ? 1 : (key == 1 && x == 0xCDEF89AB) ? 2 : -9;
      else if (d == 0x40022008) { if (key != 2) return 77; opt = x == 0x45670123 ? 1 : (opt == 1 && x == 0xCDEF89AB) ? 2 : -9; }
      else if (d == 0x40022010) { if (opt != 2 || !(x & 0x200)) return 77; if (x & 0x40) { if (!(cr & 0x20) || !(x & 0x20)) return 77; optbor = 1; } if (x & 0x2000) relee = 1; if (x & 6) return 77; cr = (int)x; }
      else return 77;
    } else if (sscanf(l, "w2 %x %x", &d, &x) == 2) {
      if (d != 0x1FFFF800 || x != 0xAA || cr != 0x210 || !optbor) return 77;   /* otro valor lo dejaria protegido; CC, para siempre */
      if (S.corte) { S.corte = 0; guarda(); puts("Communication lost"); return 1; }
      if (S.nivel) memset(f, 0xFF, 65536);
      S.nivel = 0;
    } else if (sscanf(l, "loadfile \"%399[^\"]\"", n) == 1) {
      if (S.nivel) { puts("****** Error: Failed to erase sectors."); return 1; }
      FILE *h = fopen(n, "r"); if (!h) return 73; char r[600]; unsigned alto = 0; memset(f, 0xFF, 65536);
      while (fgets(r, sizeof r, h)) { int k = hx(r + 1, 2), dd = hx(r + 3, 4), t = hx(r + 7, 2); if (t == 4) alto = (unsigned)hx(r + 9, 4) << 16; if (!t) for (int i = 0; i < k; i++) f[alto + (unsigned)dd + (unsigned)i - 0x08000000u] = (unsigned char)hx(r + 9 + i * 2, 2); }
      fclose(h); if (S.corrupto) f[0x3000] ^= 1; puts("O.K.");
      if (GetFileAttributesA("C:\\falso\\lento") != INVALID_FILE_ATTRIBUTES) Sleep(6000);
    } else if (sscanf(l, "savebin \"%399[^\"]\" %x %x", n, &d, &x) == 3) {
      if (S.nivel) { puts("Could not read memory."); return salir ? 1 : 0; }
      if (d != 0x08000000 || x != 0x10000) return 77; FILE *h = fopen(n, "wb"); if (!h) return 74; fwrite(f, 1, 65536, h); fclose(h); puts("O.K.");
    } else if (strcmp(l, "h") && strcmp(l, "g") && strcmp(l, "r") && strcmp(l, "qc") && strncmp(l, "sleep ", 6)) { puts("Unknown command."); return 77; }
  }
  guarda(); puts("Script processing completed."); return 0;
}
