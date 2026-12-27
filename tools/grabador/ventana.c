/* SPDX-License-Identifier: GPL-3.0-or-later
   Trigger Lab · grabador del YC600: la ventana. La parte que habla con el J-Link está en nucleo.c */
#include "nucleo.h"
#include <windowsx.h>
#include <commctrl.h>
#include <shellapi.h>
#include <objbase.h>
#include <stdio.h>

/* lo justo de GDI+ (la cabecera de mingw es solo para C++) */
typedef void Gp; typedef struct { UINT32 v; void *cb; BOOL a, b; } GpIn;
int WINAPI GdiplusStartup(ULONG_PTR *, const GpIn *, void *);
int WINAPI GdipCreateBitmapFromStream(IStream *, Gp **);
int WINAPI GdipCreateFromHDC(HDC, Gp **);
int WINAPI GdipDeleteGraphics(Gp *);
int WINAPI GdipSetInterpolationMode(Gp *, int);
int WINAPI GdipSetSmoothingMode(Gp *, int);
int WINAPI GdipSetPixelOffsetMode(Gp *, int);
int WINAPI GdipDrawImageRectI(Gp *, Gp *, int, int, int, int);
int WINAPI GdipCreateSolidFill(UINT32, Gp **);
int WINAPI GdipDeleteBrush(Gp *);
int WINAPI GdipFillEllipseI(Gp *, Gp *, int, int, int, int);
int WINAPI GdipCreatePen1(UINT32, float, int, Gp **);
int WINAPI GdipDeletePen(Gp *);
int WINAPI GdipDrawLinesI(Gp *, Gp *, const POINT *, int);

#define ANCHO 992
#define ALTO  676
#define C_PAPEL RGB(243,243,241)
#define C_GRAF  RGB(27,29,32)
#define C_TINTA RGB(18,19,21)
#define C_TINTA2 RGB(76,79,84)
#define C_ROJO  RGB(217,20,15)
#define C_LINEA RGB(212,214,216)
enum { B_IR = 101, B_REG, C_ACEPTO, WM_CAMBIO = WM_APP + 1, WM_FIN };
enum { H_COMPROBAR = 1, H_GRABAR };

static HWND W, bIr, bReg, cAcepto; static HFONT fT, fN, fB, fC, fNum; static Gp *iLogo, *iPlaca, *iCon;
static int S = 96, haciendo, listo, grabado, archivo_ok; static wchar_t fase[120], VER[24];
#define P(x) MulDiv((x), S, 96)

