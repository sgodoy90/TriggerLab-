/*
 * Trigger Lab · YC600-OPEN – F1 "Generador"
 * Firmware abierto para el generador de cigüeñal/leva YC600 (STM32F030C8T6, 48 MHz).
 *
 * Mapa de la placa (medido en un equipo real, ver docs/FIRMWARE.md):
 *   CH1 PB3 · CH2 PB4 · CH3 PB5 (Hall)   CH4 PB2 · CH5 PB7 · CH6 PB6 (VR, ~12 V cuadrada)
 *   Botones (activos en bajo): PA3 der · PA4 izq · PA5 arriba · PA6 abajo · PA7 OK · PB0 stop/esc
 *   Pantalla ST7735 128×160 SPI: RESET PB12 · SCK PB13 · CS PB14 · SDA PB15 · A0 PA8
 *   EEPROM AT24C512: SDA PF7 · SCL PF6 (pull-up internas) · USB: CH340N en USART1 PA9/PA10
 *
 * Generación: TIM3 interrumpe una vez por paso y escribe los 6 canales a la vez en GPIOB->BSRR
 * (sin desfase entre canales). Periodo con 8 bits de fracción para que las RPM sean exactas.
 *
 * Protocolo de texto (115200 8N1, una orden por línea). Compatible con "Studio Live":
 *   ?                     identificación + estado ("STUDIO-LIVE 1 n= cycle= rpm= run=")
 *   P <ciclo> <n> <hex>   carga un patrón (2–512 pasos, bit0 = CH1 … bit5 = CH6)
 *   R <rpm>               RPM fija (0 = quieto)          G / S   generar / detener
 *   RAMP <rpm> <rpm/s>    rampa hasta una RPM            SWEEP <a> <b> <rpm/s>   barrido ida y vuelta
 *   IDLE <rpm> <±rpm> <ms> ralentí inestable             CRANK <rpm> <cil>       arranque con compresiones
 *   SLOT <n> · LIST       patrón n de la EEPROM / lista de posiciones usadas
 *   CYCLE 360|720 · INV <hex> · CAL <ppm> · ST
 *   I2C · E <dir> <n> · DUMP   lectura de la EEPROM (respaldo desde el Studio)
 *   LCD SWAP | ROT <0-3> | BGR <0|1> | INV <0|1> | OFS <x> <y>   ajuste de la pantalla
 * La EEPROM solo se lee: F1 no escribe en ella. Nunca activa la protección de lectura.
 * Licencia: GPL-3.0 (ver LICENSE en la raíz del repositorio).
 */
#include <stdint.h>
#include "font.h"

#ifndef REG
#define REG(a) (*(volatile uint32_t *)(a))
#endif
#define VERSION "YC600-OPEN F1 GENERADOR 0.2 STM32F030C8"

#define RCC 0x40021000u
#define FLASHR 0x40022000u
#define USART1 0x40013800u
#define SYST 0xE000E010u
#define TIM3 0x40000400u
#define NVIC_ISER 0xE000E100u
#define NVIC_ICER 0xE000E180u
#define NVIC_IPR 0xE000E400u
#define SCB_SHPR3 0xE000ED20u
#define GA 0x48000000u
#define GB 0x48000400u
#define GF 0x48001400u
#define MODER 0x00u
#define OTYPER 0x04u
#define PUPDR 0x0Cu
#define IDR 0x10u
#define ODR 0x14u
#define BSRR 0x18u
#define AFRH 0x24u
#define TIM_CR1 0x00u
#define TIM_DIER 0x0Cu
#define TIM_SR 0x10u
#define TIM_EGR 0x14u
#define TIM_PSC 0x28u
#define TIM_ARR 0x2Cu
#define IRQ_TIM3 16u
#define IRQ_USART1 27u

/* ---------------- tiempo ---------------- */
static volatile uint32_t ms;
void SysTick_Handler(void) { ms++; }
static void delay_ms(uint32_t d) { uint32_t t = ms; while (ms - t < d) {} }
static void delay_us(uint32_t us) { for (volatile uint32_t i = 0; i < us * 8u; i++) {} }

/* ---------------- GPIO ---------------- */
static void pmode(uint32_t port, uint32_t n, uint32_t mode, uint32_t pull, uint32_t od) {
  REG(port + PUPDR) = (REG(port + PUPDR) & ~(3u << (2 * n))) | (pull << (2 * n));
  REG(port + OTYPER) = (REG(port + OTYPER) & ~(1u << n)) | (od << n);
  REG(port + MODER) = (REG(port + MODER) & ~(3u << (2 * n))) | (mode << (2 * n));
}
static void pset(uint32_t port, uint32_t n, int v) { REG(port + BSRR) = v ? (1u << n) : (1u << (n + 16)); }
static int pget(uint32_t port, uint32_t n) { return (int)((REG(port + IDR) >> n) & 1u); }

/* ---------------- división (Cortex-M0 no la tiene en hardware) ---------------- */
typedef struct { uint32_t q, r; } udm_t;
static udm_t udivmod(uint32_t n, uint32_t d) {
  udm_t o = {0, 0};
  if (!d) return o;
  for (int i = 31; i >= 0; i--) {
    o.r = (o.r << 1) | ((n >> i) & 1u);
    if (o.r >= d) { o.r -= d; o.q |= 1u << i; }
  }
  return o;
}
uint32_t __aeabi_uidiv(uint32_t n, uint32_t d) { return udivmod(n, d).q; }
/* AEABI: cociente en r0 y resto en r1 */
uint64_t __aeabi_uidivmod(uint32_t n, uint32_t d) { udm_t o = udivmod(n, d); return ((uint64_t)o.r << 32) | o.q; }
static uint64_t udiv64(uint64_t n, uint32_t d) { /* solo desplazamientos de 1 bit: sin llamadas de biblioteca */
  uint64_t q = 0, r = 0;
  for (int i = 0; i < 64; i++) {
    r = (r << 1) | (n >> 63); n <<= 1; q <<= 1;
    if (r >= d) { r -= d; q |= 1u; }
  }
  return q;
}

