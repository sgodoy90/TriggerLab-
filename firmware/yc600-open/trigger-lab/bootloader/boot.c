/*
 * Trigger Lab · cargador por USB (bootloader) para el YC600 (STM32F030C8)
 *
 * Mapa de la flash (64 KB, páginas de 1 KB):
 *   0x08000000–0x08001FFF  este cargador (8 KB, no se borra nunca desde el USB)
 *   0x08002000–0x0800FBFF  firmware Trigger Lab (55 KB)
 *   0x0800FC00–0x0800FFFF  registro de validez: {'TLAP', largo, crc32, ~'TLAP'}
 *
 * Al encender: si el registro es correcto y el CRC del firmware coincide, salta al firmware.
 * Se queda en el cargador si: el firmware no es válido, el firmware pidió actualizar (palabra mágica
 * en RAM, orden BOOT), o al encender se mantienen OK + STOP.
 *
 * Protocolo (texto, 115200 8N1, una orden por línea):
 *   ?                          -> TLBOOT 1.0 app=<0|1> base=08002000 size=56320
 *   E                          -> borra firmware y registro           -> OK E
 *   W <dir> <hex> <crc32>      -> escribe hasta 256 bytes y verifica  -> OK W <dir> | ERR ...
 *   F <largo> <crc32>          -> comprueba el CRC y escribe registro  -> OK F | ERR crc <calc>
 *   G                          -> arranca el firmware                   -> OK G
 * Licencia: GPL-3.0 (ver LICENSE en la raíz del repositorio).
 */
#include <stdint.h>
#ifndef REG
#define REG(a) (*(volatile uint32_t *)(a))
#define REG16(a) (*(volatile uint16_t *)(a))
#endif
#define RCC 0x40021000u
#define FLASHR 0x40022000u
#define USART1 0x40013800u
#define GA 0x48000000u
#define GB 0x48000400u
#define SPI2 0x40003800u
#define APP_BASE 0x08002000u
#define APP_SIZE 0xDC00u
#define REC_ADDR 0x0800FC00u
#define REC_MAGIC 0x50414C54u            /* "TLAP" */
#define BOOT_FLAG (*(volatile uint32_t *)0x200000C0u)
#define BOOT_MAGIC 0xB007B007u

/* división por software (el Cortex-M0 no la tiene) */
typedef struct { uint32_t q, r; } udm_t;
static udm_t udivmod(uint32_t n, uint32_t d) {
  udm_t o = {0, 0};
  if (!d) return o;
  for (int i = 31; i >= 0; i--) { o.r = (o.r << 1) | ((n >> i) & 1u); if (o.r >= d) { o.r -= d; o.q |= 1u << i; } }
  return o;
}
uint32_t __aeabi_uidiv(uint32_t n, uint32_t d) { return udivmod(n, d).q; }
uint64_t __aeabi_uidivmod(uint32_t n, uint32_t d) { udm_t o = udivmod(n, d); return ((uint64_t)o.r << 32) | o.q; }
static void delay(uint32_t n) { for (volatile uint32_t i = 0; i < n; i++) {} }
static void pmode(uint32_t port, uint32_t n, uint32_t mode, uint32_t pull) {
  REG(port + 0x0C) = (REG(port + 0x0C) & ~(3u << (2 * n))) | (pull << (2 * n));
  REG(port + 0x00) = (REG(port + 0x00) & ~(3u << (2 * n))) | (mode << (2 * n));
}
static void pset(uint32_t port, uint32_t n, int v) { REG(port + 0x18) = v ? (1u << n) : (1u << (n + 16)); }

/* ---- CRC32 (el mismo que zlib), tabla de 16 entradas ---- */
static const uint32_t CT[16] = {0x00000000, 0x1DB71064, 0x3B6E20C8, 0x26D930AC, 0x76DC4190, 0x6B6B51F4, 0x4DB26158, 0x5005713C,
                                0xEDB88320, 0xF00F9344, 0xD6D6A3E8, 0xCB61B38C, 0x9B64C2B0, 0x86D3D2D4, 0xA00AE278, 0xBDBDF21C};
