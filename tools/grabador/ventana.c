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
  static const wchar_t *tit[] = { L"Programa J-Link de SEGGER", L"J-Link conectado a la PC", L"Corriente en la placa", L"Chip del YC600" };
  static const wchar_t *esp[] = { L"Tiene que estar instalado en esta PC", L"Con su cable USB", L"3,3 V en el hilo +", L"STM32F030C8" };
  *t = tit[i]; wcscpy(s, esp[i]);
  int p = E.paso[i];
  if (i == PASO_SEGGER) { if (p == P_BIEN) { const wchar_t *a = wcsstr(E.jlink, L"SEGGER\\"); wcscpy(s, a ? a + 7 : L"Instalado"); wchar_t *b = wcschr(s, L'\\'); if (b) *b = 0; } if (p == P_MAL) wcscpy(s, L"No está instalado"); }
  if (i == PASO_SONDA) { if (p == P_BIEN) { if (E.serie[0]) _snwprintf(s, 200, L"Conectado, n.º %hs", E.serie); else wcscpy(s, L"Conectado"); } if (p == P_MAL) wcscpy(s, L"No aparece"); }
  if (i == PASO_PLACA && p) { _snwprintf(s, 200, L"%.2f V en el hilo +", E.volt); wchar_t *c = wcschr(s, L'.'); if (c) *c = L','; }
  if (i == PASO_CHIP) {
    if (p == P_BIEN) { if (E.chip == CH_FABRICA) wcscpy(s, L"Con el firmware de fábrica, protegido"); if (E.chip == CH_VACIO) wcscpy(s, L"Vacío, listo para grabar"); if (E.chip == CH_OTRO) wcscpy(s, L"Con otro firmware"); if (E.chip == CH_PROPIO) { if (E.version[0]) _snwprintf(s, 200, L"Con Trigger Lab %hs", E.version); else _snwprintf(s, 200, L"Con Trigger Lab %ls", VER); } }
    if (p == P_VA) wcscpy(s, L"Trabajando…");
    if (p == P_MAL) wcscpy(s, E.falla == F_SIN_CHIP ? L"No responde" : E.falla == F_OTRO_CHIP ? L"No es un STM32F030C8" : L"No se pudo grabar");
  }
}

/* el mensaje grande: qué hacer ahora */
static void mensaje(const wchar_t **t, wchar_t *m) {
  if (!archivo_ok) { *t = L"Este programa está dañado"; wcscpy(m, L"Descárguelo otra vez. No se grabó nada."); return; }
  if (haciendo) { *t = fase[0] ? fase : L"Comprobando…"; wcscpy(m, haciendo == H_GRABAR ? L"Tarda menos de un minuto. No quite el J-Link: también le da la corriente a la placa." : L""); return; }
  if (grabado) { *t = L"Listo: el YC600 ya tiene Trigger Lab"; wcscpy(m, L"1.  Quite el J-Link.\n2.  Encienda el YC600 con su fuente. Tiene que salir el logo de Trigger Lab.\n3.  De aquí en adelante no necesita el J-Link: con la fuente puesta conecte el USB, abra Trigger Lab Studio y presione Conectar. Si hay una versión nueva aparece el botón Actualizar."); return; }
  switch (E.falla) {
    case F_SIN_SEGGER: *t = L"Falta el programa de SEGGER"; wcscpy(m, L"Es gratis. En la página de SEGGER baje «J-Link Software and Documentation Pack» para Windows, instálelo y vuelva a presionar Comprobar."); return;
    case F_SIN_SONDA: *t = L"No aparece el J-Link"; wcscpy(m, L"Conéctelo a la PC por USB. La primera vez espere a que Windows lo reconozca. Si J-Flash u otro programa lo está usando, ciérrelo."); return;
    case F_SIN_CORRIENTE: *t = L"No llega corriente a la placa"; wcscpy(m, L"Tiene que venir del J-Link por el hilo rojo, a la pata cuadrada del +. Revise ese hilo y el negro. Algunos J-Link no entregan 3,3 V, solo los miden: con esos la placa no enciende. No conecte la fuente de 12 V."); return;
    case F_SIN_CHIP: *t = L"El chip no responde"; wcscpy(m, L"Revise que SWDIO esté en la pata 2 y SWCLK en la 3: es fácil ponerlos al revés, y no se daña nada. Después revise el hilo negro y que los cuatro hagan buen contacto."); return;
    case F_OTRO_CHIP: *t = L"Este equipo tiene otro chip"; wcscpy(m, L"Trigger Lab está hecho para el YC600 con STM32F030C8. No se grabó nada y el equipo queda como estaba."); return;
    case F_NIVEL2: *t = L"Este chip no se puede volver a grabar"; wcscpy(m, L"Tiene la protección permanente (nivel 2). No se grabó nada y el equipo queda como estaba."); return;
    case F_SIGUE_PROTEGIDO: *t = L"Falta un paso: apagar y encender"; wcscpy(m, L"El chip no confirmó que se quitó la protección. Desconecte el J-Link de la PC, espere 5 segundos, conéctelo y presione Comprobar otra vez."); return;
    case F_GRABAR: *t = L"No se pudo grabar"; wcscpy(m, L"Se perdió la conexión a mitad de camino. Revise los hilos y repita: el chip se puede grabar otra vez las veces que haga falta."); return;
    case F_VERIFICAR: *t = L"Lo grabado no coincide"; wcscpy(m, L"Casi siempre es un hilo flojo o muy largo. Revise la conexión y grabe otra vez."); return;
    case F_ARCHIVO: *t = L"No se pudo guardar la copia"; wcscpy(m, L"El chip tiene otro firmware y no se pudo respaldar en el disco. No se grabó nada."); return;
  }
  if (listo) switch (E.chip) {
    case CH_FABRICA: *t = L"Todo conectado. Lea esto antes de grabar"; wcscpy(m, L"Este YC600 tiene el firmware de fábrica. Al grabar Trigger Lab se borra para siempre: viene protegido y no se puede copiar antes. Los 100 patrones guardados en el equipo no se tocan."); return;
    case CH_OTRO: *t = L"Todo conectado. Hay otro firmware"; _snwprintf(m, 600, L"Al grabar se reemplaza. Se guardó una copia en\n%ls", E.respaldo); return;
    case CH_PROPIO: *t = L"Este YC600 ya tiene Trigger Lab"; wcscpy(m, L"No hace falta el J-Link: actualícelo por USB desde Trigger Lab Studio, con el botón Actualizar. Si no arranca, puede grabarlo de nuevo desde aquí."); return;
    default: *t = L"Todo conectado"; wcscpy(m, L"El chip está vacío. Presione Grabar."); return;
  }
  *t = L"Conecte como en la foto"; wcscpy(m, L"1.  Abra el YC600 y busque el conector de 4 patas marcado + y −.\n2.  Ponga los cuatro hilos del J-Link, guiándose por el nombre.\n3.  Conecte el J-Link a la PC. El hilo + alimenta la placa: deje la fuente de 12 V desconectada.\n4.  Presione Comprobar conexión. Todavía no se graba nada.");
}