/* ---------------- USART1 con recepción por interrupción ---------------- */
#define RXN 1024u
static volatile uint8_t rxb[RXN];
static volatile uint16_t rx_w, rx_r;
void USART1_IRQHandler(void) {
  uint32_t isr = REG(USART1 + 0x1C);
  if (isr & (1u << 3)) REG(USART1 + 0x20) = (1u << 3);
  if (isr & (1u << 5)) {
    uint8_t c = (uint8_t)REG(USART1 + 0x24);
    uint16_t nw = (uint16_t)((rx_w + 1u) & (RXN - 1u));
    if (nw != rx_r) { rxb[rx_w] = c; rx_w = nw; }
  }
}
static int ugetc(void) {
  if (rx_r == rx_w) return -1;
  int c = rxb[rx_r]; rx_r = (uint16_t)((rx_r + 1u) & (RXN - 1u)); return c;
}
static void uputc(char c) { while (!(REG(USART1 + 0x1C) & (1u << 7))) {} REG(USART1 + 0x28) = (uint8_t)c; }
static void uputs(const char *s) { while (*s) uputc(*s++); }
static void uhex(uint32_t v, int d) { for (int i = d - 1; i >= 0; i--) uputc("0123456789ABCDEF"[(v >> (4 * i)) & 15u]); }
static void udec(uint32_t v) { char b[11]; int i = 0; do { udm_t o = udivmod(v, 10); b[i++] = (char)('0' + o.r); v = o.q; } while (v); while (i) uputc(b[--i]); }
static void sdec(int32_t v) { if (v < 0) { uputc('-'); v = -v; } udec((uint32_t)v); }

/* ---------------- canales y motor de generación ---------------- */
static const uint8_t CHPIN[6] = {3, 4, 5, 2, 7, 6};   /* CH1..CH6 en GPIOB */
#define CHMASK 0xFCu
#define MAXN 512u
static uint8_t pat[MAXN];                 /* orden de canal: bit0 = CH1 … bit5 = CH6 */
static volatile uint32_t bsrr[MAXN];
static volatile uint16_t nsteps = 2, idx = 0;
static uint16_t cycle = 360;
static uint8_t inv = 0;                   /* canales invertidos */
static int32_t cal_ppm = 0;
static volatile uint16_t p_psc, p_int; static volatile uint8_t p_frac, pend;
static uint16_t cur_int = 1000; static uint8_t cur_frac, facc;
static int gen_on = 0;                    /* temporizador corriendo */
static int run = 1;                       /* el usuario quiere generar */
static uint32_t rpm16 = 0;                /* RPM ×16 aplicada ahora mismo */

static uint32_t bsrr_of(uint8_t b) {
  uint32_t set = 0;
  for (int ch = 0; ch < 6; ch++) if (((b ^ inv) >> ch) & 1u) set |= 1u << CHPIN[ch];
  return set | ((CHMASK & ~set) << 16);
}
void TIM3_IRQHandler(void) {
  REG(TIM3 + TIM_SR) = 0;
  REG(GB + BSRR) = bsrr[idx];
  if (++idx >= nsteps) idx = 0;
  if (pend) { REG(TIM3 + TIM_PSC) = p_psc; cur_int = p_int; cur_frac = p_frac; pend = 0; }
  facc = (uint8_t)(facc + cur_frac);
  uint32_t a = cur_int + (facc < cur_frac ? 1u : 0u);
  REG(TIM3 + TIM_ARR) = a - 1u;
}
static void outputs_idle(void) { REG(GB + BSRR) = bsrr_of(0); }
static void gen_stop(void) {
  REG(TIM3 + TIM_DIER) = 0; REG(TIM3 + TIM_CR1) = 0; REG(TIM3 + TIM_SR) = 0; gen_on = 0;
}
/* Calcula el periodo de paso para rpm16 (RPM×16) y lo entrega al temporizador. */
static int set_rate(uint32_t r16) {
  rpm16 = r16;
  if (!run || r16 < 16u || nsteps < 2) { if (gen_on) gen_stop(); return 1; }
  uint32_t base = 2880000000u + (uint32_t)(2880 * cal_ppm);                  /* 48 MHz · 60 s / 360° */
  uint64_t num = (uint64_t)base << (cycle == 720 ? 13 : 12);                 /* ·16 (rpm16) ·256 (fracción) ·ciclo/360 */
  uint64_t tfp = udiv64(num, r16 * nsteps);                                  /* ticks por paso ×256 */
  uint32_t ticks = (uint32_t)(tfp >> 8);
  uint32_t psc = udivmod(ticks, 60000u).q;
  uint64_t pfp = psc ? udiv64(tfp, psc + 1u) : tfp;
  uint32_t pi = (uint32_t)(pfp >> 8), pf = (uint32_t)(pfp & 0xFFu);
  int ok = 1;
  if (pi < 200u) { pi = 200u; pf = 0; ok = 0; }                              /* máx. 240 000 pasos/s */
  if (!gen_on) {
    cur_int = (uint16_t)pi; cur_frac = (uint8_t)pf; facc = 0; pend = 0;
    REG(TIM3 + TIM_PSC) = psc; REG(TIM3 + TIM_ARR) = pi - 1u;
    REG(TIM3 + TIM_EGR) = 1u; REG(TIM3 + TIM_SR) = 0;
    REG(TIM3 + TIM_DIER) = 1u; REG(TIM3 + TIM_CR1) = (1u << 7) | 1u;     /* ARPE + CEN */
    gen_on = 1;
  } else {
    p_psc = (uint16_t)psc; p_int = (uint16_t)pi; p_frac = (uint8_t)pf; pend = 1;
  }
  return ok;
}
static void load_pattern(const uint8_t *src, uint16_t n, uint16_t cyc) {
  REG(NVIC_ICER) = 1u << IRQ_TIM3;
  for (uint16_t i = 0; i < n; i++) { pat[i] = src[i] & 0x3Fu; bsrr[i] = bsrr_of(pat[i]); }
  nsteps = n; idx = 0; cycle = cyc;
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
  if (gen_on) { gen_stop(); }
  set_rate(rpm16);
}
static void rebuild_bsrr(void) {
  REG(NVIC_ICER) = 1u << IRQ_TIM3;
  for (uint16_t i = 0; i < nsteps; i++) bsrr[i] = bsrr_of(pat[i]);
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
}

