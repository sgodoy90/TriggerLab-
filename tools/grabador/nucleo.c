/* SPDX-License-Identifier: GPL-3.0-or-later
   Trigger Lab · grabador del YC600: habla con JLink.exe (SEGGER J-Link Commander).

   Reglas que no se tocan:
   - Siempre usa yc600-swd.JLinkScript: el J-Link nunca desbloquea (borra) el chip por su cuenta.
   - La protección de fábrica solo se quita con acepta_borrar, que la persona marca en la ventana.
   - Nunca activa la protección de lectura: el único valor que se escribe en RDP es 0xAA (sin protección). */
#include "nucleo.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define BASE 0x08000000u
#define TAM  0x10000u
#define APP  0x2000u
Estado E;
static unsigned char img[TAM], pone[TAM], lee[TAM];
static char sal[1 << 18];

static int hexn(const char *p, int n) { int v = 0; while (n--) { char c = *p++; int d = c >= '0' && c <= '9' ? c - '0' : (c | 32) >= 'a' && (c | 32) <= 'f' ? (c | 32) - 'a' + 10 : -1; if (d < 0) return -1; v = v * 16 + d; } return v; }

static int cargar_hex(const char *h, int n) {
  unsigned alto = 0; const char *f = h + n; int fin = 0;
  while (h < f && !fin) {
    while (h < f && (*h == '\r' || *h == '\n')) h++;
    if (f - h < 11 || *h != ':') return 0;
    int l = hexn(h + 1, 2), a = hexn(h + 3, 4), t = hexn(h + 7, 2), s = 0;
    if (l < 0 || a < 0 || t < 0 || f - h < 11 + l * 2) return 0;
    for (int i = 0; i < l + 5; i++) { int b = hexn(h + 1 + i * 2, 2); if (b < 0) return 0; s += b; }
    if (s & 255) return 0;
    if (t == 4) alto = (unsigned)hexn(h + 9, 4) << 16;
    else if (t == 1) fin = 1;
    else if (t == 0) for (int i = 0; i < l; i++) { unsigned d = alto + (unsigned)a + (unsigned)i - BASE; if (d >= TAM) return 0; img[d] = (unsigned char)hexn(h + 9 + i * 2, 2); pone[d] = 1; }
    h += 11 + l * 2;
  }
  return fin;
}

static int escribir(const wchar_t *nom, const void *d, DWORD n) {
  wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\%ls", E.dir, nom);
  HANDLE h = CreateFileW(r, GENERIC_WRITE, 0, 0, CREATE_ALWAYS, 0, 0); if (h == INVALID_HANDLE_VALUE) return 0;
  DWORD w = 0; int ok = WriteFile(h, d, n, &w, 0) && w == n; CloseHandle(h); return ok;
}
static void anotar(const char *t, DWORD n) {   /* n = 0: texto terminado en cero */
  if (!n) n = (DWORD)strlen(t);
  if (!n) return;
  wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\registro.txt", E.dir);
  HANDLE h = CreateFileW(r, FILE_APPEND_DATA, FILE_SHARE_READ, 0, OPEN_ALWAYS, 0, 0); if (h == INVALID_HANDLE_VALUE) return;
  DWORD w; WriteFile(h, t, n, &w, 0); CloseHandle(h);
}

int ingles;
/* en español si Windows está en español; en inglés en los demás. TL_IDIOMA=en o es lo fuerza (para las pruebas) */
void idioma(void) { wchar_t v[8]; ingles = PRIMARYLANGID(GetUserDefaultUILanguage()) != LANG_SPANISH; if (GetEnvironmentVariableW(L"TL_IDIOMA", v, 8)) ingles = v[0] == L'e' && v[1] == L'n'; }
int nucleo_inicio(const char *hex, int nhex, const char *script, int nscript) {
  memset(&E, 0, sizeof E); memset(img, 0xFF, sizeof img); memset(pone, 0, sizeof pone);
  /* ProgramData: siempre sin espacios ni tildes; la carpeta del usuario puede tenerlos y J-Link Commander se confunde */
  wchar_t pd[MAX_PATH]; if (!GetEnvironmentVariableW(L"ProgramData", pd, MAX_PATH)) wcscpy(pd, L"C:\\ProgramData");
  _snwprintf(E.dir, MAX_PATH, L"%ls\\TriggerLab", pd); CreateDirectoryW(E.dir, 0);
  wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\registro.txt", E.dir); DeleteFileW(r);
  return cargar_hex(hex, nhex) && escribir(L"trigger-lab-completo.hex", hex, (DWORD)nhex) && escribir(L"yc600-swd.JLinkScript", script, (DWORD)nscript);
}