static void pintar(HDC d) {
  RECT t = { 0, 0, P(ANCHO), P(ALTO) }; HBRUSH b = CreateSolidBrush(C_PAPEL); FillRect(d, &t, b); DeleteObject(b);
  t.bottom = P(64); b = CreateSolidBrush(C_GRAF); FillRect(d, &t, b); DeleteObject(b);
  SetBkMode(d, TRANSPARENT);
  Gp *g; GdipCreateFromHDC(d, &g); GdipSetInterpolationMode(g, 7); GdipSetPixelOffsetMode(g, 2); GdipSetSmoothingMode(g, 4);
  if (iLogo) GdipDrawImageRectI(g, iLogo, P(24), P(22), P(214), P(20));
  if (iPlaca) GdipDrawImageRectI(g, iPlaca, P(24), P(84), P(400), P(225));
  if (iCon) GdipDrawImageRectI(g, iCon, P(24), P(321), P(400), P(324));
  wchar_t v[64]; _snwprintf(v, 64, L"Primera grabación, versión %ls", VER); texto(d, fN, RGB(201,205,208), 560, 0, 408, 64, v, DT_RIGHT | DT_VCENTER | DT_SINGLELINE);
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
  const wchar_t *t = L"Comprobar conexión"; wchar_t b[64];
  if (listo && !grabado) { _snwprintf(b, 64, L"Grabar Trigger Lab %ls", VER); t = b; }
  if (E.falla == F_SIN_SEGGER && !haciendo) t = L"Ir a la página de SEGGER";
  if (grabado) t = L"Grabar otro YC600";
  if (haciendo) t = haciendo == H_GRABAR ? L"Grabando…" : L"Comprobando…";
  SetWindowTextW(bIr, t);
  int pp = pide_permiso(); ShowWindow(cAcepto, pp ? SW_SHOW : SW_HIDE);
  SetWindowTextW(cAcepto, E.chip == CH_OTRO ? L"Entiendo que se reemplaza el firmware actual" : L"Entiendo que el firmware actual se borra y no se recupera");
  EnableWindow(bIr, archivo_ok && !haciendo && (!pp || Button_GetCheck(cAcepto) == BST_CHECKED)); ShowWindow(bReg, haciendo ? SW_HIDE : SW_SHOW);
  /* con J-Link recién instalado hace falta volver a comprobar: el botón chico cambia de función */
  SetWindowTextW(bReg, E.falla == F_SIN_SEGGER || (listo && !grabado) ? L"Comprobar otra vez" : L"Ver registro");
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
      if (LOWORD(w) == B_REG && !haciendo) { if (E.falla == F_SIN_SEGGER || (listo && !grabado)) empezar(H_COMPROBAR); else { wchar_t r[MAX_PATH]; _snwprintf(r, MAX_PATH, L"%ls\\registro.txt", E.dir); if (GetFileAttributesW(r) == INVALID_FILE_ATTRIBUTES) MessageBoxW(h, L"Todavía no hay registro: se crea al comprobar la conexión.", L"Trigger Lab", MB_ICONINFORMATION); else ShellExecuteW(h, L"open", L"notepad.exe", r, 0, SW_SHOW); } }
      if (LOWORD(w) == C_ACEPTO) acomodar();
      return 0;
    case WM_CLOSE: if (haciendo == H_GRABAR) { MessageBoxW(h, L"Se está grabando el YC600. Espere a que termine.", L"Trigger Lab", MB_ICONWARNING); return 0; } DestroyWindow(h); return 0;
    case WM_DESTROY: PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(h, u, w, l);
}