/* ---------------- modos de prueba ---------------- */
enum { M_FIJO, M_RAMPA, M_BARRIDO, M_RALENTI, M_ARRANQUE };
static int mode = M_FIJO;
static uint32_t set_rpm = 800, tgt16 = 800u * 16u, rate16 = 0; /* rate16: RPM×16 por 10 ms */
static uint32_t swA = 800, swB = 3000; static int swDir = 1;
static uint32_t idC = 800, idA = 50, idT = 2000;
static uint32_t crR = 250, crCyl = 4;
static uint32_t mode_t0 = 0;
static uint32_t cur16 = 800u * 16u;                             /* RPM×16 del perfil */
static const char *MODE_NAME[] = {"FIJO", "RAMPA", "BARRIDO", "RALENTI", "ARRANQUE"};

/* triángulo −256..256 con periodo T ms */
static int32_t tri(uint32_t t, uint32_t T) {
  if (T < 2) return 0;
  uint32_t ph = udivmod(udivmod(t, T).r << 10, T).q;           /* 0..1023 */
  int32_t v = (int32_t)ph < 512 ? (int32_t)ph : 1024 - (int32_t)ph; /* 0..512 */
  return v - 256;
}
static void mode_tick(void) {                                    /* cada 10 ms */
  uint32_t t = ms - mode_t0, n16 = cur16;
  switch (mode) {
    case M_FIJO: n16 = tgt16; break;
    case M_RAMPA:
      if (n16 < tgt16) { n16 += rate16; if (n16 > tgt16) n16 = tgt16; }
      else if (n16 > tgt16) { n16 = n16 > tgt16 + rate16 ? n16 - rate16 : tgt16; }
      break;
    case M_BARRIDO: {
      uint32_t lo = (swA < swB ? swA : swB) * 16u, hi = (swA < swB ? swB : swA) * 16u;
      if (swDir > 0) { n16 += rate16; if (n16 >= hi) { n16 = hi; swDir = -1; } }
      else { n16 = n16 > lo + rate16 ? n16 - rate16 : lo; if (n16 <= lo) swDir = 1; }
      break;
    }
    case M_RALENTI: n16 = (uint32_t)((int32_t)(idC * 16u) + (tri(t, idT) * (int32_t)(idA * 16u)) / 256); break;
    case M_ARRANQUE: {
      /* compresiones: crCyl/2 por vuelta; la velocidad cae un 35 % en cada una */
      uint32_t per = udivmod(60000u * 2u, crR * crCyl).q;       /* ms entre compresiones */
      n16 = (uint32_t)((int32_t)(crR * 16u) + (tri(t, per) * (int32_t)(crR * 16u * 35u / 100u)) / 256);
      break;
    }
  }
  if ((int32_t)n16 < 0) n16 = 0;
  cur16 = n16;
  if (n16 != rpm16 || (run && !gen_on && n16 >= 16u)) set_rate(n16);
}
static void set_mode_fijo(uint32_t rpm) { mode = M_FIJO; set_rpm = rpm; tgt16 = rpm * 16u; cur16 = tgt16; set_rate(tgt16); }

/* ---------------- EEPROM AT24C512 (I²C por software, PF7 = SDA, PF6 = SCL) ---------------- */
#define SDA_N 7u
#define SCL_N 6u
static void i2c_line(uint32_t n, int v) { pset(GF, n, v); }
static void i2c_init(void) { pset(GF, SDA_N, 1); pset(GF, SCL_N, 1); pmode(GF, SDA_N, 1, 1, 1); pmode(GF, SCL_N, 1, 1, 1); }
static void i2c_start(void) { i2c_line(SDA_N, 1); i2c_line(SCL_N, 1); delay_us(10); i2c_line(SDA_N, 0); delay_us(10); i2c_line(SCL_N, 0); delay_us(10); }
static void i2c_stop(void) { i2c_line(SDA_N, 0); delay_us(10); i2c_line(SCL_N, 1); delay_us(10); i2c_line(SDA_N, 1); delay_us(10); }
static int i2c_write(uint8_t b) {
  for (int i = 7; i >= 0; i--) { i2c_line(SDA_N, (b >> i) & 1); delay_us(5); i2c_line(SCL_N, 1); delay_us(8); i2c_line(SCL_N, 0); delay_us(3); }
  i2c_line(SDA_N, 1); delay_us(5); i2c_line(SCL_N, 1); delay_us(8);
  int ack = !pget(GF, SDA_N);
  i2c_line(SCL_N, 0); delay_us(3);
  return ack;
}
static uint8_t i2c_read(int ack) {
  uint8_t b = 0;
  i2c_line(SDA_N, 1);
  for (int i = 0; i < 8; i++) { delay_us(5); i2c_line(SCL_N, 1); delay_us(8); b = (uint8_t)((b << 1) | pget(GF, SDA_N)); i2c_line(SCL_N, 0); delay_us(3); }
  i2c_line(SDA_N, ack ? 0 : 1); delay_us(5); i2c_line(SCL_N, 1); delay_us(8); i2c_line(SCL_N, 0); i2c_line(SDA_N, 1); delay_us(3);
  return b;
}
static int ee_read(uint32_t a, uint8_t *buf, uint32_t n) {
  i2c_start();
  if (!i2c_write(0xA0)) { i2c_stop(); return 0; }
  i2c_write((uint8_t)(a >> 8)); i2c_write((uint8_t)a);
  i2c_start();
  if (!i2c_write(0xA1)) { i2c_stop(); return 0; }
  for (uint32_t i = 0; i < n; i++) buf[i] = i2c_read(i + 1 < n);
  i2c_stop();
  return 1;
}