static uint32_t crc32(const uint8_t *p, uint32_t n) {
  uint32_t c = 0xFFFFFFFFu;
  while (n--) { c ^= *p++; c = (c >> 4) ^ CT[c & 15u]; c = (c >> 4) ^ CT[c & 15u]; }
  return ~c;
}
static int app_valid(void) {
  const uint32_t *r = (const uint32_t *)REC_ADDR;
  if (r[0] != REC_MAGIC || r[3] != ~REC_MAGIC || r[1] < 8u || r[1] > APP_SIZE) return 0;
  uint32_t sp = *(const uint32_t *)APP_BASE, pc = *(const uint32_t *)(APP_BASE + 4);
  if ((sp & 0xFFFF0000u) != 0x20000000u || pc < APP_BASE || pc >= APP_BASE + APP_SIZE) return 0;
  return crc32((const uint8_t *)APP_BASE, r[1]) == r[2];
}
static void jump_app(void) {
  REG(0xE000E010u) = 0;                                       /* SysTick apagado */
  REG(0xE000E180u) = 0xFFFFFFFFu;                             /* NVIC: todo apagado */
  REG(0xE000E280u) = 0xFFFFFFFFu;
  uint32_t sp = *(const uint32_t *)APP_BASE, pc = *(const uint32_t *)(APP_BASE + 4);
#ifndef HOSTSIM
  __asm volatile("msr msp, %0\n bx %1\n" ::"r"(sp), "r"(pc));
#else
  (void)sp; (void)pc;
#endif
  for (;;) {}
}

/* ---- USART1 (PA9/PA10), por sondeo ---- */
static void uputc(char c) { while (!(REG(USART1 + 0x1C) & (1u << 7))) {} REG(USART1 + 0x28) = (uint8_t)c; }
static void uputs(const char *s) { while (*s) uputc(*s++); }
static void uhex(uint32_t v, int d) { for (int i = d - 1; i >= 0; i--) uputc("0123456789ABCDEF"[(v >> (4 * i)) & 15u]); }
static void udec(uint32_t v) { char b[11]; int i = 0; do { b[i++] = (char)('0' + v % 10u); v /= 10u; } while (v); while (i) uputc(b[--i]); }
static int ugetc(void) {
  uint32_t isr = REG(USART1 + 0x1C);
  if (isr & (1u << 3)) REG(USART1 + 0x20) = 1u << 3;           /* desborde */
  if (!(isr & (1u << 5))) return -1;
  return (int)(REG(USART1 + 0x24) & 0xFFu);
}

/* ---- flash ---- */
static void fl_unlock(void) { if (REG(FLASHR + 0x10) & (1u << 7)) { REG(FLASHR + 0x04) = 0x45670123u; REG(FLASHR + 0x04) = 0xCDEF89ABu; } }
static void fl_lock(void) { REG(FLASHR + 0x10) |= 1u << 7; }
static void fl_wait(void) { while (REG(FLASHR + 0x0C) & 1u) {} REG(FLASHR + 0x0C) = (1u << 5) | (1u << 4) | (1u << 2); }
static void fl_erase(uint32_t a) {
  fl_wait();
  REG(FLASHR + 0x10) |= 1u << 1;                               /* PER */
  REG(FLASHR + 0x14) = a;
  REG(FLASHR + 0x10) |= 1u << 6;                               /* STRT */
  fl_wait();
  REG(FLASHR + 0x10) &= ~(1u << 1);
}
static int fl_write(uint32_t a, const uint8_t *d, uint32_t n) {
  REG(FLASHR + 0x10) |= 1u << 0;                               /* PG */
  for (uint32_t i = 0; i < n; i += 2) {
    REG16(a + i) = (uint16_t)(d[i] | (d[i + 1] << 8));
    fl_wait();
  }
  REG(FLASHR + 0x10) &= ~1u;
  for (uint32_t i = 0; i < n; i++) if (*(const volatile uint8_t *)(a + i) != d[i]) return 0;
  return 1;
}