/* el JLink.exe más nuevo que haya instalado */
static int buscar_segger(void) {
  static const wchar_t *var[] = { L"ProgramW6432", L"ProgramFiles", L"ProgramFiles(x86)" };
  FILETIME mejor = {0, 0}; E.jlink[0] = 0;
  for (int i = 0; i < 3; i++) {
    wchar_t pf[MAX_PATH], pat[MAX_PATH], exe[MAX_PATH]; if (!GetEnvironmentVariableW(var[i], pf, MAX_PATH)) continue;
    _snwprintf(pat, MAX_PATH, L"%ls\\SEGGER\\JLink*", pf);
    WIN32_FIND_DATAW d; HANDLE h = FindFirstFileW(pat, &d); if (h == INVALID_HANDLE_VALUE) continue;
    do {
      if (!(d.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) continue;
      _snwprintf(exe, MAX_PATH, L"%ls\\SEGGER\\%ls\\JLink.exe", pf, d.cFileName);
      WIN32_FILE_ATTRIBUTE_DATA a; if (!GetFileAttributesExW(exe, GetFileExInfoStandard, &a)) continue;
      if (!E.jlink[0] || CompareFileTime(&a.ftLastWriteTime, &mejor) > 0) { wcscpy(E.jlink, exe); mejor = a.ftLastWriteTime; }
    } while (FindNextFileW(h, &d));
    FindClose(h);
  }
  return E.jlink[0] != 0;
}

/* corre J-Link Commander con estas órdenes; deja lo que escribió en «sal». Devuelve su código de salida, −1 si no arrancó o tardó demasiado */
static int correr(const char *orden, int sale_si_falla, DWORD ms) {
  sal[0] = 0;
  if (!escribir(L"orden.jlink", orden, (DWORD)strlen(orden))) return -1;
  SECURITY_ATTRIBUTES sa = { sizeof sa, 0, TRUE }; HANDLE rd, wr; if (!CreatePipe(&rd, &wr, &sa, 0)) return -1;
  SetHandleInformation(rd, HANDLE_FLAG_INHERIT, 0);
  HANDLE nul = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, 0);
  wchar_t c[2048];
  _snwprintf(c, 2048, L"\"%ls\" -NoGui 1 -device STM32F030C8 -if SWD -speed 400 -autoconnect 1 -ExitOnError %d -JLinkScriptFile \"%ls\\yc600-swd.JLinkScript\" -CommandFile \"%ls\\orden.jlink\"", E.jlink, sale_si_falla, E.dir, E.dir);
  STARTUPINFOW si = { sizeof si }; si.dwFlags = STARTF_USESTDHANDLES; si.hStdInput = nul; si.hStdOutput = si.hStdError = wr;
  PROCESS_INFORMATION pi; BOOL ok = CreateProcessW(0, c, 0, 0, TRUE, CREATE_NO_WINDOW, 0, E.dir, &si, &pi);
  CloseHandle(wr); CloseHandle(nul);
  if (!ok) { CloseHandle(rd); return -1; }
  DWORD t0 = GetTickCount(), n = 0, rc = (DWORD)-1; int vencio = 0;
  for (;;) {
    DWORD hay = 0; int vive = WaitForSingleObject(pi.hProcess, 40) == WAIT_TIMEOUT;
    while (PeekNamedPipe(rd, 0, 0, 0, &hay, 0) && hay) { char b[4096]; DWORD g = 0; if (!ReadFile(rd, b, hay < sizeof b ? hay : sizeof b, &g, 0) || !g) break; if (n + g < sizeof sal) { memcpy(sal + n, b, g); n += g; } }
    if (!vive) break;
    if (GetTickCount() - t0 > ms) { TerminateProcess(pi.hProcess, 99); WaitForSingleObject(pi.hProcess, 3000); vencio = 1; break; }
  }
  sal[n] = 0; GetExitCodeProcess(pi.hProcess, &rc); CloseHandle(pi.hProcess); CloseHandle(pi.hThread); CloseHandle(rd);
  anotar("\r\n===== ORDENES =====\r\n", 0); anotar(orden, 0); anotar("===== RESPUESTA =====\r\n", 0); anotar(sal, n);
  char f[64]; int k = snprintf(f, sizeof f, "\r\n===== CODIGO %d%s =====\r\n", (int)rc, vencio ? " (tiempo vencido)" : ""); anotar(f, (DWORD)k);
  return vencio ? -1 : (int)rc;
}