/* ---------------- posiciones de la EEPROM (formato del YC600 original) ---------------- */
#define NSLOT 100
static uint8_t used[NSLOT];
static int slot = 0;                       /* 1..100, 0 = patrón cargado por USB */
static char pname[33] = "SIN PATRON";
static uint8_t tmp[256];
static uint8_t yc_to_ch(uint8_t b) { return (uint8_t)(((b >> 3) & 7u) | ((b & 7u) << 3)); }
static int slot_meta(int s, uint16_t *n, uint8_t *zh, uint8_t *en) {
  uint8_t t[6];
  if (!ee_read((uint32_t)(s - 1) * 0x200u + 0x1F6u, t, 6)) return 0;
  *n = (uint16_t)((t[0] << 8) | t[1]); *zh = t[3]; *en = t[5];
  return 1;
}
static void scan_slots(void) {
  for (int s = 1; s <= NSLOT; s++) {
    uint16_t n; uint8_t zh, en, c0 = 0;
    used[s - 1] = 0;
    if (!slot_meta(s, &n, &zh, &en)) continue;
    if (n < 2 || n > 256) continue;
    ee_read((uint32_t)(s - 1) * 0x200u + 0x100u + zh, &c0, 1);
    if (c0 == '-' && en == 0) continue;
    used[s - 1] = 1;
  }
}
/* 720° si el canal con más cambios repite igual en las dos mitades (cigüeñal dos veces por ciclo) */
static uint16_t guess_cycle(const uint8_t *p, uint16_t n) {
  if (n & 1u) return 360;
  int best = 0, bc = -1;
  for (int ch = 0; ch < 6; ch++) {
    int c = 0;
    for (uint16_t i = 0; i < n; i++) if (((p[i] ^ p[(i + 1) % n]) >> ch) & 1u) c++;
    if (c > bc) { bc = c; best = ch; }
  }
  if (bc < 4) return 360;
  uint16_t h = n / 2;
  for (uint16_t i = 0; i < h; i++) if (((p[i] ^ p[i + h]) >> best) & 1u) return 360;
  return 720;
}
static int load_slot(int s) {
  uint16_t n; uint8_t zh, en;
  if (s < 1 || s > NSLOT || !slot_meta(s, &n, &zh, &en) || n < 2 || n > 256) return 0;
  uint32_t base = (uint32_t)(s - 1) * 0x200u;
  if (!ee_read(base, tmp, n)) return 0;
  for (uint16_t i = 0; i < n; i++) tmp[i] = yc_to_ch(tmp[i]);
  uint8_t nm[32]; uint8_t len = en > 32 ? 32 : en, k = 0;
  if (len && ee_read(base + 0x100u + zh, nm, len)) for (uint8_t i = 0; i < len; i++) if (nm[i] >= 32 && nm[i] < 127) pname[k++] = (char)nm[i];
  if (!k) { const char *d = "PATRON "; while (*d) pname[k++] = *d++; pname[k++] = (char)('0' + s / 10); pname[k++] = (char)('0' + s % 10); }
  pname[k] = 0;
  slot = s;
  load_pattern(tmp, n, guess_cycle(tmp, n));
  return 1;
}
static int next_slot(int from, int dir) {
  for (int k = 1; k <= NSLOT; k++) {
    int s = from + dir * k;
    while (s < 1) s += NSLOT;
    while (s > NSLOT) s -= NSLOT;
    if (used[s - 1]) return s;
  }
  return 0;
}

/* ---------------- pantalla ST7735 (SPI por software) ---------------- */
static uint32_t lcd_mosi_port = GB, lcd_mosi_n = 15, lcd_dc_port = GA, lcd_dc_n = 8;
static uint8_t lcd_rot = 3, lcd_bgr = 0, lcd_inv = 0, lcd_ox = 1, lcd_oy = 2;   /* medido en el YC600: ROT 3, OFS 1 2 */
#define LCD_W 160
#define LCD_H 128
static void spi_byte(uint8_t b) {
  for (int i = 7; i >= 0; i--) {
    REG(lcd_mosi_port + BSRR) = ((b >> i) & 1u) ? (1u << lcd_mosi_n) : (1u << (lcd_mosi_n + 16));
    REG(GB + BSRR) = 1u << 13;
    REG(GB + BSRR) = 1u << (13 + 16);
  }
}
static void lcd_cmd(uint8_t c) { pset(lcd_dc_port, lcd_dc_n, 0); pset(GB, 14, 0); spi_byte(c); pset(GB, 14, 1); pset(lcd_dc_port, lcd_dc_n, 1); }
static void lcd_dat(uint8_t d) { pset(GB, 14, 0); spi_byte(d); pset(GB, 14, 1); }
static void lcd_window(uint32_t x0, uint32_t y0, uint32_t x1, uint32_t y1) {
  lcd_cmd(0x2A); lcd_dat(0); lcd_dat((uint8_t)(x0 + lcd_ox)); lcd_dat(0); lcd_dat((uint8_t)(x1 + lcd_ox));
  lcd_cmd(0x2B); lcd_dat(0); lcd_dat((uint8_t)(y0 + lcd_oy)); lcd_dat(0); lcd_dat((uint8_t)(y1 + lcd_oy));
  lcd_cmd(0x2C);
  pset(GB, 14, 0);
}
static void lcd_fill(uint32_t x, uint32_t y, uint32_t w, uint32_t h, uint16_t c) {
  lcd_window(x, y, x + w - 1, y + h - 1);
  for (uint32_t i = 0; i < w * h; i++) { spi_byte((uint8_t)(c >> 8)); spi_byte((uint8_t)c); }
  pset(GB, 14, 1);
}
static void lcd_init(void) {
  static const uint8_t ROT[4] = {0x00, 0x60, 0xC0, 0xA0};
  pmode(GB, 12, 1, 0, 0); pmode(GB, 13, 1, 0, 0); pmode(GB, 14, 1, 0, 0);
  pmode(lcd_mosi_port, lcd_mosi_n, 1, 0, 0); pmode(lcd_dc_port, lcd_dc_n, 1, 0, 0);
  pset(GB, 14, 1); pset(GB, 13, 0);
  pset(GB, 12, 1); delay_ms(5); pset(GB, 12, 0); delay_ms(20); pset(GB, 12, 1); delay_ms(120);
  lcd_cmd(0x01); delay_ms(150);
  lcd_cmd(0x11); delay_ms(150);
  lcd_cmd(0x3A); lcd_dat(0x05);
  lcd_cmd(0x36); lcd_dat((uint8_t)(ROT[lcd_rot & 3u] | (lcd_bgr ? 0x08 : 0)));
  lcd_cmd(lcd_inv ? 0x21 : 0x20);
  lcd_cmd(0x13); lcd_cmd(0x29); delay_ms(10);
  /* borra toda la memoria del controlador (162×132 como máximo), también la franja que no se ve */
  { uint8_t ox = lcd_ox, oy = lcd_oy; lcd_ox = lcd_oy = 0; lcd_fill(0, 0, 162, 162, 0x0882u); lcd_ox = ox; lcd_oy = oy; }
  lcd_fill(0, 0, LCD_W, LCD_H, 0x0882u);
}
static void lcd_char(uint32_t x, uint32_t y, char ch, uint16_t fg, uint16_t bg, uint32_t sc) {
  if (ch < 32 || ch > 126) ch = '?';
  const uint8_t *g = FONT[ch - 32];
  lcd_window(x, y, x + 8 * sc - 1, y + 16 * sc - 1);
  for (uint32_t r = 0; r < 16 * sc; r++) {
    uint8_t row = g[udivmod(r, sc).q];
    for (uint32_t c = 0; c < 8 * sc; c++) {
      uint16_t col = (row & (0x80u >> udivmod(c, sc).q)) ? fg : bg;
      spi_byte((uint8_t)(col >> 8)); spi_byte((uint8_t)col);
    }
  }
  pset(GB, 14, 1);
}