/* ---- pantalla: fondo, logo y barra de progreso (SPI2 por hardware) ---- */
#include "../logo.h"
#define C_BG 0x0882u
#define C_ACC 0xFD84u
#define C_LINE 0x2167u
#define C_RED 0xE000u
#define C_WHITE 0xE75Eu
static void spi(uint8_t b) { while (!(REG(SPI2 + 0x08) & 2u)) {} *(volatile uint8_t *)(SPI2 + 0x0C) = b; }
static void spi_idle(void) { while (REG(SPI2 + 0x08) & ((3u << 11) | (1u << 7))) {} }
static void dc(int v) { spi_idle(); pset(GA, 8, v); }
static void cs(int v) { spi_idle(); pset(GB, 14, v); }
static void cmd(uint8_t c) { dc(0); spi(c); dc(1); }
static void win(uint32_t x0, uint32_t y0, uint32_t x1, uint32_t y1) {
  cs(0);
  cmd(0x2A); spi(0); spi((uint8_t)(x0 + 1)); spi(0); spi((uint8_t)(x1 + 1));
  cmd(0x2B); spi(0); spi((uint8_t)(y0 + 2)); spi(0); spi((uint8_t)(y1 + 2));
  cmd(0x2C);
}
static void fill(uint32_t x, uint32_t y, uint32_t w, uint32_t h, uint16_t c) {
  win(x, y, x + w - 1, y + h - 1);
  for (uint32_t i = 0; i < w * h; i++) { spi((uint8_t)(c >> 8)); spi((uint8_t)c); }
  cs(1);
}
static void lcd(void) {
  REG(RCC + 0x1C) |= 1u << 14;
  REG(GB + 0x24) &= ~((0xFu << 20) | (0xFu << 28));
  pmode(GB, 12, 1, 0); pmode(GB, 14, 1, 0); pmode(GA, 8, 1, 0);
  pmode(GB, 13, 2, 0); pmode(GB, 15, 2, 0);
  REG(SPI2 + 0x00) = 0;
  REG(SPI2 + 0x04) = (7u << 8) | (1u << 12);
  REG(SPI2 + 0x00) = (1u << 15) | (1u << 14) | (1u << 9) | (1u << 8) | (1u << 3) | (1u << 2) | (1u << 6);
  pset(GB, 14, 1);
  pset(GB, 12, 0); delay(40000); pset(GB, 12, 1); delay(500000);
  cs(0); cmd(0x11); cs(1); delay(500000);
  cs(0); cmd(0x3A); spi(0x05); cmd(0x36); spi(0xA0); cmd(0x20); cmd(0x13); cs(1);
  fill(0, 0, 160, 128, C_BG);
  cs(0); cmd(0x29); cs(1);
  win((160 - LOGO_MW) / 2, 18, (160 - LOGO_MW) / 2 + LOGO_MW - 1, 18 + LOGO_MH - 1);
  for (uint32_t i = 0; i < LOGO_MW * LOGO_MH; i++) {
    uint8_t m = (uint8_t)(0x80u >> (i & 7u)); uint16_t c = (LOGO_MARK_RED[i >> 3] & m) ? C_RED : (LOGO_MARK_WHT[i >> 3] & m) ? C_WHITE : C_BG;
    spi((uint8_t)(c >> 8)); spi((uint8_t)c);
  }
  cs(1);
  fill(20, 96, 120, 6, C_LINE);
}
static void bar(uint32_t done, uint32_t total) { uint32_t w = total ? done * 120u / total : 0; if (w > 120u) w = 120u; if (w) fill(20, 96, w, 6, C_ACC); }

/* ---- órdenes ---- */
static int hexv(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'A' && c <= 'F' ? c - 'A' + 10 : c >= 'a' && c <= 'f' ? c - 'a' + 10 : -1; }
static const char *hexnum(const char *s, uint32_t *v) { uint32_t x = 0; int d; while ((d = hexv(*s)) >= 0) { x = (x << 4) | (uint32_t)d; s++; } *v = x; while (*s == ' ') s++; return s; }
static const char *decnum(const char *s, uint32_t *v) { uint32_t x = 0; while (*s >= '0' && *s <= '9') { x = x * 10u + (uint32_t)(*s - '0'); s++; } *v = x; while (*s == ' ') s++; return s; }
static uint8_t buf[256];
static uint32_t written = 0;
static void handle(char *l) {
  if (l[0] == '?') { uputs("TLBOOT 1.0 app="); uputc(app_valid() ? '1' : '0'); uputs(" base=08002000 size="); udec(APP_SIZE); uputs("\r\n"); return; }
  if (l[0] == 'E' && l[1] == 0) {
    fl_unlock();
    fl_erase(REC_ADDR);                                         /* primero el registro: si se corta, queda inválido */
    for (uint32_t a = APP_BASE; a < APP_BASE + APP_SIZE; a += 1024u) { fl_erase(a); bar(a - APP_BASE, APP_SIZE * 2u); }
    fl_lock(); written = 0;
    uputs("OK E\r\n"); return;
  }
  if (l[0] == 'W' && l[1] == ' ') {
    uint32_t a, crc, n = 0; const char *s = hexnum(l + 2, &a);
    while (hexv(s[0]) >= 0 && hexv(s[1]) >= 0 && n < 256u) { buf[n++] = (uint8_t)((hexv(s[0]) << 4) | hexv(s[1])); s += 2; }
    while (*s == ' ') s++;
    hexnum(s, &crc);
    if (!n || (n & 1u) || (a & 1u) || a < APP_BASE || a + n > APP_BASE + APP_SIZE) { uputs("ERR rango\r\n"); return; }
    if (crc32(buf, n) != crc) { uputs("ERR crc linea\r\n"); return; }
    for (uint32_t i = 0; i < n; i++) if (*(const volatile uint8_t *)(a + i) != 0xFFu) { uputs("ERR no borrado\r\n"); return; }
    fl_unlock(); int ok = fl_write(a, buf, n); fl_lock();
    if (!ok) { uputs("ERR verificacion\r\n"); return; }
    written += n; bar(APP_SIZE + written, APP_SIZE * 2u);
    uputs("OK W "); uhex(a, 8); uputs("\r\n"); return;
  }
  if (l[0] == 'F' && l[1] == ' ') {
    uint32_t len, crc; const char *s = decnum(l + 2, &len); hexnum(s, &crc);
    if (len < 8u || len > APP_SIZE) { uputs("ERR largo\r\n"); return; }
    uint32_t c = crc32((const uint8_t *)APP_BASE, len);
    if (c != crc) { uputs("ERR crc "); uhex(c, 8); uputs("\r\n"); return; }
    uint32_t rec[4] = {REC_MAGIC, len, crc, ~REC_MAGIC};
    fl_unlock(); fl_erase(REC_ADDR); int ok = fl_write(REC_ADDR, (const uint8_t *)rec, 16); fl_lock();
    if (!ok || !app_valid()) { uputs("ERR registro\r\n"); return; }
    bar(1, 1);
    uputs("OK F\r\n"); return;
  }
  if (l[0] == 'G' && l[1] == 0) {
    if (!app_valid()) { uputs("ERR sin firmware\r\n"); return; }
    uputs("OK G\r\n"); delay(100000);
    jump_app();
  }
  uputs("ERR orden\r\n");
}