/* «4002201C = FFFFFF00» → valor */
static int leido(const char *dir, unsigned *v) {
  const char *p = sal; char pat[16]; snprintf(pat, sizeof pat, "%s = ", dir);
  while ((p = strstr(p, pat))) { p += strlen(pat); int a = hexn(p, 4), b = a < 0 ? -1 : hexn(p + 4, 4); if (a >= 0 && b >= 0) { *v = (unsigned)a << 16 | (unsigned)b; return 1; } }
  return 0;
}
static int traer(const wchar_t *nom) {
  wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\%ls", E.dir, nom);
  HANDLE h = CreateFileW(r, GENERIC_READ, FILE_SHARE_READ, 0, OPEN_EXISTING, 0, 0); if (h == INVALID_HANDLE_VALUE) return 0;
  DWORD n = 0; int ok = ReadFile(h, lee, TAM, &n, 0) && n == TAM; CloseHandle(h); return ok;
}
static void borrar(const wchar_t *nom) { wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\%ls", E.dir, nom); DeleteFileW(r); }

static const char MIRAR[] = "h\r\nmem32 0x40015800 1\r\nmem32 0x4002201C 1\r\ng\r\nqc\r\n";
static int mal(int paso, int f, Aviso a) { E.paso[paso] = P_MAL; E.falla = f; a(L""); return 0; }

/* pasos 2 a 4. Devuelve el nivel de protección (0, 1, 2) o −1 */
static int mirar(Aviso a) {
  unsigned id = 0, obr = 0;
  E.paso[PASO_SONDA] = P_VA; a(D(L"Buscando el J-Link…", L"Looking for the J-Link…"));
  correr(MIRAR, 1, 40000);
  char *p = strstr(sal, "S/N:"), *v = strstr(sal, "VTref=");
  if (!p && !v) { mal(PASO_SONDA, F_SIN_SONDA, a); return -1; }
  if (p) { p += 4; while (*p == ' ') p++; int i = 0; while (i < 23 && *p > ' ') E.serie[i++] = *p++; E.serie[i] = 0; }
  E.paso[PASO_SONDA] = P_BIEN;
  E.volt = v ? atof(v + 6) : 0;
  if (E.volt < 2.4) { mal(PASO_PLACA, F_SIN_CORRIENTE, a); return -1; }
  E.paso[PASO_PLACA] = P_BIEN;
  if (!leido("4002201C", &obr)) { mal(PASO_CHIP, F_SIN_CHIP, a); return -1; }
  if (!leido("40015800", &id) || (id & 0xFFF) != 0x440) { mal(PASO_CHIP, F_OTRO_CHIP, a); return -1; }
  int n = (int)(obr >> 1) & 3; return n > 1 ? 2 : n;
}

int comprobar(Aviso a) {
  for (int i = 0; i < PASOS; i++) E.paso[i] = P_NADA;
  E.falla = F_NADA; E.chip = CH_NADA; E.serie[0] = E.version[0] = 0; E.volt = 0; E.respaldo[0] = 0;
  if (!buscar_segger()) return mal(PASO_SEGGER, F_SIN_SEGGER, a);
  E.paso[PASO_SEGGER] = P_BIEN;
  int n = mirar(a); if (n < 0) return 0;
  if (n == 2) return mal(PASO_CHIP, F_NIVEL2, a);
  E.paso[PASO_CHIP] = P_VA; a(D(L"Leyendo el chip…", L"Reading the chip…"));
  if (n == 1) E.chip = CH_FABRICA;
  else {
    char o[256]; snprintf(o, sizeof o, "h\r\nsavebin \"%ls\\leido.bin\" 0x08000000 0x10000\r\ng\r\nqc\r\n", E.dir);
    borrar(L"leido.bin"); correr(o, 1, 60000);
    if (!traer(L"leido.bin")) return mal(PASO_CHIP, F_SIN_CHIP, a);
    unsigned i = 0; while (i < TAM && lee[i] == 0xFF) i++;
    if (i == TAM) E.chip = CH_VACIO;
    else {
      static const char m[] = "TRIGGER LAB "; E.chip = CH_OTRO;
      for (i = 0; i + 40 < TAM; i++) if (!memcmp(lee + i, m, sizeof m - 1) && lee[i + 12] >= '0' && lee[i + 12] <= '9') {
        int k = 0; while (k < 15 && ((lee[i + 12 + k] >= '0' && lee[i + 12 + k] <= '9') || lee[i + 12 + k] == '.')) { E.version[k] = (char)lee[i + 12 + k]; k++; }
        E.version[k] = 0; E.chip = CH_PROPIO; break;
      }
      if (E.chip == CH_OTRO) {   /* sin protección y con otro programa: se guarda una copia antes de tocar nada */
        SYSTEMTIME t; GetLocalTime(&t); wchar_t de[MAX_PATH]; _snwprintf(de, MAX_PATH, L"%ls\\leido.bin", E.dir);
        _snwprintf(E.respaldo, MAX_PATH, L"%ls\\respaldo-%04d%02d%02d-%02d%02d%02d.bin", E.dir, t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond);
        if (!CopyFileW(de, E.respaldo, TRUE)) return mal(PASO_CHIP, F_ARCHIVO, a);
      }
    }
  }
  E.paso[PASO_CHIP] = P_BIEN; a(L""); return 1;
}

/* Quita la protección de fábrica (RM0360, «Read protection»): borra las opciones y pone RDP = 0xAA. El chip borra
   solo toda su memoria de programa al hacerlo. Si se corta a la mitad queda como estaba, protegido, y se puede repetir. */
static const char LIBERAR[] =
  "h\r\n"
  "w4 0x40022004 45670123\r\nw4 0x40022004 CDEF89AB\r\n"     /* FLASH_KEYR */
  "w4 0x40022008 45670123\r\nw4 0x40022008 CDEF89AB\r\n"     /* FLASH_OPTKEYR */
  "w4 0x40022010 00000220\r\nw4 0x40022010 00000260\r\nsleep 200\r\n"   /* OPTWRE+OPTER, +STRT */
  "w4 0x40022010 00000210\r\nw2 0x1FFFF800 00AA\r\nsleep 1500\r\n"      /* OPTWRE+OPTPG, RDP = AA */
  "w4 0x40022010 00002200\r\nsleep 300\r\nqc\r\n";                       /* OBL_LAUNCH: relee las opciones y reinicia */

int grabar(Aviso a, int acepta_borrar) {
  E.falla = F_NADA;
  int n = mirar(a); if (n < 0) return 0;
  if (n == 2) return mal(PASO_CHIP, F_NIVEL2, a);
  if ((n == 1 || E.chip == CH_FABRICA || E.chip == CH_OTRO) && !acepta_borrar) return 0;
  E.paso[PASO_CHIP] = P_VA;
  if (n == 1) {
    a(D(L"Quitando la protección de fábrica…", L"Removing the factory protection…"));
    correr(LIBERAR, 0, 60000);
    for (int i = 0; i < 3; i++) { Sleep(700); n = mirar(a); if (n == 0) break; }
    if (n != 0) return mal(PASO_CHIP, F_SIGUE_PROTEGIDO, a);
    E.falla = F_NADA; E.chip = CH_VACIO; E.paso[PASO_CHIP] = P_VA;
  }
  a(D(L"Grabando y comprobando. No desconecte nada…", L"Flashing and checking. Do not unplug anything…"));
  char o[512]; snprintf(o, sizeof o, "h\r\nloadfile \"%ls\\trigger-lab-completo.hex\"\r\nsavebin \"%ls\\grabado.bin\" 0x08000000 0x10000\r\nr\r\ng\r\nqc\r\n", E.dir, E.dir);
  borrar(L"grabado.bin");
  int rc = correr(o, 1, 180000), hay = traer(L"grabado.bin");
  if (!hay) return mal(PASO_CHIP, F_GRABAR, a);
  /* no se confía en el mensaje del J-Link: se compara cada byte leído del chip con el archivo */
  for (unsigned i = 0; i < TAM; i++) if (pone[i] && lee[i] != img[i]) return mal(PASO_CHIP, F_VERIFICAR, a);
  if (rc != 0) anotar("(el J-Link devolvio error, pero lo leido del chip es correcto)\r\n", 0);
  E.chip = CH_PROPIO; E.paso[PASO_CHIP] = P_BIEN; a(L""); return 1;
}