/* pantalla por celdas: se redibuja de a pocas celdas por vuelta para no frenar el USB */
#define COLS 20
#define ROWS 8
static char want[ROWS][COLS], shown[ROWS][COLS];
static uint16_t wcol[ROWS], scol[ROWS];
static char bigw[6], bigs[6];
/* colores del Studio (Trigger Lab) en RGB565 */
#define C_BG 0x0882u    /* #0d1014 */
#define C_WHITE 0xE75Eu /* #e6ebf2 */
#define C_YEL 0xFD84u   /* #ffb020 acento */
#define C_GRN 0x3E6Fu   /* #3ccf7a */
#define C_RED 0xFAEBu   /* #ff5d5d */
#define C_GRY 0x9D36u   /* #9aa6b6 */
#define C_CYA 0xFD84u
static void scr_text(int row, const char *s, uint16_t col) {
  int i = 0;
  for (; i < COLS && s[i]; i++) want[row][i] = s[i];
  for (; i < COLS; i++) want[row][i] = ' ';
  wcol[row] = col;
}
static void scr_invalidate(void) { for (int r = 0; r < ROWS; r++) { for (int c = 0; c < COLS; c++) shown[r][c] = 0; scol[r] = 1; } for (int i = 0; i < 6; i++) bigs[i] = 0; }
static void scr_step(void) {
  int budget = 3;
  for (int i = 0; i < 6 && budget; i++)
    if (bigw[i] != bigs[i]) { lcd_char(8 + (uint32_t)i * 16, 32, bigw[i], C_YEL, C_BG, 2); bigs[i] = bigw[i]; budget--; }
  for (int r = 0; r < ROWS && budget; r++) {
    if (r == 2 || r == 3) continue;                              /* zona de los números grandes */
    for (int c = 0; c < COLS && budget; c++)
      if (want[r][c] != shown[r][c] || wcol[r] != scol[r]) {
        lcd_char((uint32_t)c * 8, (uint32_t)r * 16, want[r][c], wcol[r], C_BG, 1);
        shown[r][c] = want[r][c]; budget--;
        if (c == COLS - 1) scol[r] = wcol[r];
      }
  }
}
static void fmt_u(char *d, uint32_t v, int w) { for (int i = w - 1; i >= 0; i--) { udm_t o = udivmod(v, 10); d[i] = (char)('0' + o.r); v = o.q; if (!v) { for (int k = i - 1; k >= 0; k--) d[k] = ' '; break; } } }
static void ui_update(void) {
  char l[21];
  for (int i = 0; i < 20; i++) l[i] = ' '; l[20] = 0;
  const char *h = "TRIGGER LAB"; for (int i = 0; h[i]; i++) l[i] = h[i];
  if (slot) { l[14] = 'P'; l[15] = ':'; fmt_u(l + 16, (uint32_t)slot, 3); }
  else { l[15] = 'U'; l[16] = 'S'; l[17] = 'B'; }
  scr_text(0, l, C_CYA);
  scr_text(1, pname, C_WHITE);
  fmt_u(bigw, (cur16 + 8u) >> 4, 5); bigw[5] = ' ';
  for (int i = 0; i < 20; i++) l[i] = ' ';
  l[13] = 'R'; l[14] = 'P'; l[15] = 'M';
  scr_text(4, l, C_GRY);
  for (int i = 0; i < 20; i++) l[i] = ' ';
  { const char *c1 = "Ciclo"; for (int i = 0; c1[i]; i++) l[i] = c1[i]; }
  fmt_u(l + 6, cycle, 3); fmt_u(l + 10, nsteps, 3); { const char *c2 = "pasos"; for (int i = 0; c2[i]; i++) l[14 + i] = c2[i]; }
  scr_text(5, l, C_GRY);
  for (int i = 0; i < 20; i++) l[i] = ' ';
  const char *st = !run ? "PARADO" : (cur16 < 16u ? "QUIETO (0 RPM)" : "GENERANDO");
  for (int i = 0; st[i]; i++) l[i] = st[i];
  scr_text(6, l, !run ? C_RED : C_GRN);
  for (int i = 0; i < 20; i++) l[i] = ' ';
  const char *mn = MODE_NAME[mode]; for (int i = 0; mn[i]; i++) l[i] = mn[i];
  const char *hint = "<> ^v OK"; for (int i = 0; hint[i]; i++) l[12 + i] = hint[i];
  scr_text(7, l, C_GRY);
}