static void clock_48mhz(void) {
  REG(FLASHR + 0x00) = (1u << 4) | 1u;
  REG(RCC + 0x04) = (REG(RCC + 0x04) & ~(0xFu << 18) & ~(1u << 16)) | (10u << 18);
  REG(RCC + 0x00) |= (1u << 24);
  while (!(REG(RCC + 0x00) & (1u << 25))) {}
  REG(RCC + 0x04) = (REG(RCC + 0x04) & ~3u) | 2u;
  while (((REG(RCC + 0x04) >> 2) & 3u) != 2u) {}
}
static char line[600];
int boot_main(void) {
  uint32_t flag = BOOT_FLAG; BOOT_FLAG = 0;
  REG(RCC + 0x14) |= (1u << 17) | (1u << 18);
  pmode(GA, 7, 0, 1); pmode(GB, 0, 0, 1);                       /* OK y STOP con pull-up */
  delay(20000);
  int keys = !((REG(GA + 0x10) >> 7) & 1u) && !(REG(GB + 0x10) & 1u);
  if (flag != BOOT_MAGIC && !keys && app_valid()) jump_app();
  clock_48mhz();
  REG(RCC + 0x18) |= (1u << 14);
  REG(GA + 0x24) = (REG(GA + 0x24) & ~(0xFFu << 4)) | (0x11u << 4);
  REG(GA + 0x00) = (REG(GA + 0x00) & ~(0xFu << 18)) | (0xAu << 18);
  REG(GA + 0x0C) = (REG(GA + 0x0C) & ~(3u << 20)) | (1u << 20);
  REG(USART1 + 0x0C) = 417u;
  REG(USART1 + 0x00) = (1u << 3) | (1u << 2) | 1u;
  lcd();
  uputs("\r\nTLBOOT 1.0 listo\r\n");
  uint32_t n = 0;
  for (;;) {
    int c = ugetc();
    if (c < 0) continue;
    if (c == '\r' || c == '\n') { if (n) { line[n] = 0; handle(line); n = 0; } }
    else if (n < sizeof(line) - 1) line[n++] = (char)c;
    else n = 0;
  }
}

/* ---- arranque y vectores ---- */
extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
void Reset_Handler(void) {
  uint32_t *s = &_sidata, *d = &_sdata;
  while (d < &_edata) *d++ = *s++;
  for (d = &_sbss; d < &_ebss;) *d++ = 0;
  boot_main();
  for (;;) {}
}
void Default_Handler(void) { for (;;) {} }
#ifndef HOSTSIM
__attribute__((section(".isr_vector"), used)) void (*const vectors[16])(void) = {
  (void (*)(void))(&_estack), Reset_Handler, Default_Handler, Default_Handler,
  0, 0, 0, 0, 0, 0, 0, Default_Handler, 0, 0, Default_Handler, Default_Handler,
};
#endif