int WINAPI wWinMain(HINSTANCE hi, HINSTANCE hp, PWSTR cl, int sh) {
  (void)hp; (void)cl;
  HANDLE uno = CreateMutexW(0, TRUE, L"TriggerLabGrabador"); if (uno && GetLastError() == ERROR_ALREADY_EXISTS) { HWND o = FindWindowW(L"TLGrabador", 0); if (o) { ShowWindow(o, SW_RESTORE); SetForegroundWindow(o); } return 0; }
  ULONG_PTR tk; GpIn gi = { 1, 0, 0, 0 }; GdiplusStartup(&tk, &gi, 0); CoInitialize(0); INITCOMMONCONTROLSEX ic = { sizeof ic, ICC_STANDARD_CLASSES }; InitCommonControlsEx(&ic);
  HDC d = GetDC(0); S = GetDeviceCaps(d, LOGPIXELSX); ReleaseDC(0, d);
  RECT ar; SystemParametersInfoW(SPI_GETWORKAREA, 0, &ar, 0);
  while (S > 72 && (P(ALTO) + 40 > ar.bottom - ar.top || P(ANCHO) + 16 > ar.right - ar.left)) S--;      /* pantallas chicas: entra entera */
  fT = letra(21, 700); fB = letra(16, 600); fN = letra(14, 400); fC = letra(15, 400); fNum = letra(16, 700);
  DWORD n, k, vn; const char *hx = recurso(10, &n), *sc = recurso(11, &k), *ve = recurso(12, &vn); for (DWORD i = 0; i < vn && i < 23; i++) VER[i] = (wchar_t)ve[i];
  archivo_ok = nucleo_inicio(hx, (int)n, sc, (int)k); iLogo = imagen(20); iPlaca = imagen(21); iCon = imagen(22);
  WNDCLASSW c = { 0 }; c.lpfnWndProc = proc; c.hInstance = hi; c.hCursor = LoadCursorW(0, (LPCWSTR)IDC_ARROW); c.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1)); c.lpszClassName = L"TLGrabador"; RegisterClassW(&c);
  DWORD es = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN; RECT r = { 0, 0, P(ANCHO), P(ALTO) }; AdjustWindowRect(&r, es, FALSE); int aw = r.right - r.left, ah = r.bottom - r.top;
  W = CreateWindowW(L"TLGrabador", L"Trigger Lab: grabar el YC600 por primera vez", es, ar.left + (ar.right - ar.left - aw) / 2, ar.top + max(0, (ar.bottom - ar.top - ah) / 2), aw, ah, 0, 0, hi, 0);
  cAcepto = CreateWindowW(L"BUTTON", L"Entiendo que el firmware actual se borra y no se recupera", WS_CHILD | WS_TABSTOP | BS_AUTOCHECKBOX, P(456), P(540), P(512), P(28), W, (HMENU)C_ACEPTO, hi, 0); SendMessageW(cAcepto, WM_SETFONT, (WPARAM)fB, 0);
  bIr = CreateWindowW(L"BUTTON", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, P(456), P(584), P(340), P(56), W, (HMENU)B_IR, hi, 0);
  bReg = CreateWindowW(L"BUTTON", L"", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW, P(812), P(592), P(156), P(40), W, (HMENU)B_REG, hi, 0);
  acomodar(); ShowWindow(W, sh); SetFocus(bIr);
  MSG m; while (GetMessageW(&m, 0, 0, 0) > 0) if (!IsDialogMessageW(W, &m)) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