/* ---------------- botones ---------------- */
static uint8_t btn_prev = 0; static uint32_t btn_t = 0, btn_rep = 0;
static uint8_t btn_read(void) { /* bit: 0 der 1 izq 2 arriba 3 abajo 4 ok 5 stop */
  uint8_t b = 0;
  for (int i = 0; i < 5; i++) if (!pget(GA, 3u + (uint32_t)i)) b |= (uint8_t)(1u << i);
  if (!pget(GB, 0)) b |= 1u << 5;
  return b;
}
static void btn_tick(void) {                                    /* cada 10 ms */
  static uint8_t last = 0;
  uint8_t raw = btn_read(), st = (uint8_t)(raw & last); last = raw;   /* dos lecturas seguidas = pulsado */
  uint8_t down = (uint8_t)(st & ~btn_prev);
  btn_prev = st;
  if (down) { btn_t = ms; btn_rep = ms + 400u; }
  int rep = 0;
  if ((st & 0x0Cu) && (int32_t)(ms - btn_rep) >= 0) { rep = 1; btn_rep = ms + 80u; }
  if (down & 1u) { int s = next_slot(slot ? slot : 0, 1); if (s) load_slot(s); }
  if (down & 2u) { int s = next_slot(slot ? slot : 1, -1); if (s) load_slot(s); }
  if ((down | (rep ? st : 0)) & 0x0Cu) {
    uint32_t stp = (ms - btn_t) > 2000u ? 250u : 50u, r = (cur16 + 8u) >> 4;
    r = udivmod(r + stp / 2u, stp).q * stp;                     /* redondeo al paso */
    if (st & 4u) r = r + stp > 30000u ? 30000u : r + stp;
    if (st & 8u) r = r > stp ? r - stp : 0;
    set_mode_fijo(r);
  }
  if (down & 16u) { run = !run; if (!run) { gen_stop(); outputs_idle(); } else set_rate(cur16); }
  if (down & 32u) { run = 0; gen_stop(); outputs_idle(); set_mode_fijo(set_rpm); run = 0; }
}