static void *recurso(int id, DWORD *n) { HRSRC r = FindResourceW(0, MAKEINTRESOURCEW(id), (LPCWSTR)RT_RCDATA); *n = SizeofResource(0, r); return LockResource(LoadResource(0, r)); }
static Gp *imagen(int id) {
  DWORD n; void *d = recurso(id, &n); HGLOBAL g = GlobalAlloc(GMEM_MOVEABLE, n); memcpy(GlobalLock(g), d, n); GlobalUnlock(g);
  IStream *s; Gp *b = 0; if (CreateStreamOnHGlobal(g, TRUE, &s) == S_OK) GdipCreateBitmapFromStream(s, &b); return b;
}
static HFONT letra(int px, int peso) { return CreateFontW(-P(px), 0, 0, 0, peso, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI"); }
static void texto(HDC d, HFONT f, COLORREF c, int x, int y, int w, int h, const wchar_t *t, UINT m) { RECT r = { P(x), P(y), P(x + w), P(y + h) }; SelectObject(d, f); SetTextColor(d, c); DrawTextW(d, t, -1, &r, m | DT_NOPREFIX); }

static int pide_permiso(void) { return listo && !haciendo && !grabado && (E.chip == CH_FABRICA || E.chip == CH_OTRO); }

/* qué dice cada paso */
static void renglon(int i, const wchar_t **t, wchar_t *s) {
  const wchar_t *tit[] = { D(L"Programa J-Link de SEGGER", L"SEGGER J-Link software"), D(L"J-Link conectado a la PC", L"J-Link connected to the PC"), D(L"Corriente en la placa", L"Power on the board"), D(L"Chip del YC600", L"YC600 chip") };
  const wchar_t *esp[] = { D(L"Tiene que estar instalado en esta PC", L"It must be installed on this PC"), D(L"Con su cable USB", L"With its USB cable"), D(L"3,3 V en el hilo +", L"3.3 V on the + wire"), L"STM32F030C8" };
  *t = tit[i]; wcscpy(s, esp[i]);
  int p = E.paso[i];
  if (i == PASO_SEGGER) { if (p == P_BIEN) { const wchar_t *a = wcsstr(E.jlink, L"SEGGER\\"); wcscpy(s, a ? a + 7 : D(L"Instalado", L"Installed")); wchar_t *b = wcschr(s, L'\\'); if (b) *b = 0; } if (p == P_MAL) wcscpy(s, D(L"No está instalado", L"Not installed")); }
  if (i == PASO_SONDA) { if (p == P_BIEN) { if (E.serie[0]) _snwprintf(s, 200, D(L"Conectado, n.º %hs", L"Connected, no. %hs"), E.serie); else wcscpy(s, D(L"Conectado", L"Connected")); } if (p == P_MAL) wcscpy(s, D(L"No aparece", L"Not found")); }
  if (i == PASO_PLACA && p) { _snwprintf(s, 200, D(L"%.2f V en el hilo +", L"%.2f V on the + wire"), E.volt); wchar_t *c = wcschr(s, L'.'); if (c && !ingles) *c = L','; }
  if (i == PASO_CHIP) {
    if (p == P_BIEN) { if (E.chip == CH_FABRICA) wcscpy(s, D(L"Con el firmware de fábrica, protegido", L"With the factory firmware, protected")); if (E.chip == CH_VACIO) wcscpy(s, D(L"Vacío, listo para grabar", L"Empty, ready to flash")); if (E.chip == CH_OTRO) wcscpy(s, D(L"Con otro firmware", L"With other firmware")); if (E.chip == CH_PROPIO) { if (E.version[0]) _snwprintf(s, 200, D(L"Con Trigger Lab %hs", L"With Trigger Lab %hs"), E.version); else _snwprintf(s, 200, D(L"Con Trigger Lab %ls", L"With Trigger Lab %ls"), VER); } }
    if (p == P_VA) wcscpy(s, D(L"Trabajando…", L"Working…"));
    if (p == P_MAL) wcscpy(s, E.falla == F_SIN_CHIP ? D(L"No responde", L"No answer") : E.falla == F_OTRO_CHIP ? D(L"No es un STM32F030C8", L"Not an STM32F030C8") : D(L"No se pudo grabar", L"Could not flash"));
  }
}

/* el mensaje grande: qué hacer ahora */
static void mensaje(const wchar_t **t, wchar_t *m) {
  if (!archivo_ok) { *t = D(L"Este programa está dañado", L"This program is damaged"); wcscpy(m, D(L"Descárguelo otra vez. No se grabó nada.", L"Download it again. Nothing was flashed.")); return; }
  if (haciendo) { *t = fase[0] ? fase : D(L"Comprobando…", L"Checking…"); wcscpy(m, haciendo == H_GRABAR ? D(L"Tarda menos de un minuto. No quite el J-Link: también le da la corriente a la placa.", L"It takes less than a minute. Do not remove the J-Link: it also powers the board.") : L""); return; }
  if (grabado) { *t = D(L"Listo: el YC600 ya tiene Trigger Lab", L"Done: the YC600 now runs Trigger Lab"); wcscpy(m, D(L"1.  Quite el J-Link.\n2.  Encienda el YC600 con su fuente. Tiene que salir el logo de Trigger Lab.\n3.  De aquí en adelante no necesita el J-Link: con la fuente puesta conecte el USB, abra Trigger Lab Studio y presione Conectar. Si hay una versión nueva aparece el botón Actualizar.", L"1.  Remove the J-Link.\n2.  Turn the YC600 on with its power supply. The Trigger Lab logo should appear.\n3.  You do not need the J-Link anymore: with the supply on, plug in the USB, open Trigger Lab Studio and click Connect. If there is a new version, the Update button appears.")); return; }
  switch (E.falla) {
    case F_SIN_SEGGER: *t = D(L"Falta el programa de SEGGER", L"The SEGGER software is missing"); wcscpy(m, D(L"Es gratis. En la página de SEGGER baje «J-Link Software and Documentation Pack» para Windows, instálelo y vuelva a presionar Comprobar.", L"It is free. On the SEGGER page, download the “J-Link Software and Documentation Pack” for Windows, install it and click Check again.")); return;
    case F_SIN_SONDA: *t = D(L"No aparece el J-Link", L"J-Link not found"); wcscpy(m, D(L"Conéctelo a la PC por USB. La primera vez espere a que Windows lo reconozca. Si J-Flash u otro programa lo está usando, ciérrelo.", L"Connect it to the PC over USB. The first time, wait for Windows to recognize it. If J-Flash or another program is using it, close that program.")); return;
    case F_SIN_CORRIENTE: *t = D(L"No llega corriente a la placa", L"No power reaching the board"); wcscpy(m, D(L"Tiene que venir del J-Link por el hilo rojo, a la pata cuadrada del +. Revise ese hilo y el negro. Algunos J-Link no entregan 3,3 V, solo los miden: con esos la placa no enciende. No conecte la fuente de 12 V.", L"It must come from the J-Link through the red wire, to the square + pad. Check that wire and the black one. Some J-Links do not supply 3.3 V, they only measure it: the board will not turn on with those. Do not connect the 12 V supply.")); return;
    case F_SIN_CHIP: *t = D(L"El chip no responde", L"The chip does not answer"); wcscpy(m, D(L"Revise que SWDIO esté en la pata 2 y SWCLK en la 3: es fácil ponerlos al revés, y no se daña nada. Después revise el hilo negro y que los cuatro hagan buen contacto.", L"Check that SWDIO is on pad 2 and SWCLK on pad 3: they are easy to swap, and nothing gets damaged. Then check the black wire and that all four make good contact.")); return;
    case F_OTRO_CHIP: *t = D(L"Este equipo tiene otro chip", L"This device has a different chip"); wcscpy(m, D(L"Trigger Lab está hecho para el YC600 con STM32F030C8. No se grabó nada y el equipo queda como estaba.", L"Trigger Lab is made for the YC600 with an STM32F030C8. Nothing was flashed and the device stays as it was.")); return;
    case F_NIVEL2: *t = D(L"Este chip no se puede volver a grabar", L"This chip cannot be flashed again"); wcscpy(m, D(L"Tiene la protección permanente (nivel 2). No se grabó nada y el equipo queda como estaba.", L"It has permanent protection (level 2). Nothing was flashed and the device stays as it was.")); return;
    case F_SIGUE_PROTEGIDO: *t = D(L"Falta un paso: apagar y encender", L"One step left: power cycle"); wcscpy(m, D(L"El chip no confirmó que se quitó la protección. Desconecte el J-Link de la PC, espere 5 segundos, conéctelo y presione Comprobar otra vez.", L"The chip did not confirm that the protection was removed. Unplug the J-Link from the PC, wait 5 seconds, plug it in and click Check again.")); return;
    case F_GRABAR: *t = D(L"No se pudo grabar", L"Could not flash"); wcscpy(m, D(L"Se perdió la conexión a mitad de camino. Revise los hilos y repita: el chip se puede grabar otra vez las veces que haga falta.", L"The connection was lost halfway. Check the wires and repeat: the chip can be flashed again as many times as needed.")); return;
    case F_VERIFICAR: *t = D(L"Lo grabado no coincide", L"What was flashed does not match"); wcscpy(m, D(L"Casi siempre es un hilo flojo o muy largo. Revise la conexión y grabe otra vez.", L"It is almost always a loose or very long wire. Check the connection and flash again.")); return;
    case F_ARCHIVO: *t = D(L"No se pudo guardar la copia", L"The backup could not be saved"); wcscpy(m, D(L"El chip tiene otro firmware y no se pudo respaldar en el disco. No se grabó nada.", L"The chip has other firmware and it could not be backed up to disk. Nothing was flashed.")); return;
  }
  if (listo) switch (E.chip) {
    case CH_FABRICA: *t = D(L"Todo conectado. Lea esto antes de grabar", L"All connected. Read this before flashing"); wcscpy(m, D(L"Este YC600 tiene el firmware de fábrica. Al grabar Trigger Lab se borra para siempre: viene protegido y no se puede copiar antes. Los 100 patrones guardados en el equipo no se tocan.", L"This YC600 has the factory firmware. Flashing Trigger Lab erases it for good: it is protected and cannot be copied first. The 100 patterns stored on the device are not touched.")); return;
    case CH_OTRO: *t = D(L"Todo conectado. Hay otro firmware", L"All connected. There is other firmware"); _snwprintf(m, 600, D(L"Al grabar se reemplaza. Se guardó una copia en\n%ls", L"Flashing replaces it. A copy was saved in\n%ls"), E.respaldo); return;
    case CH_PROPIO: *t = D(L"Este YC600 ya tiene Trigger Lab", L"This YC600 already runs Trigger Lab"); wcscpy(m, D(L"No hace falta el J-Link: actualícelo por USB desde Trigger Lab Studio, con el botón Actualizar. Si no arranca, puede grabarlo de nuevo desde aquí.", L"You do not need the J-Link: update it over USB from Trigger Lab Studio, with the Update button. If it does not start, you can flash it again from here.")); return;
    default: *t = D(L"Todo conectado", L"All connected"); wcscpy(m, D(L"El chip está vacío. Presione Grabar.", L"The chip is empty. Click Flash.")); return;
  }
  *t = D(L"Conecte como en la foto", L"Connect it as in the photo"); wcscpy(m, D(L"1.  Abra el YC600 y busque el conector de 4 patas marcado + y −.\n2.  Ponga los cuatro hilos del J-Link, guiándose por el nombre.\n3.  Conecte el J-Link a la PC. El hilo + alimenta la placa: deje la fuente de 12 V desconectada.\n4.  Presione Comprobar conexión. Todavía no se graba nada.", L"1.  Open the YC600 and find the 4-hole header marked + and −.\n2.  Attach the four J-Link wires, going by their names.\n3.  Connect the J-Link to the PC. The + wire powers the board: keep the 12 V supply disconnected.\n4.  Click Check connection. Nothing is flashed yet."));
}

static void pintar(HDC d) {
  RECT t = { 0, 0, P(ANCHO), P(ALTO) }; HBRUSH b = CreateSolidBrush(C_PAPEL); FillRect(d, &t, b); DeleteObject(b);
  t.bottom = P(64); b = CreateSolidBrush(C_GRAF); FillRect(d, &t, b); DeleteObject(b);
  SetBkMode(d, TRANSPARENT);
  Gp *g; GdipCreateFromHDC(d, &g); GdipSetInterpolationMode(g, 7); GdipSetPixelOffsetMode(g, 2); GdipSetSmoothingMode(g, 4);
  if (iLogo) GdipDrawImageRectI(g, iLogo, P(24), P(22), P(214), P(20));
  if (iPlaca) GdipDrawImageRectI(g, iPlaca, P(24), P(84), P(400), P(225));
  if (iCon) GdipDrawImageRectI(g, iCon, P(24), P(321), P(400), P(324));
  wchar_t v[64]; _snwprintf(v, 64, D(L"Primera grabación, versión %ls", L"First flash, version %ls"), VER); texto(d, fN, RGB(201,205,208), 560, 0, 408, 64, v, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
  for (int i = 0; i < PASOS; i++) {
    int y = 84 + i * 54, p = E.paso[i]; const wchar_t *tt; wchar_t s[256]; renglon(i, &tt, s);
    UINT32 c = p == P_BIEN ? 0xFF0C7A43 : p == P_MAL ? 0xFFD9140F : p == P_VA ? 0xFF1B1D20 : 0xFFC9CDD0; Gp *br; GdipCreateSolidFill(c, &br); GdipFillEllipseI(g, br, P(456), P(y + 4), P(32), P(32)); GdipDeleteBrush(br);
    if (p == P_BIEN) { Gp *pe; POINT q[3] = { { P(464), P(y + 20) }, { P(470), P(y + 26) }, { P(480), P(y + 14) } }; GdipCreatePen1(0xFFFFFFFF, (float)P(3), 2, &pe); GdipDrawLinesI(g, pe, q, 3); GdipDeletePen(pe); }
    wchar_t n[4] = { p == P_BIEN ? L' ' : p == P_MAL ? L'!' : p == P_VA ? 0x2026 : (wchar_t)(L'1' + i), 0 };
    texto(d, fNum, p ? RGB(255,255,255) : C_TINTA, 456, y + 4, 32, 32, n, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
    texto(d, fB, C_TINTA, 504, y - 1, 464, 24, tt, DT_SINGLELINE); texto(d, fN, p == P_MAL ? RGB(168,13,9) : C_TINTA2, 504, y + 20, 464, 24, s, DT_SINGLELINE | DT_END_ELLIPSIS);
  }
  RECT l = { P(456), P(308), P(968), P(308) + 1 }; b = CreateSolidBrush(C_LINEA); FillRect(d, &l, b); DeleteObject(b);
  const wchar_t *tm; wchar_t m[700]; mensaje(&tm, m);
  texto(d, fT, C_TINTA, 456, 322, 512, 32, tm, DT_SINGLELINE | DT_END_ELLIPSIS); texto(d, fC, C_TINTA, 456, 360, 512, 170, m, DT_WORDBREAK);
  GdipDeleteGraphics(g);
}

static void acomodar(void) {
  const wchar_t *t = D(L"Comprobar conexión", L"Check connection"); wchar_t b[64];
  if (listo && !grabado) { _snwprintf(b, 64, D(L"Grabar Trigger Lab %ls", L"Flash Trigger Lab %ls"), VER); t = b; }
  if (E.falla == F_SIN_SEGGER && !haciendo) t = D(L"Ir a la página de SEGGER", L"Go to the SEGGER page");
  if (grabado) t = D(L"Grabar otro YC600", L"Flash another YC600");
  if (haciendo) t = haciendo == H_GRABAR ? D(L"Grabando…", L"Flashing…") : D(L"Comprobando…", L"Checking…");
  SetWindowTextW(bIr, t);
  int pp = pide_permiso(); ShowWindow(cAcepto, pp ? SW_SHOW : SW_HIDE);
  SetWindowTextW(cAcepto, E.chip == CH_OTRO ? D(L"Entiendo que se reemplaza el firmware actual", L"I understand the current firmware is replaced") : D(L"Entiendo que el firmware actual se borra y no se recupera", L"I understand the current firmware is erased for good"));
  EnableWindow(bIr, archivo_ok && !haciendo && (!pp || Button_GetCheck(cAcepto) == BST_CHECKED)); ShowWindow(bReg, haciendo ? SW_HIDE : SW_SHOW);
  /* con J-Link recién instalado hace falta volver a comprobar: el botón chico cambia de función */
  SetWindowTextW(bReg, E.falla == F_SIN_SEGGER || (listo && !grabado) ? D(L"Comprobar otra vez", L"Check again") : D(L"Ver registro", L"View log"));
  InvalidateRect(W, 0, FALSE); InvalidateRect(bIr, 0, FALSE);
}

static void aviso(const wchar_t *f) { static wchar_t c[2][120]; static int k; k ^= 1; wcsncpy(c[k], f, 119); SendMessageW(W, WM_CAMBIO, 0, (LPARAM)c[k]); }
static int acepta;
static DWORD WINAPI trabajo(void *q) { int ok = (INT_PTR)q == H_GRABAR ? grabar(aviso, acepta) : comprobar(aviso); PostMessageW(W, WM_FIN, (WPARAM)q, ok); return 0; }
static void empezar(int que) { acepta = pide_permiso() && Button_GetCheck(cAcepto) == BST_CHECKED; haciendo = que; fase[0] = 0; grabado = 0; Button_SetCheck(cAcepto, BST_UNCHECKED); acomodar(); CloseHandle(CreateThread(0, 0, trabajo, (void *)(INT_PTR)que, 0, 0)); }

static LRESULT CALLBACK proc(HWND h, UINT u, WPARAM w, LPARAM l) {
  switch (u) {
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: { PAINTSTRUCT p; HDC d = BeginPaint(h, &p), m = CreateCompatibleDC(d); HBITMAP b = CreateCompatibleBitmap(d, P(ANCHO), P(ALTO)), v = SelectObject(m, b); pintar(m); BitBlt(d, 0, 0, P(ANCHO), P(ALTO), m, 0, 0, SRCCOPY); SelectObject(m, v); DeleteObject(b); DeleteDC(m); EndPaint(h, &p); return 0; }
    case WM_CTLCOLORSTATIC: case WM_CTLCOLORBTN: { static HBRUSH b; if (!b) b = CreateSolidBrush(C_PAPEL); SetBkColor((HDC)w, C_PAPEL); SetTextColor((HDC)w, C_TINTA); return (LRESULT)b; }
    case WM_DRAWITEM: {
      DRAWITEMSTRUCT *i = (DRAWITEMSTRUCT *)l; int fuerte = i->CtlID == B_IR, no = i->itemState & ODS_DISABLED, ap = i->itemState & ODS_SELECTED; wchar_t t[80]; GetWindowTextW(i->hwndItem, t, 80);
      HBRUSH f = CreateSolidBrush(C_PAPEL); FillRect(i->hDC, &i->rcItem, f); DeleteObject(f);
      if (fuerte) { int k = P(9); RECT r = i->rcItem; POINT p[4] = { { k, 0 }, { r.right - 1, 0 }, { r.right - 1 - k, r.bottom - 1 }, { 0, r.bottom - 1 } }; COLORREF c = no ? RGB(201,205,208) : ap ? RGB(168,13,9) : C_ROJO; HBRUSH b = CreateSolidBrush(c); HPEN pe = CreatePen(PS_SOLID, 1, c); SelectObject(i->hDC, b); SelectObject(i->hDC, pe); Polygon(i->hDC, p, 4); SelectObject(i->hDC, GetStockObject(NULL_BRUSH)); SelectObject(i->hDC, GetStockObject(NULL_PEN)); DeleteObject(b); DeleteObject(pe); }
      SetBkMode(i->hDC, TRANSPARENT); SetTextColor(i->hDC, fuerte ? (no ? C_TINTA2 : RGB(255,255,255)) : C_TINTA); SelectObject(i->hDC, fuerte ? fB : fN); DrawTextW(i->hDC, t, -1, &i->rcItem, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
      if (!fuerte) { SIZE z; GetTextExtentPoint32W(i->hDC, t, (int)wcslen(t), &z); RECT s = { (i->rcItem.right - z.cx) / 2, (i->rcItem.bottom + z.cy) / 2, (i->rcItem.right + z.cx) / 2, (i->rcItem.bottom + z.cy) / 2 + 1 }; HBRUSH b = CreateSolidBrush(C_TINTA); FillRect(i->hDC, &s, b); DeleteObject(b); }
      if ((i->itemState & ODS_FOCUS) && !(i->itemState & ODS_NOFOCUSRECT)) { RECT r = i->rcItem; InflateRect(&r, -P(4), -P(4)); SetTextColor(i->hDC, 0); DrawFocusRect(i->hDC, &r); }
      return TRUE; }
    case WM_CAMBIO: wcscpy(fase, (wchar_t *)l); InvalidateRect(h, 0, FALSE); return 0;
    case WM_FIN: {
      int que = (int)w; haciendo = 0;
      if (que == H_COMPROBAR) listo = (int)l; else { grabado = (int)l; listo = 0; if (!l && E.falla == F_NADA) { empezar(H_COMPROBAR); return 0; } }   /* cambió la placa: se mira de nuevo */
      acomodar(); SetFocus(IsWindowVisible(cAcepto) ? cAcepto : bIr); return 0; }
    case WM_COMMAND:
      if (LOWORD(w) == B_IR && !haciendo) { if (E.falla == F_SIN_SEGGER) ShellExecuteW(h, L"open", L"https://www.segger.com/downloads/jlink/", 0, 0, SW_SHOW); else if (grabado) { grabado = listo = 0; for (int i = 1; i < PASOS; i++) E.paso[i] = P_NADA; acomodar(); } else empezar(listo ? H_GRABAR : H_COMPROBAR); }
      if (LOWORD(w) == B_REG && !haciendo) { if (E.falla == F_SIN_SEGGER || (listo && !grabado)) empezar(H_COMPROBAR); else { wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\registro.txt", E.dir); if (GetFileAttributesW(r) == INVALID_FILE_ATTRIBUTES) MessageBoxW(h, D(L"Todavía no hay registro: se crea al comprobar la conexión.", L"There is no log yet: it is created when you check the connection."), L"Trigger Lab", MB_ICONINFORMATION); else ShellExecuteW(h, L"open", L"notepad.exe", r, 0, SW_SHOW); } }
      if (LOWORD(w) == C_ACEPTO) acomodar();
      return 0;
    case WM_CLOSE: if (haciendo == H_GRABAR) { MessageBoxW(h, D(L"Se está grabando el YC600. Espere a que termine.", L"The YC600 is being flashed. Wait until it finishes."), L"Trigger Lab", MB_ICONWARNING); return 0; } DestroyWindow(h); return 0;
    case WM_DESTROY: PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(h, u, w, l);
}

int WINAPI wWinMain(HINSTANCE hi, HINSTANCE hp, PWSTR cl, int sh) {
  (void)hp; (void)cl;
  idioma();
  HANDLE uno = CreateMutexW(0, TRUE, L"TriggerLabGrabador"); if (uno && GetLastError() == ERROR_ALREADY_EXISTS) { HWND o = FindWindowW(L"TLGrabador", 0); if (o) { ShowWindow(o, SW_RESTORE); SetForegroundWindow(o); } return 0; }
  ULONG_PTR tk; GpIn gi = { 1, 0, 0, 0 }; GdiplusStartup(&tk, &gi, 0); CoInitialize(0); INITCOMMONCONTROLSEX ic = { sizeof ic, ICC_STANDARD_CLASSES }; InitCommonControlsEx(&ic);
  HDC d = GetDC(0); S = GetDeviceCaps(d, LOGPIXELSX); ReleaseDC(0, d);
  RECT ar; SystemParametersInfoW(SPI_GETWORKAREA, 0, &ar, 0);
  while (S > 72 && (P(ALTO) + 40 > ar.bottom - ar.top || P(ANCHO) + 16 > ar.right - ar.left)) S--;      /* pantallas chicas: entra entera */
  fT = letra(21, 700); fB = letra(16, 600); fN = letra(14, 400); fC = letra(15, 400); fNum = letra(16, 700);
  DWORD n, k, vn; const char *hx = recurso(10, &n), *sc = recurso(11, &k), *ve = recurso(12, &vn); for (DWORD i = 0; i < vn && i < 23; i++) VER[i] = (wchar_t)ve[i];
  archivo_ok = nucleo_inicio(hx, (int)n, sc, (int)k); iLogo = imagen(20); iPlaca = imagen(ingles ? 23 : 21); iCon = imagen(ingles ? 24 : 22);
  WNDCLASSW c = { 0 }; c.lpfnWndProc = proc; c.hInstance = hi; c.hCursor = LoadCursorW(0, (LPCWSTR)IDC_ARROW); c.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1)); c.lpszClassName = L"TLGrabador"; RegisterClassW(&c);
  DWORD es = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN; RECT r = { 0, 0, P(ANCHO), P(ALTO) }; AdjustWindowRect(&r, es, FALSE); int aw = r.right - r.left, ah = r.bottom - r.top;
  W = CreateWindowW(L"TLGrabador", D(L"Trigger Lab: grabar el YC600 por primera vez", L"Trigger Lab: flash the YC600 for the first time"), es, ar.left + (ar.right - ar.left - aw) / 2, ar.top + max(0, (ar.bottom - ar.top - ah) / 2), aw, ah, 0, 0, hi, 0);
  cAcepto = CreateWindowW(L"BUTTON", D(L"Entiendo que el firmware actual se borra y no se recupera", L"I understand the current firmware is erased for good"), WS_CHILD | WS_TABSTOP | BS_AUTOCHECKBOX, P(456), P(540), P(512), P(28), W, (HMENU)C_ACEPTO, hi, 0); SendMessageW(cAcepto, WM_SETFONT, (WPARAM)fB, 0);
  bIr = CreateWindowW(L"BUTTON", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, P(456), P(584), P(340), P(56), W, (HMENU)B_IR, hi, 0);
  bReg = CreateWindowW(L"BUTTON", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, P(812), P(592), P(156), P(40), W, (HMENU)B_REG, hi, 0);
  acomodar(); ShowWindow(W, sh); SetFocus(bIr);
  MSG m; while (GetMessageW(&m, 0, 0, 0) > 0) if (!IsDialogMessageW(W, &m)) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