/* ---------------- órdenes por USB ---------------- */
static int is_word(const char *l, const char *w) { int i = 0; for (; w[i]; i++) if (l[i] != w[i]) return 0; return l[i] == 0 || l[i] == ' '; }
static const char *skip(const char *s) { while (*s && *s != ' ') s++; while (*s == ' ') s++; return s; }
static int hexv(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }
static uint32_t num(const char *s, int base) {
  uint32_t v = 0;
  for (;; s++) { int d = base == 16 ? hexv(*s) : (*s >= '0' && *s <= '9' ? *s - '0' : -1); if (d < 0) break; v = v * (uint32_t)base + (uint32_t)d; }
  return v;
}
static int32_t snum(const char *s) { return *s == '-' ? -(int32_t)num(s + 1, 10) : (int32_t)num(s, 10); }
static void status_line(void) {
  uputs("STUDIO-LIVE 1 n="); udec(nsteps); uputs(" cycle="); udec(cycle); uputs(" rpm="); udec((cur16 + 8u) >> 4);
  uputs(" run="); uputc(run ? '1' : '0'); uputs(" mode="); uputs(MODE_NAME[mode]); uputs(" slot="); udec((uint32_t)slot); uputs("\r\n");
}
static uint32_t crc32_upd(uint32_t c, uint8_t b) { c ^= b; for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u))); return c; }
static void handle(char *l) {
  if (l[0] == '?') { uputs(VERSION "\r\n"); status_line(); return; }
  if (is_word(l, "ST")) { status_line(); return; }
  if (is_word(l, "G")) { run = 1; set_rate(cur16); uputs("OK G\r\n"); return; }
  if (is_word(l, "S") || is_word(l, "STOP")) { run = 0; gen_stop(); outputs_idle(); uputs("OK S\r\n"); return; }
  if (is_word(l, "R")) {
    uint32_t v = num(skip(l), 10);
    if (v > 30000u) { uputs("ERR rpm\r\n"); return; }
    set_mode_fijo(v); uputs("OK R "); udec(v); uputs("\r\n"); return;
  }
  if (is_word(l, "P")) {
    const char *s = skip(l); uint32_t c = num(s, 10); s = skip(s); uint32_t n = num(s, 10); s = skip(s);
    if ((c != 360 && c != 720) || n < 2 || n > MAXN) { uputs("ERR P\r\n"); return; }
    for (uint32_t i = 0; i < n; i++) {
      int a = hexv(s[2 * i]), b = a < 0 ? -1 : hexv(s[2 * i + 1]);
      if (a < 0 || b < 0) { uputs("ERR hex\r\n"); return; }
    }
    REG(NVIC_ICER) = 1u << IRQ_TIM3;
    for (uint32_t i = 0; i < n; i++) { pat[i] = (uint8_t)(((hexv(s[2 * i]) << 4) | hexv(s[2 * i + 1])) & 0x3F); bsrr[i] = bsrr_of(pat[i]); }
    nsteps = (uint16_t)n; idx = 0; cycle = (uint16_t)c;
    REG(NVIC_ISER) = 1u << IRQ_TIM3;
    if (gen_on) gen_stop();
    set_rate(cur16);
    slot = 0; { const char *u = "PATRON DEL STUDIO"; int k = 0; while (u[k]) { pname[k] = u[k]; k++; } pname[k] = 0; }
    uputs("OK P "); udec(n); uputs("\r\n"); return;
  }
  if (is_word(l, "RAMP")) {
    const char *s = skip(l); uint32_t t = num(s, 10), r = num(skip(s), 10);
    if (t > 30000u || r < 1 || r > 100000u) { uputs("ERR RAMP\r\n"); return; }
    mode = M_RAMPA; tgt16 = t * 16u; rate16 = udivmod(r * 16u + 50u, 100u).q; if (!rate16) rate16 = 1; set_rpm = t;
    uputs("OK RAMP\r\n"); return;
  }
  if (is_word(l, "SWEEP")) {
    const char *s = skip(l); uint32_t a = num(s, 10); s = skip(s); uint32_t b = num(s, 10); uint32_t r = num(skip(s), 10);
    if (a > 30000u || b > 30000u || r < 1 || r > 100000u) { uputs("ERR SWEEP\r\n"); return; }
    mode = M_BARRIDO; swA = a; swB = b; swDir = 1; rate16 = udivmod(r * 16u + 50u, 100u).q; if (!rate16) rate16 = 1;
    cur16 = (a < b ? a : b) * 16u; uputs("OK SWEEP\r\n"); return;
  }
  if (is_word(l, "IDLE")) {
    const char *s = skip(l); uint32_t c = num(s, 10); s = skip(s); uint32_t a = num(s, 10); uint32_t t = num(skip(s), 10);
    if (c > 30000u || a > c || t < 100u || t > 60000u) { uputs("ERR IDLE\r\n"); return; }
    mode = M_RALENTI; idC = c; idA = a; idT = t; mode_t0 = ms; uputs("OK IDLE\r\n"); return;
  }
  if (is_word(l, "CRANK")) {
    const char *s = skip(l); uint32_t r = num(s, 10), c = num(skip(s), 10);
    if (r < 30u || r > 1500u || c < 1u || c > 12u) { uputs("ERR CRANK\r\n"); return; }
    mode = M_ARRANQUE; crR = r; crCyl = c; mode_t0 = ms; uputs("OK CRANK\r\n"); return;
  }
  if (is_word(l, "SLOT")) {
    uint32_t s = num(skip(l), 10);
    if (!load_slot((int)s)) { uputs("ERR SLOT\r\n"); return; }
    uputs("OK SLOT "); udec(s); uputs(" n="); udec(nsteps); uputs(" cycle="); udec(cycle); uputc(' '); uputs(pname); uputs("\r\n"); return;
  }
  if (is_word(l, "LIST")) {
    for (int s = 1; s <= NSLOT; s++) if (used[s - 1]) {
      uint16_t n; uint8_t zh, en; char nm[33]; uint8_t k = 0;
      if (!slot_meta(s, &n, &zh, &en)) continue;
      uint8_t len = en > 32 ? 32 : en;
      if (len && ee_read((uint32_t)(s - 1) * 0x200u + 0x100u + zh, tmp, len)) for (uint8_t i = 0; i < len; i++) if (tmp[i] >= 32 && tmp[i] < 127) nm[k++] = (char)tmp[i];
      nm[k] = 0;
      uputs("SLOT "); udec((uint32_t)s); uputs(" n="); udec(n); uputc(' '); uputs(nm); uputs("\r\n");
    }
    uputs("OK LIST\r\n"); return;
  }
  if (is_word(l, "CYCLE")) { uint32_t c = num(skip(l), 10); if (c != 360 && c != 720) { uputs("ERR CYCLE\r\n"); return; } cycle = (uint16_t)c; set_rate(cur16); uputs("OK CYCLE\r\n"); return; }
  if (is_word(l, "INV")) { inv = (uint8_t)(num(skip(l), 16) & 0x3F); rebuild_bsrr(); if (!gen_on) outputs_idle(); uputs("OK INV "); uhex(inv, 2); uputs("\r\n"); return; }
  if (is_word(l, "CAL")) { int32_t c = snum(skip(l)); if (c < -50000 || c > 50000) { uputs("ERR CAL\r\n"); return; } cal_ppm = c; set_rate(cur16); uputs("OK CAL "); sdec(c); uputs("\r\n"); return; }
  if (is_word(l, "I2C")) {
    i2c_init(); i2c_start(); int ack = i2c_write(0xA0); i2c_stop();
    uputs(ack ? "OK I2C SDA=PF7 SCL=PF6 ADDR=50\r\n" : "ERR I2C no encontrada\r\n"); return;
  }
  if (is_word(l, "E")) {
    const char *s = skip(l); uint32_t a = num(s, 16), n = num(skip(s), 10);
    if (n < 1 || n > 256 || a > 0xFFFF) { uputs("ERR E\r\n"); return; }
    if (!ee_read(a, tmp, n)) { uputs("ERR EEPROM no responde\r\n"); return; }
    uputs("E "); uhex(a, 4); uputc(':'); for (uint32_t i = 0; i < n; i++) uhex(tmp[i], 2); uputs("\r\n"); return;
  }
  if (is_word(l, "DUMP")) {
    uint32_t crc = 0xFFFFFFFFu;
    for (uint32_t a = 0; a < 0x10000u; a += 32) {
      if (!ee_read(a, tmp, 32)) { uputs("ERR EEPROM en "); uhex(a, 4); uputs("\r\n"); return; }
      uhex(a, 4); uputc(':');
      for (int i = 0; i < 32; i++) { uhex(tmp[i], 2); crc = crc32_upd(crc, tmp[i]); }
      uputs("\r\n");
      int c = ugetc(); if (c == 0x1B) { uputs("ERR cancelado\r\n"); return; }
    }
    uputs("END "); uhex(~crc, 8); uputs("\r\n"); return;
  }
  if (is_word(l, "LCD")) {
    const char *s = skip(l);
    if (is_word(s, "SWAP")) {
      pmode(lcd_mosi_port, lcd_mosi_n, 0, 0, 0); pmode(lcd_dc_port, lcd_dc_n, 0, 0, 0);
      uint32_t p = lcd_mosi_port, n = lcd_mosi_n; lcd_mosi_port = lcd_dc_port; lcd_mosi_n = lcd_dc_n; lcd_dc_port = p; lcd_dc_n = n;
    } else if (is_word(s, "ROT")) lcd_rot = (uint8_t)(num(skip(s), 10) & 3u);
    else if (is_word(s, "BGR")) lcd_bgr = (uint8_t)(num(skip(s), 10) & 1u);
    else if (is_word(s, "INV")) lcd_inv = (uint8_t)(num(skip(s), 10) & 1u);
    else if (is_word(s, "OFS")) { const char *t = skip(s); lcd_ox = (uint8_t)num(t, 10); lcd_oy = (uint8_t)num(skip(t), 10); }
    else { uputs("ERR LCD\r\n"); return; }
    lcd_init(); scr_invalidate();
    uputs("OK LCD\r\n"); return;
  }
  uputs("ERR orden\r\n");
}

/* ---------------- arranque ---------------- */
static void clock_48mhz(void) {
  REG(FLASHR + 0x00) = (1u << 4) | 1u;
  REG(RCC + 0x04) = (REG(RCC + 0x04) & ~(0xFu << 18) & ~(1u << 16)) | (10u << 18);
  REG(RCC + 0x00) |= (1u << 24);
  while (!(REG(RCC + 0x00) & (1u << 25))) {}
  REG(RCC + 0x04) = (REG(RCC + 0x04) & ~3u) | 2u;
  while (((REG(RCC + 0x04) >> 2) & 3u) != 2u) {}
}
static char line[MAXN * 2 + 40];
int main(void) {
  clock_48mhz();
  REG(SYST + 0x04) = 48000u - 1u; REG(SYST + 0x08) = 0; REG(SYST + 0x00) = 7u;
  REG(SCB_SHPR3) = (REG(SCB_SHPR3) & 0x00FFFFFFu) | (0x80u << 24);          /* SysTick con menos prioridad que TIM3 */
  REG(RCC + 0x14) |= (1u << 17) | (1u << 18) | (1u << 19) | (1u << 22);
  REG(RCC + 0x18) |= (1u << 14);
  REG(RCC + 0x1C) |= (1u << 1);                                              /* TIM3 */
  /* USART1: PA9 TX, PA10 RX */
  REG(GA + AFRH) = (REG(GA + AFRH) & ~(0xFFu << 4)) | (0x11u << 4);
  REG(GA + MODER) = (REG(GA + MODER) & ~(0xFu << 18)) | (0xAu << 18);
  REG(GA + PUPDR) = (REG(GA + PUPDR) & ~(3u << 20)) | (1u << 20);
  REG(USART1 + 0x0C) = 417u;
  REG(USART1 + 0x00) = (1u << 5) | (1u << 3) | (1u << 2) | 1u;               /* RXNEIE TE RE UE */
  REG(NVIC_IPR + 4u * 4u) = (REG(NVIC_IPR + 16u) & ~0xFFu) | 0x00u;          /* TIM3 (IRQ16): prioridad máxima */
  REG(NVIC_IPR + 24u) = (REG(NVIC_IPR + 24u) & 0x00FFFFFFu) | (0x40u << 24);  /* USART1 (IRQ27) */
  REG(NVIC_ISER) = (1u << IRQ_TIM3) | (1u << IRQ_USART1);
  /* salidas de canal */
  for (int ch = 0; ch < 6; ch++) pmode(GB, CHPIN[ch], 1, 0, 0);
  outputs_idle();
  /* botones */
  for (uint32_t n = 3; n <= 7; n++) pmode(GA, n, 0, 1, 0);
  pmode(GB, 0, 0, 1, 0);
  uputs("\r\n" VERSION "\r\n");
  lcd_init();
  i2c_init();
  scan_slots();
  { uint8_t last = 0; ee_read(0xFF80u, &last, 1);
    int s = (last >= 1 && last <= NSLOT && used[last - 1]) ? last : next_slot(0, 1);
    if (!s || !load_slot(s)) { static const uint8_t sq[2] = {0x3F, 0x00}; load_pattern(sq, 2, 360); } }
  set_mode_fijo(800);
  uint32_t t10 = ms, tui = ms; uint32_t llen = 0;
  for (;;) {
    int c;
    while ((c = ugetc()) >= 0) {
      if (c == '\r' || c == '\n') { if (llen) { line[llen] = 0; handle(line); llen = 0; } }
      else if (llen < sizeof(line) - 1) line[llen++] = (char)c;
      else llen = 0;
    }
    if (ms - t10 >= 10u) { t10 += 10u; mode_tick(); btn_tick(); }
    if (ms - tui >= 100u) { tui = ms; ui_update(); }
    scr_step();
  }
}

/* ---------------- tabla de vectores ---------------- */
extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
void Reset_Handler(void) {
  uint32_t *s = &_sidata, *d = &_sdata;
  while (d < &_edata) *d++ = *s++;
  for (d = &_sbss; d < &_ebss;) *d++ = 0;
  main();
  for (;;) {}
}
void Default_Handler(void) { for (;;) {} }
#ifndef SIM
__attribute__((section(".isr_vector"), used)) void (*const vectors[48])(void) = {
  (void (*)(void))(&_estack), Reset_Handler, Default_Handler, Default_Handler,
  0, 0, 0, 0, 0, 0, 0, Default_Handler, 0, 0, Default_Handler, SysTick_Handler,
  /* IRQ0..IRQ31 */
  Default_Handler, 0, Default_Handler, Default_Handler, Default_Handler, Default_Handler, Default_Handler, Default_Handler,
  0, Default_Handler, Default_Handler, Default_Handler, Default_Handler, Default_Handler, Default_Handler, 0,
  TIM3_IRQHandler, Default_Handler, 0, Default_Handler, Default_Handler, Default_Handler, Default_Handler, Default_Handler,
  Default_Handler, Default_Handler, Default_Handler, USART1_IRQHandler, Default_Handler, 0, 0, 0,
};
#endif
