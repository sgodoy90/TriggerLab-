/*
 * Trigger Lab · YC600-OPEN – F1 "Generador"
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Steven Godoy. Términos adicionales sobre el nombre, el logo y el crédito: MARCA.md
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
 *   PUT · DEL · GETS       guardar, borrar y leer un patrón   PH · PHFIX   desfase de levas
 *   IGF · AUX · FAULT      señales auxiliares y fallas        BOOT         pasar al cargador (la lista completa, en LEAME.md)
 * Las 100 posiciones de fábrica solo se escriben con un PUT o un DEL explícito. Los ajustes van en bloques propios desde 0xFFC0.
 * Nunca activa la protección de lectura.
 * Licencia: GPL-3.0 (ver LICENSE en la raíz del repositorio).
 */
#include <stdint.h>
#include "font.h"

#ifndef REG
#define REG(a) (*(volatile uint32_t *)(a))
#endif
#ifndef SIM_IDLE
#define SIM_IDLE()                              /* solo para el simulador: ceder el procesador de la PC */
#endif
#define AUTOR "Steven Godoy"
#define VERSION "YC600-OPEN TRIGGER LAB 1.7.3 STM32F030C8"
static unsigned char lang = 0;                  /* idioma de la pantalla: 0 español, 1 inglés */
#define TX(es, en) (lang ? (en) : (es))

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
#define TIM_CNT 0x24u
#define TIM_CCR1 0x34u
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
static uint64_t mul32(uint32_t a, uint32_t b) { /* 32×32→64 sin __aeabi_lmul */
  uint32_t al = a & 0xFFFFu, ah = a >> 16, bl = b & 0xFFFFu, bh = b >> 16;
  uint64_t mid = (uint64_t)(ah * bl) + (uint64_t)(al * bh);
  return (uint64_t)(al * bl) + (mid << 16) + ((uint64_t)(ah * bh) << 32);
}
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
static uint32_t lut[64];                  /* byte de canales → palabra BSRR (con la polaridad aplicada) */
static volatile uint16_t nsteps = 2, idx = 0;
static uint16_t pid = 0;                  /* cambia con cada patrón cargado (el Studio lo sigue) */
static uint16_t cycle = 360;
static uint8_t inv = 0;                   /* canales invertidos (ajuste) */
static uint8_t inv_eff = 0, m_used = 0;    /* inversión aplicada: solo a los canales que usa el patrón (uno sin usar queda en reposo) */
/* Salida magnética (VR) bipolar, como el firmware de fábrica (±12 V): cada canal VR tiene una pata compañera que
   empuja hacia el otro lado. Cada salida es un puente de 4 optoacopladores (817C) con 12 V aislados (B0512S):
   la pata del canal enciende un par (+12 V) y la compañera el otro par (−12 V). ¡Nunca las dos a la vez!
   Seguido en la placa: PB2 (R10) / PB1 (R14 + R1) = CH4. Por funcionamiento: PB7 / PB9 = CH5. Medido: PB6 / PB8 = CH6 (−11 V sin carga). */
static uint8_t vrb = 1;
static const uint8_t VRPART[6] = {0xFF, 0xFF, 0xFF, 1, 9, 8};
#define PARTMASK ((1u << 1) | (1u << 9) | (1u << 8))
static uint32_t idle_w = 0, off_bits = 0;      /* BSRR en reposo; patas a dejar en 0 V (canal VR apagado por falla) */
static int32_t cal_ppm = 0;
static volatile uint16_t p_psc, p_int; static volatile uint8_t p_frac, pend;
static uint16_t cur_int = 1000; static uint8_t cur_frac, facc;
static int gen_on = 0;                    /* temporizador corriendo */
static int run = 1;                       /* el usuario quiere generar */
static uint32_t rpm16 = 0;                /* RPM ×16 aplicada ahora mismo */
/* fallas inyectadas (se aplican en la interrupción, paso a paso) */
static volatile uint8_t m_crank = 0x09, m_cam = 0x12;   /* canales del cigüeñal y de la leva */
static volatile uint8_t f_and = 0x3F, f_rev = 0, f_drop = 0, f_noise = 0;
/* Desfase de las levas, en décimas de grado del ciclo; positivo = la leva llega ANTES que en el patrón.
   Grupo 0 = leva 1 (CH2/CH5), grupo 1 = leva 2 (CH3/CH6). pb10 viene guardado con el patrón, ph10 es el ajuste
   en vivo; se aplica la suma. No se limita a la rejilla de pasos: la parte entera corre el índice (gj) y la
   fracción (gf, en 1/65536 de paso) la dispara un comparador de TIM3 en medio del paso. */
static int16_t pb10[2] = {0, 0}, ph10[2] = {0, 0};
static volatile uint8_t ph_on = 0, gm[2] = {0, 0};      /* algún desfase activo; canales de cada grupo */
static volatile uint16_t gj[2], gf[2];
static uint8_t cv = 0, gnx[2];                          /* canales puestos ahora; lo que toca al cumplirse la fracción */
static uint16_t a_now = 1000, a_next = 1000;            /* duración del paso en curso y del siguiente (ARR tiene precarga) */
static volatile uint16_t ft_start = 0xFFFF, ft_len = 0, fx_pos = 0xFFFF;
static uint16_t lfsr = 0xACE1u;
#define F_NOCAM 1u
#define F_NOCRANK 2u
#define F_TOOTH 4u
#define F_EXTRA 8u
#define F_REV 16u
#define F_DROP 32u
#define F_NOISE 64u
static uint8_t flt = 0, ft_k = 0;
static uint32_t drop_off = 300, drop_per = 2000, drop_t0 = 0;
/* IGF simulado en CH3 (Hall). Las ECU Toyota cortan la inyección si no vuelve el IGF del encendedor.
   Un pulso por cilindro, atado a la rueda (no al IGT de la ECU): igf_ph = grados desde el inicio del ciclo
   hasta el pulso del primer cilindro (0° = con el pulso NE, donde la ECU da la chispa), igf_w = ancho en grados. En el CH3 un 1 baja la salida a 0 V (el
   transistor la lleva a masa) y un 0 la deja en la amplitud Hall: con la perilla en ~5 V queda como la
   línea IGF real (5 V con pulsos a 0 V). igf_inv = pulsos hacia arriba. Ocupa el CH3 aunque el patrón lo use. */
static uint8_t igf_cyl = 0, igf_w = 30, igf_inv = 0;  /* igf_cyl 0 = apagado; 2…8 */
static uint16_t igf_ph = 0;                          /* 0° = con la chispa: probado en la ECU 89661-02170 (4A-FE) */
static uint8_t igf_map[MAXN / 8u];
static volatile uint8_t igf_on = 0, igf_lock = 0;   /* igf_lock: amplitud Hall demasiado alta → CH3 fijo en 0 V */
#define IGF_MAX_MV 7000u
#define IGF_MIN_MV 3500u

/* Salidas auxiliares: el CH3 (Hall) y el CH6 (VR) pueden dar una señal propia cuando el patrón no los usa.
   Cada una tiene su temporizador (TIM14 y TIM16) y su par de patas; la interrupción del patrón no las toca, así
   que no se atrasan entre sí. Índice 0 = CH3, 1 = CH6. ax_p / ax_q son los dos ajustes de cada modo. */
enum { AX_OFF, AX_VSS, AX_FREQ, AX_FLEX, AX_LVL, AX_N, AX_IGF = AX_N };
static uint8_t ax_mode[2] = {0, 0};
static int32_t ax_p[2][AX_N] = {{0, 60, 1000, 10, 0}, {0, 60, 1000, 10, 0}};         /* km/h · Hz×10 · % de etanol · 0/1 */
static int32_t ax_q[2][AX_N] = {{0, 2548, 50, 25, 0}, {0, 2548, 50, 25, 0}};         /* pulsos/km · % en alto · °C */
static const int32_t AX_LIM[AX_N][4] = {{0, 0, 0, 0}, {0, 400, 100, 60000}, {1, 100000, 1, 99}, {0, 100, -40, 125}, {0, 1, 0, 0}};
static const uint8_t AX_BIT[2] = {4u, 32u};
static const uint32_t AX_PINS[2] = {1u << 5, (1u << 6) | (1u << 8)};
static const uint32_t AX_TIM[2] = {0x40002000u, 0x40014400u};                         /* TIM14, TIM16 */
static const uint8_t AX_IRQ[2] = {19, 21};
static uint8_t ax_own = 0;                                                            /* canales que ahora son auxiliares */
static volatile uint8_t ax_run[2] = {0, 0}, ax_lv[2] = {0, 0};
static volatile uint16_t ax_t[2][2];                                                  /* duración en bajo y en alto */
static uint32_t ax_w[2][2];                                                           /* palabras BSRR en bajo y en alto */
static uint8_t ax_new = 1; static uint32_t ax_save_t = 0; static uint8_t ax_dirty = 0;
static uint32_t ax_pins(uint8_t own) { return ((own & 4u) ? AX_PINS[0] : 0u) | ((own & 32u) ? AX_PINS[1] : 0u); }
static void ax_stop(int k) {
  uint32_t t = AX_TIM[k]; REG(t + TIM_DIER) = 0; REG(t + TIM_CR1) = 0; REG(t + TIM_SR) = 0; ax_run[k] = 0;
}
static void ax_out(uint32_t w) { REG(GB + BSRR) = (w >> 16) << 16; REG(GB + BSRR) = w; }   /* primero apaga; la 2.ª repite el apagado */
static void ax_isr(int k) {
  REG(AX_TIM[k] + TIM_SR) = 0; if (!ax_run[k]) return;
  uint8_t v = ax_lv[k] ^ 1u; ax_lv[k] = v; ax_out(ax_w[k][v]);
  REG(AX_TIM[k] + TIM_ARR) = ax_t[k][v ^ 1u];                                         /* precarga: vale para el tramo siguiente */
}
void TIM14_IRQHandler(void) { ax_isr(0); }
void TIM16_IRQHandler(void) { ax_isr(1); }

static void wheel_detect(void);
static uint32_t bsrr_of(uint8_t b) {
  uint32_t set = 0, all = CHMASK | (vrb ? PARTMASK : 0u), ax = ax_pins(ax_own);
  for (int ch = 0; ch < 6; ch++) {
    int hi = (int)(((b ^ inv_eff) >> ch) & 1u);
    if (hi) set |= 1u << CHPIN[ch];
    else if (vrb && VRPART[ch] != 0xFF) set |= 1u << VRPART[ch];   /* canal en bajo: la compañera lleva la salida a −12 V */
  }
  set &= ~ax; all &= ~ax;                                                               /* las auxiliares no se tocan */
  return set | ((all & ~set) << 16);
}
static uint32_t vr_bits(uint8_t chmask) {      /* patas de los canales VR (y sus compañeras) incluidos en chmask */
  uint32_t o = 0;
  for (int ch = 3; ch < 6; ch++) if ((chmask >> ch) & 1u) { o |= 1u << CHPIN[ch]; if (VRPART[ch] != 0xFF) o |= 1u << VRPART[ch]; }
  return o & ~ax_pins(ax_own);
}
static void ch_out(uint8_t v) {
  uint32_t w = lut[v & 0x3Fu];
  if (off_bits) w = (w & ~off_bits) | (off_bits << 16);          /* canal VR sin señal: 0 V, no −12 V */
  REG(GB + BSRR) = (w >> 16) << 16;                              /* primero apaga (los optos tardan más en apagar) */
  REG(GB + BSRR) = w & 0xFFFFu;                                   /* y después enciende */
}
static void cam_edge(uint32_t g) {                                /* se cumplió la fracción de paso del grupo g */
  uint8_t m = gm[g]; if (igf_on) m &= (uint8_t)~4u;
  cv = (uint8_t)((cv & ~m) | (gnx[g] & m & f_and)); ch_out(cv);
}
#define FINE_MIN 1500u                                            /* pasos de menos de ~31 µs: el desfase se redondea al paso */
void TIM3_IRQHandler(void) {
  uint32_t sr = REG(TIM3 + TIM_SR);
  if (!(sr & 1u)) {                                               /* solo comparadores: flanco de leva en medio del paso */
    uint32_t en = REG(TIM3 + TIM_DIER), hit = sr & en & 6u;
    REG(TIM3 + TIM_SR) = ~hit; REG(TIM3 + TIM_DIER) = en & ~hit;
    if (hit & 2u) cam_edge(0);
    if (hit & 4u) cam_edge(1);
    return;
  }
  REG(TIM3 + TIM_DIER) = 1u; REG(TIM3 + TIM_SR) = 0;
  a_now = a_next;
  uint16_t n = nsteps, i = idx;
  uint8_t v = pat[i], arm = 0;
  if (ph_on) for (uint32_t g = 0; g < 2u; g++) {
    uint16_t j = gj[g]; uint8_t m = gm[g], a = pat[j], b = a;
    if (gf[g]) {                                                  /* antes de la fracción va el paso anterior; en reversa, al revés */
      b = pat[j ? j - 1u : n - 1u];
      if (a_now < FINE_MIN) { if (gf[g] >= 32768u) a = b; b = a; }
      else if (f_rev) { uint8_t t = a; a = b; b = t; }
    }
    v = (uint8_t)((v & ~m) | (b & m));
    if ((a ^ b) & m & f_and) { gnx[g] = a; arm |= (uint8_t)(2u << g); }
    if (!f_rev) { if (++j >= n) j = 0; } else j = j ? (uint16_t)(j - 1u) : (uint16_t)(n - 1u);
    gj[g] = j;
  }
  if (ft_len) { uint16_t d = i >= ft_start ? (uint16_t)(i - ft_start) : (uint16_t)(i + n - ft_start); if (d < ft_len) v &= (uint8_t)~m_crank; }
  if (i == fx_pos) v |= m_crank;
  if (f_noise) { lfsr = (uint16_t)((lfsr >> 1) ^ ((0u - (lfsr & 1u)) & 0xB400u)); if ((lfsr & 0xFFu) < f_noise) v ^= m_crank; }
  v &= f_and;
  if (igf_on) v = (uint8_t)((v & ~4u) | ((igf_lock ? 1u : ((igf_map[i >> 3] >> (i & 7u)) & 1u)) << 2));
  cv = v;
  if (f_drop) { REG(GB + BSRR) = (idle_w >> 16) << 16; REG(GB + BSRR) = idle_w & 0xFFFFu; arm = 0; }
  else ch_out(v);
  if (!f_rev) { if (++i >= n) i = 0; }
  else i = i ? (uint16_t)(i - 1u) : (uint16_t)(n - 1u);
  idx = i;
  if (pend) { REG(TIM3 + TIM_PSC) = p_psc; cur_int = p_int; cur_frac = p_frac; pend = 0; }
  facc = (uint8_t)(facc + cur_frac);
  uint32_t a = cur_int + (facc < cur_frac ? 1u : 0u);
  REG(TIM3 + TIM_ARR) = a - 1u; a_next = (uint16_t)a;
  for (uint32_t g = 0; g < 2u; g++) if (arm & (2u << g)) {
    uint32_t c = ((uint32_t)a_now * (f_rev ? 65536u - gf[g] : gf[g])) >> 16;
    REG(TIM3 + TIM_CCR1 + 4u * g) = c; REG(TIM3 + TIM_SR) = ~(2u << g);
    if (REG(TIM3 + TIM_CNT) >= c) cam_edge(g);                    /* ya pasó: ahora mismo */
    else REG(TIM3 + TIM_DIER) = REG(TIM3 + TIM_DIER) | (2u << g);
  }
}
/* ---- amplitud Hall: PA0 (ADC_IN0) mide la salida de la fuente Hall (XL1509 + perilla) ----
   En la placa: salida de la fuente → R17 100 kΩ → capacitor (filtro) → 10 kΩ → PA0. El firmware de fábrica la mostraba
   en el display (de ~1,2 V con la perilla al mínimo hasta ~12 V). hk = voltios reales por voltio en la pata, × 1000. */
#define ADC1 0x40012400u
static uint32_t hk = 11000u, hall_pin = 0, hall_mv = 0;
static int adc_wait(uint32_t reg, uint32_t bit, int set) { for (uint32_t t = 0; t < 200000u; t++) if (((REG(reg) & bit) != 0) == set) return 1; return 0; }
static int adc_ok = 0;
static void adc_init(void) {
  REG(GA + MODER) |= 3u;                                          /* PA0 analógica */
  REG(GA + PUPDR) &= ~3u;
  REG(RCC + 0x18) |= 1u << 9;                                     /* ADC */
  REG(ADC1 + 0x10) = 2u << 30;                                    /* reloj PCLK/4 = 12 MHz */
  if (REG(ADC1 + 0x08) & 1u) { REG(ADC1 + 0x08) |= 2u; adc_wait(ADC1 + 0x08, 1u, 0); }
  REG(ADC1 + 0x08) |= 1u << 31;                                   /* calibración */
  if (!adc_wait(ADC1 + 0x08, 1u << 31, 0)) return;
  REG(ADC1 + 0x08) |= 1u;                                         /* ADEN */
  if (!adc_wait(ADC1 + 0x00, 1u, 1)) return;
  REG(ADC1 + 0x14) = 7u;                                          /* 239,5 ciclos de muestreo */
  REG(ADC1 + 0x28) = 1u;                                          /* canal 0 = PA0 */
  adc_ok = 1;
}
static void hall_read(void) {
  if (!adc_ok) return;
  uint32_t acc = 0;
  for (int k = 0; k < 8; k++) { REG(ADC1 + 0x08) |= 1u << 2; if (!adc_wait(ADC1 + 0x00, 1u << 2, 1)) return; acc += REG(ADC1 + 0x40) & 0xFFFu; }
  hall_pin = udivmod(acc * 3300u / 8u, 4095u).q;                  /* mV en la pata (VDDA 3,3 V) */
  hall_mv = udivmod(hall_pin * hk, 1000u).q;
}
static void rebuild_lut(void);
static void outputs_idle(void);
/* protección del IGF: la perilla Hall es de hardware; si con el IGF activo la amplitud medida pasa de 7 V,
   el CH3 queda en 0 V (lo mismo que hace el encendedor) hasta que se baje la perilla */
static void igf_guard(void) {
  uint8_t lk = (uint8_t)(igf_cyl && adc_ok && hall_mv > IGF_MAX_MV);
  if (lk == igf_lock) return;
  igf_lock = lk; rebuild_lut(); if (!gen_on) outputs_idle();
}
/* bloque de ajustes 2 (0xFFD0): 'T','2', hk (16 bits), suma */
#define CFG2_ADDR 0xFFD0u
static int ee_read(uint32_t a, uint8_t *buf, uint32_t n);
static int ee_write(uint32_t a, const uint8_t *buf, uint32_t n);
static void cfg2_save(void) { uint8_t b[5] = {'T', '2', (uint8_t)hk, (uint8_t)(hk >> 8), 0}; b[4] = (uint8_t)~(b[0] + b[1] + b[2] + b[3]); ee_write(CFG2_ADDR, b, 5); }
static void cfg2_load(void) { uint8_t b[5]; if (!ee_read(CFG2_ADDR, b, 5) || b[0] != 'T' || b[1] != '2' || b[4] != (uint8_t)~(b[0] + b[1] + b[2] + b[3])) return;
  uint32_t k = b[2] | (b[3] << 8); if (k >= 2000u && k <= 40000u) hk = k; }
/* bloque de ajustes 3 (0xFFE0): 'T','3', IGF (cilindros, fase 16 bits, ancho, invertido), suma */
#define CFG3_ADDR 0xFFE0u
static void cfg3_save(void) {
  uint8_t b[8] = {'T', '3', igf_cyl, (uint8_t)igf_ph, (uint8_t)(igf_ph >> 8), igf_w, igf_inv, 0}, s = 0, old[8];
  for (int i = 0; i < 7; i++) s = (uint8_t)(s + b[i]); b[7] = (uint8_t)~s;
  int same = ee_read(CFG3_ADDR, old, 8); for (int i = 0; same && i < 8; i++) if (old[i] != b[i]) same = 0;
  if (!same) ee_write(CFG3_ADDR, b, 8);
}
static void cfg3_load(void) {
  uint8_t b[8], s = 0; if (!ee_read(CFG3_ADDR, b, 8) || b[0] != 'T' || b[1] != '3') return;
  for (int i = 0; i < 7; i++) s = (uint8_t)(s + b[i]); if (b[7] != (uint8_t)~s) return;
  uint16_t ph = (uint16_t)(b[3] | (b[4] << 8));
  if ((b[2] == 0 || (b[2] >= 2 && b[2] <= 8)) && ph < 720u && b[5] >= 1 && b[5] <= 180) { igf_cyl = b[2]; igf_ph = ph; igf_w = b[5]; igf_inv = b[6] & 1u; }
}
static void outputs_idle(void) { REG(GB + BSRR) = (idle_w >> 16) << 16; REG(GB + BSRR) = idle_w & 0xFFFFu; }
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
  uint32_t lim = ph_on ? 700u : 200u;                                        /* con desfase la interrupción es más larga */
  if (!psc && pi < lim) { pi = lim; pf = 0; ok = 0; }                        /* máx. 240 000 pasos/s (68 000 con desfase) */
  if (!gen_on) {
    cur_int = (uint16_t)pi; cur_frac = (uint8_t)pf; facc = 0; pend = 0; a_now = a_next = (uint16_t)pi;
    REG(TIM3 + TIM_PSC) = psc; REG(TIM3 + TIM_ARR) = pi - 1u;
    REG(TIM3 + TIM_EGR) = 1u; REG(TIM3 + TIM_SR) = 0;
    REG(TIM3 + TIM_DIER) = 1u; REG(TIM3 + TIM_CR1) = (1u << 7) | 1u;     /* ARPE + CEN */
    gen_on = 1;
  } else {
    p_psc = (uint16_t)psc; p_int = (uint16_t)pi; p_frac = (uint8_t)pf; pend = 1;
  }
  return ok;
}
static void faults_apply(void);
static void rebuild_lut(void) {
  /* el IGF del CH3 tiene su propia polaridad («pulsos hacia arriba»): la inversión Hall no lo toca */
  inv_eff = (uint8_t)(inv & m_used & ~(igf_cyl ? 4u : 0u));
  { uint8_t own = 0;                               /* un canal que usa el patrón deja de ser auxiliar antes de armar la tabla */
    for (int k = 0; k < 2; k++) { if (ax_mode[k] && !(m_used & AX_BIT[k])) own |= AX_BIT[k]; else if (ax_run[k]) ax_stop(k); }
    if (own != ax_own) { ax_own = own; ax_new = 1; } }
  REG(NVIC_ICER) = 1u << IRQ_TIM3;                 /* que la interrupción no lea la tabla a medio armar */
  for (uint32_t b = 0; b < 64u; b++) lut[b] = bsrr_of((uint8_t)b);
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
  uint32_t z = vrb ? vr_bits(0x38u) : 0u;          /* en reposo las VR quedan en 0 V (ambas patas abajo) */
  idle_w = (lut[(igf_cyl && igf_lock) ? 4u : 0u] & ~z) | (z << 16);   /* IGF bloqueado: CH3 a 0 V también parado */
  REG(GB + BSRR) = (PARTMASK & ~ax_pins(ax_own)) << 16;                 /* compañeras abajo antes de nada */
  for (int ch = 3; ch < 6; ch++) pmode(GB, VRPART[ch], 1, 0, 0);
  faults_apply();
}
static int16_t ph_wrap(int32_t d) { int32_t c = cycle * 10; while (d > c / 2) d -= c; while (d < -(c / 2)) d += c; return (int16_t)d; }
static void phase_apply(void) {
  uint32_t n = nsteps, c10 = cycle * 10u; uint16_t w[2], f[2]; uint8_t on = 0;
  for (int g = 0; g < 2; g++) {
    int32_t d = -ph_wrap(pb10[g] + ph10[g]); if (d < 0) d += (int32_t)c10;          /* atraso equivalente, 0…ciclo */
    uint32_t x = (uint32_t)udiv64(((uint64_t)((uint32_t)d * n) << 16) + c10 / 2u, c10);   /* pasos, con 16 bits de fracción */
    w[g] = (uint16_t)(x >> 16); f[g] = (uint16_t)x; if (w[g] >= n) { w[g] = 0; f[g] = 0; }
    if (d && gm[g]) on = 1;
  }
  REG(NVIC_ICER) = 1u << IRQ_TIM3;
  for (int g = 0; g < 2; g++) { gf[g] = f[g]; gj[g] = (uint16_t)(idx >= w[g] ? idx - w[g] : idx + n - w[g]); }
  ph_on = on;
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
}
static void set_phase(int g, int32_t d10) { ph10[g] = ph_wrap(d10); phase_apply(); if (gen_on) set_rate(rpm16); }
/* desfase total del grupo de un canal, en pasos enteros de atraso: solo para dibujar */
static uint32_t ph_steps(int ch) {
  for (int g = 0; g < 2; g++) if (ch >= 0 && ((gm[g] >> ch) & 1u)) {
    int32_t d = -ph_wrap(pb10[g] + ph10[g]); if (d < 0) d += cycle * 10;
    uint32_t w = udivmod((uint32_t)d * nsteps + cycle * 5u, cycle * 10u).q; return w >= nsteps ? 0u : w;
  }
  return 0;
}
/* diente número k del cigüeñal (1 = primero): se fuerza en bajo mientras dura */
static int fault_tooth(uint32_t k) {
  ft_len = 0; ft_start = 0xFFFF; flt &= (uint8_t)~F_TOOTH; ft_k = 0;
  if (!k || !m_crank) return 1;
  uint8_t m = (uint8_t)(m_crank & (uint8_t)(0u - m_crank));                 /* un canal del cigüeñal */
  uint16_t n = nsteps; uint32_t c = 0;
  for (uint16_t i = 0; i < n; i++) {
    uint16_t pv = i ? (uint16_t)(i - 1u) : (uint16_t)(n - 1u);
    if ((pat[i] & m) && !(pat[pv] & m) && ++c == k) {
      uint16_t len = 0; while (len < n && (pat[(i + len) % n] & m)) len++;
      ft_start = i; ft_len = len; flt |= F_TOOTH; ft_k = (uint8_t)k; return 1;
    }
  }
  return 0;
}
/* pulso falso en medio del tramo bajo más largo del cigüeñal (el hueco) */
static void fault_extra(int on) {
  fx_pos = 0xFFFF; flt &= (uint8_t)~F_EXTRA;
  if (!on || !m_crank) return;
  uint8_t m = (uint8_t)(m_crank & (uint8_t)(0u - m_crank));
  uint16_t n = nsteps, best = 0, bpos = 0;
  for (uint16_t i = 0; i < n; i++) {
    uint16_t pv = i ? (uint16_t)(i - 1u) : (uint16_t)(n - 1u);
    if (!(pat[i] & m) && (pat[pv] & m)) { uint16_t len = 0; while (len < n && !(pat[(i + len) % n] & m)) len++; if (len > best) { best = len; bpos = i; } }
  }
  if (best >= 2) { fx_pos = (uint16_t)((bpos + best / 2u) % n); flt |= F_EXTRA; }
}
static void faults_apply(void) {                              /* máscaras simples según flt */
  uint8_t a = 0x3F;
  if (flt & F_NOCAM) a &= (uint8_t)~m_cam;
  if (flt & F_NOCRANK) a &= (uint8_t)~m_crank;
  f_and = a; f_rev = (flt & F_REV) ? 1 : 0;
  off_bits = vrb ? vr_bits((uint8_t)(~a & 0x3Fu)) : 0u;
  if (!(flt & F_DROP)) f_drop = 0;
  if (!(flt & F_NOISE)) f_noise = 0;
}
/* arma el mapa del IGF para el patrón cargado (un paso como mínimo por pulso) */
static void igf_build(void) {
  REG(NVIC_ICER) = 1u << IRQ_TIM3;
  for (uint32_t k = 0; k < sizeof igf_map; k++) igf_map[k] = 0;
  uint32_t n = nsteps, cnt = 0;
  if (igf_cyl >= 2u && igf_cyl <= 8u && n >= 2u) {
    uint32_t per = udivmod(7200u, igf_cyl).q;                          /* décimas de grado entre cilindros */
    uint32_t st = udivmod((uint32_t)cycle * 10u, n).q, wd = igf_w * 10u;
    if (wd < st) wd = st;
    for (uint32_t i = 0; i < n; i++) {
      uint32_t a = udivmod(i * cycle * 10u, n).q;
      uint32_t d = udivmod(a + 7200u - igf_ph * 10u, per).r;
      if (d < wd) { igf_map[i >> 3] |= (uint8_t)(1u << (i & 7u)); cnt++; }
    }
    if (igf_inv) for (uint32_t i = 0; i < n; i++) igf_map[i >> 3] ^= (uint8_t)(1u << (i & 7u));
  }
  igf_on = cnt ? 1u : 0u;
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
}
/* ---- salidas auxiliares: cálculo y arranque ---- */
static int ax_state(int k) { return !ax_mode[k] ? 0 : (m_used & AX_BIT[k]) ? 2 : run ? 1 : 0; }   /* 2 = el patrón usa el canal */
static void ax_apply(int k) {
  if (!(ax_own & AX_BIT[k])) { ax_stop(k); return; }
  uint32_t t = AX_TIM[k], idle = AX_PINS[k] << 16;                                    /* reposo: CH3 en alto, CH6 en 0 V */
  /* en el CH3 la pata en 1 lleva la salida a 0 V; en el CH6 la pata da +12 V y su compañera −12 V */
  uint32_t hi = k ? (1u << 6) | (1u << 24) : 1u << 21, lo = k ? (1u << 22) | (vrb ? 1u << 8 : 1u << 24) : 1u << 5;
  uint8_t md = ax_mode[k]; int32_t p = ax_p[k][md], q = ax_q[k][md];
  if (!run) { ax_stop(k); ax_out(idle); return; }
  if (md == AX_LVL) { ax_stop(k); ax_out(p ? hi : k ? idle : lo); return; }
  if (md == AX_VSS && !p) { ax_stop(k); ax_out(idle); return; }                        /* 0 km/h */
  uint32_t clk = (uint32_t)(48000000 + 48 * cal_ppm), T, L;                           /* ticks: periodo y tiempo en bajo */
  if (md == AX_VSS) { T = (uint32_t)udiv64(mul32(clk, 3600u), (uint32_t)(p * q)); L = T / 2u; }
  else if (md == AX_FREQ) { T = (uint32_t)udiv64(mul32(clk, 10u), (uint32_t)p); L = T - (uint32_t)udiv64(mul32(T, (uint32_t)q), 100u); }
  else { T = udivmod(clk, (uint32_t)(50 + p)).q; L = (uint32_t)udiv64(mul32(clk, (uint32_t)(165 + 4 * (q + 40))), 165000u); }  /* 1 ms = −40 °C, 5 ms = 125 °C */
  if (T < 960u) T = 960u;
  if (L < 480u) L = 480u;                                                               /* ningún tramo de menos de 10 µs */
  if (L > T - 480u) L = T - 480u;
  uint32_t H = T - L, psc = udivmod(H > L ? H : L, 60000u).q; int slow = ax_run[k] && REG(t + TIM_PSC) > 80u;
  if (psc) { H = udivmod(H, psc + 1u).q; L = udivmod(L, psc + 1u).q; }
  if (H < 2u) H = 2u;
  if (L < 2u) L = 2u;
  REG(NVIC_ICER) = 1u << AX_IRQ[k];
  ax_w[k][0] = lo; ax_w[k][1] = hi; ax_t[k][0] = (uint16_t)(L - 1u); ax_t[k][1] = (uint16_t)(H - 1u);
  REG(t + TIM_PSC) = psc;
  if (ax_run[k] && !slow) REG(t + TIM_ARR) = ax_t[k][ax_lv[k] ^ 1u];                 /* entra en el próximo flanco, sin cortar el pulso */
  else {                                                                              /* arranque, o el tramo en curso era muy largo */
    REG(t + TIM_CR1) = 0; ax_lv[k] = 1; ax_out(hi);
    REG(t + TIM_ARR) = ax_t[k][1]; REG(t + TIM_EGR) = 1u; REG(t + TIM_SR) = 0; REG(t + TIM_ARR) = ax_t[k][1];
    REG(t + TIM_CR1) = 1u << 7; REG(t + TIM_ARR) = ax_t[k][0];
    ax_run[k] = 1; REG(t + TIM_DIER) = 1u; REG(t + TIM_CR1) = (1u << 7) | 1u;
  }
  REG(NVIC_ISER) = 1u << AX_IRQ[k];
}
/* bloque de ajustes 4 (0xFFF0): 'T','4', por canal: modo + bit 16 de p, p (16 bits), q (16 bits); suma */
#define CFG4_ADDR 0xFFF0u
static void cfg4_pack(uint8_t *b) {
  uint8_t s = 'T' + '4'; b[0] = 'T'; b[1] = '4';
  for (int k = 0; k < 2; k++) { uint8_t *o = b + 2 + 5 * k; uint32_t p = (uint32_t)ax_p[k][ax_mode[k]], q = (uint32_t)ax_q[k][ax_mode[k]];
    o[0] = (uint8_t)(ax_mode[k] | (((p >> 16) & 1u) << 4)); o[1] = (uint8_t)p; o[2] = (uint8_t)(p >> 8); o[3] = (uint8_t)q; o[4] = (uint8_t)(q >> 8);
    for (int i = 0; i < 5; i++) s = (uint8_t)(s + o[i]); }
  b[12] = (uint8_t)~s;
}
static void cfg4_save(void) {
  uint8_t b[13], old[13]; cfg4_pack(b); ax_dirty = 0;
  int same = ee_read(CFG4_ADDR, old, 13); for (int i = 0; same && i < 13; i++) if (old[i] != b[i]) same = 0;
  if (!same) ee_write(CFG4_ADDR, b, 13);
}
static int ax_valid(uint32_t m, int32_t p, int32_t q) { return m < AX_N && p >= AX_LIM[m][0] && p <= AX_LIM[m][1] && q >= AX_LIM[m][2] && q <= AX_LIM[m][3]; }
static void cfg4_load(void) {
  uint8_t b[13], s = 0; if (!ee_read(CFG4_ADDR, b, 13) || b[0] != 'T' || b[1] != '4') return;
  for (int i = 0; i < 12; i++) s = (uint8_t)(s + b[i]); if (b[12] != (uint8_t)~s) return;
  for (int k = 0; k < 2; k++) { const uint8_t *o = b + 2 + 5 * k; uint32_t m = o[0] & 15u;
    int32_t p = (int32_t)(o[1] | (o[2] << 8) | ((uint32_t)(o[0] >> 4) << 16)), q = m == AX_FLEX ? (int16_t)(o[3] | (o[4] << 8)) : (o[3] | (o[4] << 8));
    if (ax_valid(m, p, q)) { ax_mode[k] = (uint8_t)m; ax_p[k][m] = p; ax_q[k][m] = q; } }
  if (igf_cyl) ax_mode[0] = 0;
}
static void ax_touch(void) { ax_new = 1; ax_dirty = 1; ax_save_t = ms; }
static void ax_set(int k, uint8_t m) {                                                /* cambia de señal; en el CH3 desplaza al IGF */
  if (m && !k && igf_cyl) { igf_cyl = 0; igf_build(); igf_lock = 0; cfg3_save(); }
  ax_mode[k] = m; ax_touch(); rebuild_lut();
  if (!gen_on) outputs_idle();
}
static void ax_igf_wins(void) { if (igf_cyl && ax_mode[0]) ax_set(0, 0); }            /* el IGF también va por el CH3 */
static void ax_tick(void) {                                                           /* cada 10 ms: sigue a STOP, a la calibración y a ±12 V */
  static uint8_t r0 = 2, v0 = 2; static int32_t c0 = 0;
  if ((uint8_t)run != r0 || vrb != v0 || cal_ppm != c0) { r0 = (uint8_t)run; v0 = vrb; c0 = cal_ppm; ax_new = 1; }
  if (ax_new) { ax_new = 0; ax_apply(0); ax_apply(1); }
  if (ax_dirty && ms - ax_save_t > 3000u) cfg4_save();                                /* se guarda solo, 3 s después del último cambio */
}
static void faults_clear(void) { flt = 0; ft_len = 0; ft_start = 0xFFFF; fx_pos = 0xFFFF; ft_k = 0; f_noise = 0; f_drop = 0; faults_apply(); }
static void load_pattern(const uint8_t *src, uint16_t n, uint16_t cyc) {
  REG(NVIC_ICER) = 1u << IRQ_TIM3;
  for (uint16_t i = 0; i < n; i++) pat[i] = src[i] & 0x3Fu;
  nsteps = n; idx = 0; cycle = cyc; pid++; ph_on = 0;
  ft_len = 0; ft_start = 0xFFFF; fx_pos = 0xFFFF; flt &= (uint8_t)~(F_TOOTH | F_EXTRA); ft_k = 0;
  pb10[0] = pb10[1] = ph10[0] = ph10[1] = 0;
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
  if (gen_on) { gen_stop(); }
  wheel_detect();
  igf_build();
  rebuild_lut();                                   /* la inversión depende de los canales que usa este patrón */
  set_rate(rpm16);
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
  if (flt & F_DROP) { uint32_t ph = udivmod(ms - drop_t0, drop_per).r; f_drop = ph < drop_off; }   /* señal intermitente */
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

/* ---------------- patrones guardados ----------------
 *   1–100   Fábrica: posiciones de la EEPROM en el formato del YC600 original (512 bytes cada una)
 *   101–211 Mis patrones: registros compactos «TP» de 128 bytes en la parte libre de la EEPROM (0xC800–0xFF7F)
 *   301–    Biblioteca: registros «TP» fijos dentro del STM32 (lib.h, generado desde patrones/)
 */
#define NSLOT 100
#define USER_BASE 0xC800u
#define USER_FIRST 101
#define USER_N 111
#define LIB_FIRST 301
#include "lib.h"
static int slot = 0;                       /* 0 = patrón cargado por USB */
static char pname[33] = "SIN PATRON";
static uint8_t wbuf[MAXN];               /* búfer compartido: carga, vista previa, lecturas */
static int pv_slot = -1;                  /* posición cuya vista previa está en wbuf */
static uint16_t ulist[NSLOT + USER_N + LIB_N], nused = 0, g_end[3];
static int ee_write(uint32_t a, const uint8_t *buf, uint32_t n);
static char *put_u(char *d, uint32_t v);
static char *put_s(char *d, const char *s);
static uint8_t yc_to_ch(uint8_t b) { return (uint8_t)(((b >> 3) & 7u) | ((b & 7u) << 3)); }
static uint8_t ch_to_yc(uint8_t c) { return (uint8_t)(((c & 7u) << 3) | ((c >> 3) & 7u)); }
static int slot_meta(int s, uint16_t *n, uint8_t *zh, uint8_t *en) {
  uint8_t t[6];
  if (!ee_read((uint32_t)(s - 1) * 0x200u + 0x1F6u, t, 6)) return 0;
  *n = (uint16_t)((t[0] << 8) | t[1]); *zh = t[3]; *en = t[5];
  return 1;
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
/* ---- formato compacto TP ---- */
static void name_copy(char *d, const uint8_t *s, uint32_t len, uint32_t max) {
  uint32_t k = 0; if (len > max) len = max;
  for (uint32_t i = 0; i < len; i++) if (s[i] >= 32 && s[i] < 127) d[k++] = (char)s[i];
  d[k] = 0;
}
static int tp_decode(const uint8_t *r, uint32_t avail, uint8_t *out, uint16_t *n, uint16_t *cyc, char *name) {
  if (r[0] != 'T' || r[1] != 'P') return 0;
  uint16_t nn = (uint16_t)(r[2] | (r[3] << 8)); uint32_t k = r[5], mp = (uint32_t)r[6] | ((uint32_t)r[7] << 8) | ((uint32_t)r[8] << 16);
  if (nn < 2 || nn > MAXN || k > 6u) return 0;
  uint32_t nb = (nn + 7u) >> 3;
  if (28u + k * nb > avail) return 0;
  uint8_t sum = 0; for (int i = 0; i < 26; i++) sum = (uint8_t)(sum + r[i]);
  for (uint32_t i = 0; i < k * nb; i++) sum = (uint8_t)(sum + r[28 + i]);
  if (sum != r[26]) return 0;
  if (name) name_copy(name, r + 10, r[9], 16);
  if (!out) { *n = nn; *cyc = r[4] ? 720 : 360; return 1; }
  for (uint16_t i = 0; i < nn; i++) out[i] = 0;
  for (int ch = 0; ch < 6; ch++) {
    uint32_t sg = (mp >> (3 * ch)) & 7u;
    if (!sg || sg > k) continue;
    const uint8_t *b = r + 28 + (sg - 1u) * nb;
    for (uint16_t i = 0; i < nn; i++) if ((b[i >> 3] >> (i & 7u)) & 1u) out[i] |= (uint8_t)(1u << ch);
  }
  *n = nn; *cyc = r[4] ? 720 : 360;
  return 1;
}
/* El desfase guardado va en los últimos 5 bytes del registro ('F' + dos valores de 16 bits en décimas de grado), con su
   suma en r[27]. Los registros viejos tienen ceros ahí: sin desfase. Un firmware viejo ignora estos bytes. */
static int16_t rd_ph[2];                                  /* desfase del último patrón leído */
static uint8_t tp_phsum(const uint8_t *r) { uint8_t s = 0xA5; for (int i = 123; i < 128; i++) s = (uint8_t)(s + r[i]); return s; }
static void tp_getph(const uint8_t *r) {
  rd_ph[0] = rd_ph[1] = 0;
  if (r[123] != 'F' || r[27] != tp_phsum(r) || 28u + r[5] * ((((uint32_t)r[2] | ((uint32_t)r[3] << 8)) + 7u) >> 3) > 123u) return;
  for (int g = 0; g < 2; g++) { int16_t v = (int16_t)(r[124 + 2 * g] | (r[125 + 2 * g] << 8)); if (v >= -3600 && v <= 3600) rd_ph[g] = v; }
}
static int tp_setph(uint8_t *r, int16_t a, int16_t b) {
  if (28u + r[5] * ((((uint32_t)r[2] | ((uint32_t)r[3] << 8)) + 7u) >> 3) > 123u) return !(a || b);   /* no cabe */
  for (int i = 123; i < 128; i++) r[i] = 0;
  r[27] = 0;
  if (a || b) { r[123] = 'F'; r[124] = (uint8_t)a; r[125] = (uint8_t)((uint16_t)a >> 8); r[126] = (uint8_t)b; r[127] = (uint8_t)((uint16_t)b >> 8); r[27] = tp_phsum(r); }
  return 1;
}
static int tp_encode(const uint8_t *p, uint16_t n, uint16_t cyc, const char *name, uint8_t *r) {
  int sig[6], k = 0; uint32_t mp = 0, nb = (n + 7u) >> 3;
  for (int ch = 0; ch < 6; ch++) {
    int any = 0; for (uint16_t i = 0; i < n && !any; i++) any = (p[i] >> ch) & 1u;
    if (!any) continue;
    int idx = -1;
    for (int j = 0; j < k && idx < 0; j++) { int eq = 1; for (uint16_t i = 0; i < n && eq; i++) if ((((p[i] >> ch) ^ (p[i] >> sig[j])) & 1u)) eq = 0; if (eq) idx = j; }
    if (idx < 0) { sig[k] = ch; idx = k++; }
    mp |= (uint32_t)(idx + 1) << (3 * ch);
  }
  if (28u + (uint32_t)k * nb > 128u) return 0;
  for (int i = 0; i < 128; i++) r[i] = 0;
  r[0] = 'T'; r[1] = 'P'; r[2] = (uint8_t)n; r[3] = (uint8_t)(n >> 8); r[4] = cyc == 720; r[5] = (uint8_t)k;
  r[6] = (uint8_t)mp; r[7] = (uint8_t)(mp >> 8); r[8] = (uint8_t)(mp >> 16);
  int L = 0; while (name[L] && L < 16) { r[10 + L] = (uint8_t)name[L]; L++; } r[9] = (uint8_t)L;
  for (int j = 0; j < k; j++) for (uint16_t i = 0; i < n; i++) if ((p[i] >> sig[j]) & 1u) r[28 + (uint32_t)j * nb + (i >> 3)] |= (uint8_t)(1u << (i & 7u));
  uint8_t sum = 0; for (int i = 0; i < 26; i++) sum = (uint8_t)(sum + r[i]);
  for (uint32_t i = 0; i < (uint32_t)k * nb; i++) sum = (uint8_t)(sum + r[28 + i]);
  r[26] = sum;
  return 1;
}
/* ---- lectura unificada ---- */
static int slot_kind(int s) { return s >= 1 && s <= NSLOT ? 1 : s >= USER_FIRST && s < USER_FIRST + USER_N ? 2 : s >= LIB_FIRST && s < LIB_FIRST + LIB_N ? 3 : 0; }
/* lee el patrón s en out (orden de canal); out = 0 solo trae nombre, pasos y ciclo */
static int slot_read(int s, uint8_t *out, uint16_t *n, uint16_t *cyc, char *name) {
  int kd = slot_kind(s); rd_ph[0] = rd_ph[1] = 0;
  if (kd == 1) {
    uint8_t zh, en; uint16_t nn;
    if (!slot_meta(s, &nn, &zh, &en) || nn < 2 || nn > 256) return 0;
    uint32_t base = (uint32_t)(s - 1) * 0x200u;
    if (name) { uint8_t nm[32]; name[0] = 0; if (en && ee_read(base + 0x100u + zh, nm, en > 32 ? 32 : en)) name_copy(name, nm, en, 32); }
    *n = nn; *cyc = 360;
    if (out) { if (!ee_read(base, out, nn)) return 0; for (uint16_t i = 0; i < nn; i++) out[i] = yc_to_ch(out[i]); *cyc = guess_cycle(out, nn); }
    return 1;
  }
  if (kd == 2) {
    uint8_t r[128];
    if (!ee_read(USER_BASE + (uint32_t)(s - USER_FIRST) * 128u, r, 128)) return 0;
    tp_getph(r); return tp_decode(r, 128, out, n, cyc, name);
  }
  if (kd == 3) { const uint8_t *r = LIB_DATA + LIB_OFS[s - LIB_FIRST]; return tp_decode(r, 0xFFFF, out, n, cyc, name); }
  return 0;
}
static void splash_progress(uint32_t k, uint32_t n);
static void scan_slots(void) {
  nused = 0;
  for (int s = 1; s <= NSLOT; s++) {
    if ((s & 3) == 0) splash_progress((uint32_t)s, NSLOT + USER_N);
    uint16_t n; uint8_t zh, en, c0 = 0;
    if (!slot_meta(s, &n, &zh, &en)) continue;
    if (n < 2 || n > 256) continue;
    ee_read((uint32_t)(s - 1) * 0x200u + 0x100u + zh, &c0, 1);
    if (c0 == '-' && en == 0) continue;
    ulist[nused++] = (uint16_t)s;
  }
  g_end[0] = nused;
  for (int i = 0; i < USER_N; i++) {
    uint8_t m[2] = {0, 0};
    if ((i & 7) == 0) splash_progress((uint32_t)(NSLOT + i), NSLOT + USER_N);
    if (ee_read(USER_BASE + (uint32_t)i * 128u, m, 2) && m[0] == 'T' && m[1] == 'P') ulist[nused++] = (uint16_t)(USER_FIRST + i);
  }
  g_end[1] = nused;
  for (int i = 0; i < LIB_N; i++) ulist[nused++] = (uint16_t)(LIB_FIRST + i);
  g_end[2] = nused;
}
static int is_used(int s) { for (int i = 0; i < nused; i++) if (ulist[i] == s) return 1; return 0; }
static int load_slot(int s) {
  uint16_t n, cyc;
  if (!slot_read(s, wbuf, &n, &cyc, pname)) return 0;
  if (!pname[0]) { char *d = put_s(pname, "PATRON "); put_u(d, (uint32_t)s)[0] = 0; }
  slot = s;
  int16_t a = rd_ph[0], b = rd_ph[1];
  load_pattern(wbuf, n, cyc); pv_slot = -1;
  if (a || b) { pb10[0] = a; pb10[1] = b; phase_apply(); }
  return 1;
}
static int next_slot(int from, int dir) {
  if (!nused) return 0;
  int i = 0; while (i < nused && ulist[i] != from) i++;
  if (i >= nused) return ulist[dir > 0 ? 0 : nused - 1];
  i += dir; if (i < 0) i = nused - 1; if (i >= nused) i = 0;
  return ulist[i];
}
/* guarda el patrón p en la posición s: Fábrica en el formato original, Mis patrones en compacto */
static int slot_write(int s, const uint8_t *p, uint16_t n, uint16_t cyc, const char *name) {
  uint8_t pg[128];
  int kd = slot_kind(s);
  if (kd == 2) {
    if (!tp_encode(p, n, cyc, name, pg)) return -1;                      /* no cabe en 128 bytes */
    return ee_write(USER_BASE + (uint32_t)(s - USER_FIRST) * 128u, pg, 128) ? 1 : 0;
  }
  if (kd != 1 || n > 256u) return -1;
  uint32_t base = (uint32_t)(s - 1) * 0x200u;
  for (int page = 0; page < 4; page++) {
    for (int i = 0; i < 128; i++) pg[i] = 0;
    if (page < 2) for (int i = 0; i < 128; i++) { uint32_t k = (uint32_t)page * 128u + (uint32_t)i; if (k < n) pg[i] = ch_to_yc(p[k]); }
    if (page == 2) { int L = 0; while (name[L] && L < 32) { pg[L] = (uint8_t)name[L]; L++; } }
    if (page == 3) { int L = 0; while (name[L] && L < 32) L++;
      pg[0x76] = (uint8_t)(n >> 8); pg[0x77] = (uint8_t)n; pg[0x7B] = (uint8_t)L; pg[0x7C] = 0x01; pg[0x7D] = 0x90; pg[0x7F] = 125; }
    if (!ee_write(base + (uint32_t)page * 128u, pg, 128)) return 0;
  }
  return 1;
}
/* «Fijar»: guarda el desfase total con el patrón. En Mis patrones lo escribe en su lugar; si es de fábrica, de la
   biblioteca o vino por USB, hace una copia en el primer lugar libre (el original no se toca).
   Devuelve la posición, 0 = error de EEPROM, −1 = no hay lugar, −2 = el patrón no deja espacio para el desfase. */
static int phase_fix(const char *name) {
  uint8_t r[128]; int s = slot; int16_t t[2] = {ph_wrap(pb10[0] + ph10[0]), ph_wrap(pb10[1] + ph10[1])};
  if (slot_kind(s) == 2) { if (!ee_read(USER_BASE + (uint32_t)(s - USER_FIRST) * 128u, r, 128)) return 0; }
  else {
    s = 0; for (int i = 0; i < USER_N && !s; i++) if (!is_used(USER_FIRST + i)) s = USER_FIRST + i;
    if (!s) return -1;
    if (!tp_encode(pat, nsteps, cycle, name, r)) return -2;
  }
  if (!tp_setph(r, t[0], t[1])) return -2;
  if (!ee_write(USER_BASE + (uint32_t)(s - USER_FIRST) * 128u, r, 128)) return 0;
  if (s != slot) { slot = s; int k = 0; while (k < 16 && name[k]) { pname[k] = name[k]; k++; } pname[k] = 0; scan_slots(); }
  for (int g = 0; g < 2; g++) { pb10[g] = t[g]; ph10[g] = 0; }
  phase_apply(); pv_slot = -1;
  return s;
}
static int slot_delete(int s) {
  int kd = slot_kind(s);
  if (kd == 2) { uint8_t z[2] = {0xFF, 0xFF}; return ee_write(USER_BASE + (uint32_t)(s - USER_FIRST) * 128u, z, 2); }
  if (kd == 1) {
    uint8_t pg[128]; uint32_t base = (uint32_t)(s - 1) * 0x200u;
    for (int i = 0; i < 128; i++) pg[i] = 0;
    for (int i = 0; i < 6; i++) pg[i] = '-';
    if (!ee_write(base + 0x100u, pg, 128)) return 0;
    for (int i = 0; i < 128; i++) pg[i] = 0;
    return ee_write(base + 0x180u, pg, 128);
  }
  return 0;
}

/* ---------------- pantalla ST7735 (SPI2 por hardware, 12 MHz) ---------------- */
#define SPI2 0x40003800u
#ifndef REG8
#define REG8(a) (*(volatile uint8_t *)(a))
#endif
static uint32_t lcd_mosi_port = GB, lcd_mosi_n = 15, lcd_dc_port = GA, lcd_dc_n = 8;
static uint8_t lcd_rot = 3, lcd_bgr = 0, lcd_inv = 0, lcd_ox = 1, lcd_oy = 2;   /* medido en el YC600: ROT 3, OFS 1 2 */
static int lcd_hw = 1;                    /* 0 = SPI por software (solo con LCD SWAP) */
#define LCD_W 160
#define LCD_H 128
static void spi_idle(void) { if (lcd_hw) { while (REG(SPI2 + 0x08) & ((3u << 11) | (1u << 7))) {} } }
static void spi_byte(uint8_t b) {
  if (lcd_hw) { while (!(REG(SPI2 + 0x08) & 2u)) {} REG8(SPI2 + 0x0C) = b; return; }
  for (int i = 7; i >= 0; i--) {
    REG(lcd_mosi_port + BSRR) = ((b >> i) & 1u) ? (1u << lcd_mosi_n) : (1u << (lcd_mosi_n + 16));
    REG(GB + BSRR) = 1u << 13;
    REG(GB + BSRR) = 1u << (13 + 16);
  }
}
static void cs(int v) { spi_idle(); pset(GB, 14, v); }
static void dc(int v) { spi_idle(); pset(lcd_dc_port, lcd_dc_n, v); }
static void lcd_cmd(uint8_t c) { dc(0); spi_byte(c); dc(1); }
static void lcd_window(uint32_t x0, uint32_t y0, uint32_t x1, uint32_t y1) {   /* deja CS activo para enviar píxeles */
  cs(0);
  lcd_cmd(0x2A); spi_byte(0); spi_byte((uint8_t)(x0 + lcd_ox)); spi_byte(0); spi_byte((uint8_t)(x1 + lcd_ox));
  lcd_cmd(0x2B); spi_byte(0); spi_byte((uint8_t)(y0 + lcd_oy)); spi_byte(0); spi_byte((uint8_t)(y1 + lcd_oy));
  lcd_cmd(0x2C);
}
static inline void px(uint16_t c) { spi_byte((uint8_t)(c >> 8)); spi_byte((uint8_t)c); }
static void lcd_fill(uint32_t x, uint32_t y, uint32_t w, uint32_t h, uint16_t c) {
  lcd_window(x, y, x + w - 1, y + h - 1);
  for (uint32_t i = 0; i < w * h; i++) px(c);
  cs(1);
}
static void lcd_pins(void) {
  pmode(GB, 12, 1, 0, 0); pmode(GB, 14, 1, 0, 0); pmode(lcd_dc_port, lcd_dc_n, 1, 0, 0);
  if (lcd_hw) {
    REG(RCC + 0x1C) |= 1u << 14;                                             /* SPI2 */
    REG(GB + AFRH) &= ~((0xFu << 20) | (0xFu << 28));                        /* PB13, PB15: AF0 */
    pmode(GB, 13, 2, 0, 0); pmode(GB, 15, 2, 0, 0);
    REG(GB + 0x08) |= (3u << 26) | (3u << 30);
    REG(SPI2 + 0x00) = 0;
    REG(SPI2 + 0x04) = (7u << 8) | (1u << 12);                               /* 8 bits */
    REG(SPI2 + 0x00) = (1u << 15) | (1u << 14) | (1u << 9) | (1u << 8) | (1u << 3) | (1u << 2) | (1u << 6); /* solo TX, /4, maestro */
  } else {
    REG(SPI2 + 0x00) = 0;
    pmode(GB, 13, 1, 0, 0); pmode(lcd_mosi_port, lcd_mosi_n, 1, 0, 0);
  }
}
#define C_BG 0x0882u    /* #0d1014 */
#define C_BAR 0x10C4u   /* #141920 */
#define C_LINE 0x2167u  /* #262e3a */
#define C_WHITE 0xE75Eu /* #e6ebf2 */
#define C_ACC 0xFD84u   /* #ffb020 */
#define C_CYAN 0x3EBDu  /* #38d4e8 */
#define C_GRN 0x3E6Fu   /* #3ccf7a */
#define C_RED 0xFAEBu   /* #ff5d5d */
#define C_GRY 0x9D36u   /* #9aa6b6 */
#define C_BRAND 0xE000u /* rojo del logo TL */
static void lcd_init(void) {
  static const uint8_t ROT[4] = {0x00, 0x60, 0xC0, 0xA0};
  lcd_pins();
  pset(GB, 14, 1);
  /* arranque rápido: reset por pata (sin SWRESET), se borra la memoria y recién ahí se enciende la imagen */
  /* tiempos mínimos de la hoja del ST7735S: pulso de reset ≥10 µs, 5 ms antes de órdenes (al encender está en
     reposo), 5 ms después de Sleep Out. Los 120 ms solo se exigen antes de volver a Sleep In, que no se usa. */
  pset(GB, 12, 0); delay_ms(1); pset(GB, 12, 1); delay_ms(8);
  cs(0); lcd_cmd(0x28); lcd_cmd(0x11); cs(1); delay_ms(8);
  cs(0);
  lcd_cmd(0x3A); spi_byte(0x05);
  lcd_cmd(0x36); spi_byte((uint8_t)(ROT[lcd_rot & 3u] | (lcd_bgr ? 0x08 : 0)));
  lcd_cmd(lcd_inv ? 0x21 : 0x20);
  lcd_cmd(0x13);
  cs(1);
  /* borra toda la memoria del controlador (162×132 como máximo), también la franja que no se ve */
  { uint8_t ox = lcd_ox, oy = lcd_oy; lcd_ox = lcd_oy = 0; lcd_fill(0, 0, 162, 162, C_BG); lcd_ox = ox; lcd_oy = oy; }
  cs(0); lcd_cmd(0x29); cs(1);
}
/* letra 8×14 (filas 2–15 de la fuente 8×16), a escala sc */
#define GT 2u
#define GH 14u
static void lcd_char(uint32_t x, uint32_t y, char ch, uint16_t fg, uint16_t bg, uint32_t sc) {
  if (ch < 32 || ch > 126) ch = '?';
  const uint8_t *g = FONT[ch - 32];
  lcd_window(x, y, x + 8 * sc - 1, y + GH * sc - 1);
  for (uint32_t r = 0; r < GH; r++)
    for (uint32_t k = 0; k < sc; k++)
      for (uint32_t c = 0; c < 8; c++) {
        uint16_t col = (g[GT + r] & (0x80u >> c)) ? fg : bg;
        for (uint32_t q = 0; q < sc; q++) px(col);
      }
  cs(1);
}

/* ---------------- rueda: descripción calculada de la señal (igual que Core.wheelLabel del Studio) ---------------- */
typedef struct { char label[24]; int8_t crank, cam, cam2; } wheel_t;
static wheel_t W = {"", -1, -1, -1};          /* del patrón que se está generando */
static const uint8_t *WP = pat; static uint16_t WN = 2;
static uint16_t ch_edges(int ch) { uint16_t c = 0; for (uint16_t i = 0; i < WN; i++) if ((((WP[i] ^ WP[(i + 1) % WN]) >> ch) & 1u)) c++; return c; }
static int ch_same(int a, int b) { for (uint16_t i = 0; i < WN; i++) if ((((WP[i] >> a) ^ (WP[i] >> b)) & 1u)) return 0; return 1; }
static uint16_t rises(int ch, uint16_t len, uint16_t *minint) {
  uint16_t r = 0, last = 0xFFFF, f = 0xFFFF, mi = 0xFFFF;
  for (uint16_t k = 0; k < len; k++) {
    uint16_t pv = (uint16_t)((k + len - 1u) % len);
    if (((WP[k] >> ch) & 1u) && !((WP[pv] >> ch) & 1u)) {
      if (last != 0xFFFF && (uint16_t)(k - last) < mi) mi = (uint16_t)(k - last);
      if (f == 0xFFFF) f = k;
      last = k; r++;
    }
  }
  if (r > 1 && (uint16_t)(f + len - last) < mi) mi = (uint16_t)(f + len - last);
  if (r == 1) mi = len;
  *minint = mi;
  return r;
}
/* dientes añadidos entre los de una rueda pareja: "12+1" (Honda K, GM 7x) */
static uint8_t RV[120];
static uint16_t sumados(int ch, uint16_t len) {
  uint16_t r = 0, f = 0, last = 0, mx = 0, s = 0, e = 0;
  for (uint16_t k = 0; k < len; k++) {
    if (!((WP[k] >> ch) & 1u) || ((WP[k ? k - 1u : len - 1u] >> ch) & 1u)) continue;
    if (r >= sizeof RV) return 0;
    if (r) RV[r - 1] = (uint8_t)(k - last); else f = k;
    last = k; r++;
  }
  if (r < 5) return 0;
  RV[r - 1] = (uint8_t)(f + len - last);
  for (uint16_t i = 0; i < r; i++) if (RV[i] > mx) mx = RV[i];
  if (mx < 3) return 0;
  uint16_t t = mx > 5 ? 1 : 0;
  while (RV[s] + t < mx) s++;
  for (uint16_t q = 0; q < r; q++) {
    uint16_t i = (uint16_t)(s + q), j; if (i >= r) i = (uint16_t)(i - r);
    j = (uint16_t)(i + 1u); if (j >= r) j = 0;
    if (RV[i] + t >= mx) continue;
    uint16_t z = (uint16_t)(RV[i] + RV[j]);
    if (q + 1u < r && RV[j] + t < mx && z + t >= mx && z <= mx + t) { e++; q++; } else return 0;
  }
  return e * 4u <= (uint16_t)(r - e) ? e : 0;
}
static char *put_u(char *d, uint32_t v) { char b[11]; int i = 0; do { udm_t o = udivmod(v, 10); b[i++] = (char)('0' + o.r); v = o.q; } while (v); while (i) *d++ = b[--i]; return d; }
static char *put_s(char *d, const char *s) { while (*s) *d++ = *s++; return d; }
static void wheel_of(const uint8_t *p, uint16_t n, uint16_t cyc, wheel_t *w) {
  WP = p; WN = n;
  int best = -1; uint16_t be = 0;
  for (int ch = 0; ch < 6; ch++) { uint16_t e = ch_edges(ch); if (e > be) { be = e; best = ch; } }
  w->crank = (int8_t)best; w->cam = w->cam2 = -1;
  char *d = w->label;
  if (best < 0 || be < 2) { put_s(d, "--")[0] = 0; w->crank = -1; return; }
  uint16_t seg = n;
  if (cyc == 720 && !(n & 1u)) {
    uint16_t h = n / 2, i;
    for (i = 0; i < h; i++) if ((((p[i] ^ p[i + h]) >> best) & 1u)) break;
    if (i == h) seg = h;
  }
  uint16_t mi, R = rises(best, seg, &mi);
  uint32_t P = mi ? udivmod(seg + mi / 2u, mi).q : R;
  uint16_t mas = sumados(best, seg);
  if (mas) { d = put_u(d, (uint32_t)(R - mas)); *d++ = '+'; d = put_u(d, mas); if (cyc == 720 && seg == n) d = put_s(d, "/720"); }
  else if (P > R && R > 1) { d = put_u(d, P); *d++ = '-'; d = put_u(d, P - R); }
  else if (cyc == 720 && seg == n) { d = put_u(d, R); d = put_s(d, "/720"); }
  else if (cyc == 720) { d = put_u(d, (uint32_t)R * 2u); d = put_s(d, "/720"); }
  else d = put_u(d, R);
  for (int ch = 0; ch < 6 && w->cam2 < 0; ch++) {                /* levas distintas, por canal: "leva 4+1" */
    uint16_t mm, r;
    if (ch == best || ch_same(ch, best) || (w->cam >= 0 && ch_same(ch, w->cam)) || !(r = rises(ch, n, &mm))) continue;
    if (w->cam < 0) { w->cam = (int8_t)ch; d = put_s(d, " + leva "); } else { w->cam2 = (int8_t)ch; *d++ = '+'; }
    d = put_u(d, r);
  }
  *d = 0;
}
static void wheel_txt(const char *s, char *o) {   /* "60-2 + leva 1" -> "60-2 + cam 1" en inglés */
  while (*s) { if (lang && s[0] == 'l' && s[1] == 'e' && s[2] == 'v' && s[3] == 'a') { *o++ = 'c'; *o++ = 'a'; *o++ = 'm'; s += 4; } else *o++ = *s++; }
  *o = 0;
}
static void wheel_detect(void) {
  wheel_of(pat, nsteps, cycle, &W);
  uint8_t mc = 0, mused = 0;
  for (uint16_t i = 0; i < nsteps; i++) mused |= pat[i];
  if (W.crank >= 0) { WP = pat; WN = nsteps; for (int ch = 0; ch < 6; ch++) if (ch == W.crank || ch_same(ch, W.crank)) mc |= (uint8_t)(1u << ch); }
  m_crank = mc; m_cam = (uint8_t)(mused & ~mc); m_used = mused;
  gm[1] = (uint8_t)(m_cam & 0x24u); gm[0] = (uint8_t)(m_cam & ~0x24u);          /* leva 2 = CH3/CH6; leva 1 = lo demás */
  phase_apply();
}

/* ---------------- ajustes guardados en la EEPROM (bloque propio en 0xFFC0, fuera de las 100 posiciones) ---------------- */
#define CFG_ADDR 0xFFC0u
static uint8_t autorun = 1;
static uint8_t view = 0;                   /* 0 ciclo, 1 osciloscopio */
static uint32_t tdiv_ms = 5;               /* igual que el Studio: ventana = 10 divisiones */
static int ee_write(uint32_t a, const uint8_t *buf, uint32_t n) {
  i2c_start();
  if (!i2c_write(0xA0)) { i2c_stop(); return 0; }
  i2c_write((uint8_t)(a >> 8)); i2c_write((uint8_t)a);
  for (uint32_t i = 0; i < n; i++) i2c_write(buf[i]);
  i2c_stop();
  for (int k = 0; k < 40; k++) { i2c_start(); int ack = i2c_write(0xA0); i2c_stop(); if (ack) return 1; delay_ms(1); }
  return 0;
}
static void cfg_save(void) {
  uint8_t b[16] = {'T', 'L', 1, view, (uint8_t)tdiv_ms, inv, (uint8_t)(autorun | (lang << 1) | ((vrb ? 0u : 1u) << 2)), (uint8_t)slot,
                   (uint8_t)cal_ppm, (uint8_t)(cal_ppm >> 8), (uint8_t)(cal_ppm >> 16), (uint8_t)(cal_ppm >> 24),
                   (uint8_t)set_rpm, (uint8_t)(set_rpm >> 8), (uint8_t)(slot >> 8), 0};
  uint8_t s = 0; for (int i = 0; i < 15; i++) s = (uint8_t)(s + b[i]); b[15] = (uint8_t)~s;
  uint8_t old[16]; int same = ee_read(CFG_ADDR, old, 16);
  for (int i = 0; same && i < 16; i++) if (old[i] != b[i]) same = 0;
  if (!same) ee_write(CFG_ADDR, b, 16);                          /* solo escribe si cambió */
}
static int cfg_last_slot = 0;
static void cfg_load(void) {
  uint8_t b[16], s = 0;
  if (!ee_read(CFG_ADDR, b, 16) || b[0] != 'T' || b[1] != 'L' || b[2] != 1) return;
  for (int i = 0; i < 15; i++) s = (uint8_t)(s + b[i]);
  if (b[15] != (uint8_t)~s) return;
  view = b[3] & 1u; tdiv_ms = (b[4] >= 1 && b[4] <= 200) ? b[4] : 5; inv = b[5] & 0x3Fu; autorun = b[6] & 1u; lang = (b[6] >> 1) & 1u; vrb = ((b[6] >> 2) & 1u) ? 0 : 1;
  cfg_last_slot = b[7] | (b[14] << 8);
  int32_t c = (int32_t)((uint32_t)b[8] | ((uint32_t)b[9] << 8) | ((uint32_t)b[10] << 16) | ((uint32_t)b[11] << 24));
  if (c >= -50000 && c <= 50000) cal_ppm = c;
  uint32_t r = (uint32_t)b[12] | ((uint32_t)b[13] << 8); if (r <= 30000u) set_rpm = r;
}

/* ---------------- interfaz: pantallas y menú ---------------- */
#include "logo.h"
enum { S_SPLASH, S_MAIN, S_MENU, S_PATS, S_MODES, S_PARAM, S_DISP, S_SET, S_ABOUT, S_FAULT, S_GROUPS, S_PHASE, S_AUX };
static int gsel = 0, gb = 0, gc = 0;            /* grupo de patrones: 0 biblioteca, 1 mis patrones, 2 fábrica */
static const char *GNAMES[2][3] = {{"BIBLIOTECA", "MIS PATRONES", "FABRICA YC600"}, {"LIBRARY", "MY PATTERNS", "FACTORY YC600"}};
static const char *MODE_SHOW[2][5] = {{"FIJO", "RAMPA", "BARRIDO", "RALENTI", "ARRANQUE"}, {"FIXED", "RAMP", "SWEEP", "IDLE", "CRANK"}};
static void group_set(int g) { gsel = g; gb = g == 0 ? g_end[1] : g == 1 ? g_end[0] : 0; gc = (g == 0 ? g_end[2] : g == 1 ? g_end[1] : g_end[0]) - gb; }
static int scr = S_SPLASH;
typedef struct { uint8_t x, y, len, sc; char want[20], shown[20]; uint16_t fg, sfg, bg; } field_t;
static field_t F_head = {6, 0, 13, 1, "", "", C_WHITE, 0, C_BAR}, F_slot = {110, 0, 6, 1, "", "", C_GRY, 0, C_BAR},
               F_name = {0, 15, 20, 1, "", "", C_WHITE, 0, C_BG}, F_wheel = {0, 29, 20, 1, "", "", C_ACC, 0, C_BG},
               F_rpm = {4, 44, 5, 2, "", "", C_ACC, 0, C_BG}, F_rpml = {92, 56, 3, 1, "", "", C_GRY, 0, C_BG},
               F_l1 = {0, 74, 3, 1, "", "", C_GRY, 0, C_BG}, F_l2 = {0, 88, 3, 1, "", "", C_GRY, 0, C_BG},
               F_st = {2, 108, 10, 1, "", "", C_GRN, 0, C_BG}, F_md = {86, 108, 9, 1, "", "", C_GRY, 0, C_BG},
               F_hv = {92, 44, 8, 1, "", "", C_GRY, 0, C_BG};
static field_t *FIELDS[] = {&F_head, &F_slot, &F_name, &F_wheel, &F_rpm, &F_rpml, &F_l1, &F_l2, &F_st, &F_md, &F_hv};
#define NFIELDS (sizeof FIELDS / sizeof FIELDS[0])
static void fset(field_t *f, const char *s, uint16_t fg, int right) {
  int n = 0; while (s[n] && n < f->len) n++;
  int pad = right ? f->len - n : 0;
  for (int i = 0; i < f->len; i++) f->want[i] = (i >= pad && i - pad < n) ? s[i - pad] : ' ';
  f->fg = fg;
}
static void fdraw(field_t *f) {
  for (int i = 0; i < f->len; i++)
    if (f->want[i] != f->shown[i] || f->fg != f->sfg) { lcd_char(f->x + (uint32_t)i * 8u * f->sc, f->y, f->want[i], f->fg, f->bg, f->sc); f->shown[i] = f->want[i]; }
  f->sfg = f->fg;
}
/* filas de menú: hasta 8, con caché para redibujar solo lo que cambia */
#define ROWS 8
static char rw_txt[ROWS][20]; static uint16_t rw_fg[ROWS], rw_bg[ROWS], rw_vc[ROWS]; static uint8_t rw_y[ROWS], rw_vs[ROWS];
static uint8_t row_vs = 19; static uint16_t row_vc = C_GRN;     /* columna donde empieza el valor y su color */
static void rows_reset(void) { for (int r = 0; r < ROWS; r++) { rw_txt[r][0] = 1; rw_fg[r] = rw_bg[r] = 1; } }
static void scr_invalidate(void) {
  for (unsigned k = 0; k < NFIELDS; k++) { FIELDS[k]->sfg = 1; for (int i = 0; i < 20; i++) FIELDS[k]->shown[i] = 0; }
  rows_reset();
}
/* fila de 19 caracteres en x = 6; barra de acento a la izquierda si está elegida */
static void row_draw(int r, uint8_t y, const char *t, uint16_t fg, uint16_t bg, int sel) {
  char b[19]; int n = 0;
  while (n < 19 && t[n]) { b[n] = t[n]; n++; }
  while (n < 19) b[n++] = ' ';
  uint8_t vs = row_vs; uint16_t vc = row_vc; row_vs = 19;
  int all = rw_y[r] != y || rw_fg[r] != fg || rw_bg[r] != bg || rw_vs[r] != vs || rw_vc[r] != vc, ch = all;
  for (int i = 0; i < 19 && !ch; i++) if (rw_txt[r][i] != b[i]) ch = 1;
  if (!ch) return;
  lcd_fill(0, y, 3, 14, sel ? C_ACC : bg); lcd_fill(3, y, 3, 14, bg); lcd_fill(158, y, 2, 14, bg);
  for (int i = 0; i < 19; i++) if (all || rw_txt[r][i] != b[i]) lcd_char(6 + (uint32_t)i * 8u, y, b[i], i >= vs ? vc : fg, bg, 1);
  for (int i = 0; i < 19; i++) rw_txt[r][i] = b[i];
  rw_fg[r] = fg; rw_bg[r] = bg; rw_y[r] = y; rw_vs[r] = vs; rw_vc[r] = vc;
}
/* texto con valor alineado a la derecha en 19 columnas */
static void lr(char *o, const char *l, const char *v) {
  int vl = 0; while (v[vl]) vl++;
  int n = 0, ml = vl ? 18 - vl : 19; while (l[n] && n < ml) { o[n] = l[n]; n++; }
  while (n < 19 - vl) o[n++] = ' ';
  row_vs = (uint8_t)(vl ? n : 19);
  for (int i = 0; n < 19 && v[i]; i++) o[n++] = v[i];
  o[n < 19 ? n : 19] = 0;
}
static void header(const char *t, const char *rt) { fset(&F_head, t, C_WHITE, 0); fset(&F_slot, rt, C_GRY, 1); fdraw(&F_head); fdraw(&F_slot); }
static void body_clear(void) { lcd_fill(0, 14, LCD_W, LCD_H - 14, C_BG); }
static void hint(const char *t) { row_vs = 19; row_draw(7, 114, t, C_GRY, C_BG, 0); }

/* ---- logo ---- */
static void bitmap(uint32_t x, uint32_t y, uint32_t w, uint32_t h, const uint8_t *a, uint16_t ca, const uint8_t *b, uint16_t cb) {
  lcd_window(x, y, x + w - 1, y + h - 1);
  for (uint32_t i = 0; i < w * h; i++) {
    uint8_t m = (uint8_t)(0x80u >> (i & 7u));
    px((a && (a[i >> 3] & m)) ? ca : (b && (b[i >> 3] & m)) ? cb : C_BG);
  }
  cs(1);
}
static void logo_draw(uint32_t y) {
  bitmap((LCD_W - LOGO_MW) / 2, y, LOGO_MW, LOGO_MH, LOGO_MARK_RED, C_BRAND, LOGO_MARK_WHT, C_WHITE);
  bitmap((LCD_W - LOGO_WW) / 2, y + LOGO_MH + 8, LOGO_WW, LOGO_WH, LOGO_WORD, C_WHITE, 0, 0);
}
static void text_center(uint32_t y, const char *t, uint16_t fg) {
  int n = 0; while (t[n]) n++;
  uint32_t x = (LCD_W - (uint32_t)n * 8u) / 2;
  for (int i = 0; i < n; i++) lcd_char(x + (uint32_t)i * 8u, y, t[i], fg, C_BG, 1);
}
static void splash(void) {
  lcd_fill(0, 0, LCD_W, LCD_H, C_BG);
  logo_draw(14);
  text_center(80, TX("Generador CKP / CMP", "CKP / CMP generator"), C_GRY);
  text_center(98, TX("por " AUTOR, "by " AUTOR), C_WHITE);
  lcd_fill(20, 119, 120, 4, C_LINE);
}
static void splash_progress(uint32_t k, uint32_t n) { if (scr != S_SPLASH) return; uint32_t w = udivmod(120u * k, n ? n : 1).q; if (w) lcd_fill(20, 119, w, 4, C_ACC); }

/* ---- franjas de ondas ---- */
#define SX 28u
#define SW 130u
static uint8_t colv[SW];
/* nivel de un canal como sale del equipo: con el desfase, las fallas y la inversión (vivo), o tal cual está guardado */
static uint32_t lvl_at(const uint8_t *p, uint32_t n, uint32_t i, int ch, uint32_t off, int vivo) {
  uint32_t v = (uint32_t)(p[i >= off ? i - off : i + n - off] >> ch) & 1u;
  if (!vivo) return v;
  if ((m_crank >> ch) & 1u) {
    if (ft_len && (i >= ft_start ? i - ft_start : i + n - ft_start) < ft_len) v = 0;
    if (i == fx_pos) v = 1;
  }
  v = f_drop ? 0u : v & (uint32_t)(f_and >> ch);
  return (v ^ (uint32_t)(inv_eff >> ch)) & 1u;
}
/* off: pasos de atraso (desfase de leva) */
static void strip_buf(uint32_t y, uint32_t sh, const uint8_t *p, uint32_t n, int ch, uint16_t col, int vw, uint32_t cur_idx, uint32_t sp16, int cursor, uint32_t off, int vivo) {
  if (ch < 0 || n < 2) { lcd_fill(SX, y, SW, sh, C_BG); return; }
  uint32_t ed = 0, mi = n, last = n, first = n, cx = 0xFFFF, prev = 0, pv = lvl_at(p, n, n - 1u, ch, 0, 0);
  for (uint32_t i = 0; i < n; i++) {                              /* flancos y separación mínima entre dientes */
    uint32_t v = (uint32_t)(p[i] >> ch) & 1u;
    if (v != pv) { ed++; if (v) { if (last < n && i - last < mi) mi = i - last; if (first == n) first = i; last = i; } }
    pv = v;
  }
  if (first < last && first + n - last < mi) mi = first + n - last;
  int dense = vw ? (uint32_t)(mul32(ed, sp16) >> 8) * 10u > n * 1536u : ed * 10u > SW * 6u;
  for (uint32_t x = 0; x < SW; x++) {
    uint32_t i, k;
    if (!vw) { i = udivmod(x * n, SW).q; k = x ? udivmod(i + n - prev, n).r : 1u; }
    else {                                                        /* hacia la izquierda, lo que ya salió; en giro inverso el índice baja */
      uint32_t back = udivmod((uint32_t)(mul32(SW - 1u - x, sp16) >> 16), n).r; k = (sp16 >> 16) + 1u;
      i = vivo && f_rev ? cur_idx + back : cur_idx + n - back; if (i >= n) i -= n;
    }
    if (dense && k < mi) k = mi;                                  /* dientes más finos que un punto: banda llena, y solo el hueco queda oscuro */
    if (k > n) k = n;
    prev = i;
    uint8_t f = (uint8_t)lvl_at(p, n, i, ch, off, vivo);
    for (uint32_t t = 0, j = i; dense && t < k; t++) {
      uint32_t jp = j ? j - 1u : n - 1u;
      if (lvl_at(p, n, j, ch, off, vivo) && !lvl_at(p, n, jp, ch, off, vivo)) { f |= 2u; break; }
      j = jp;
    }
    colv[x] = f;
  }
  if (cursor) cx = udivmod(cur_idx * SW, n).q;
  lcd_window(SX, y, SX + SW - 1, y + sh - 1);
  for (uint32_t r = 0; r < sh; r++)
    for (uint32_t x = 0; x < SW; x++) {
      uint8_t v = colv[x] & 1u, e = dense ? (colv[x] & 2u) : (x && (colv[x - 1] & 1u) != v);
      uint16_t c = C_BG;
      if (x == cx) c = C_WHITE;
      else if (e || (v ? r == 0 : r == sh - 1)) c = col;
      px(c);
    }
  cs(1);
}
/* leva 1 y, si hay otra distinta, las dos en la misma franja: la 2 va abajo, en verde */
static void cams_draw(uint32_t y, uint32_t sh, const uint8_t *p, uint32_t n, const wheel_t *w, int vw, uint32_t ci, uint32_t sp16, int cursor, int vivo) {
  if (w->cam2 < 0) { strip_buf(y, sh, p, n, w->cam, C_CYAN, vw, ci, sp16, cursor, vivo ? ph_steps(w->cam) : 0, vivo); return; }
  uint32_t h = sh / 2u, h2 = sh - h - 1u;
  strip_buf(y, h, p, n, w->cam, C_CYAN, vw, ci, sp16, cursor, vivo ? ph_steps(w->cam) : 0, vivo);
  lcd_fill(SX, y + h, SW, 1, C_BG);
  strip_buf(y + h + 1u, h2, p, n, w->cam2, C_GRN, vw, ci, sp16, cursor, vivo ? ph_steps(w->cam2) : 0, vivo);
}
static void strips_draw(void) {
  if (scr != S_MAIN) return;
  uint32_t ci = idx, sp16 = 0;
  if (view && rpm16 >= 16u) {
    uint32_t sps8 = (uint32_t)udiv64((uint64_t)(rpm16 * nsteps) << 8, cycle == 720 ? 1920u : 960u);
    sp16 = (uint32_t)udiv64(mul32(sps8, tdiv_ms * 10u) << 8, 1000u * SW);
  }
  strip_buf(75, 10, pat, nsteps, W.crank, C_ACC, view, ci, sp16, !view && gen_on, 0, 1);
  cams_draw(89, 10, pat, nsteps, &W, view, ci, sp16, !view && gen_on, 1);
}

/* texto más largo que su lugar: corre solo, un carácter cada 0,25 s, con una pausa en cada punta */
static const char *marquee(const char *t, uint32_t w, uint32_t t0) {
  uint32_t n = 0; while (t[n]) n++;
  if (n <= w) return t;
  uint32_t k = udivmod((ms - t0) >> 8, n - w + 11u).r;
  return t + (k < 6u ? 0u : k - 5u > n - w ? n - w : k - 5u);
}
/* ---- pantalla principal ---- */
static void main_update(void) {
  char b[24], *d;
  if (slot) { b[0] = 'P'; d = b + 1; if (slot < 10) *d++ = '0'; d = put_u(d, (uint32_t)slot); *d = 0; }
  else put_s(b, "USB")[0] = 0;
  header("TRIGGER LAB", b);
  { static uint16_t np; static uint32_t t0; if (np != pid) { np = pid; t0 = ms; } fset(&F_name, marquee(pname, 20, t0), C_WHITE, 0); }
  { char wl[24]; wheel_txt(W.label, wl); fset(&F_wheel, wl, C_ACC, 0); }
  d = put_u(b, (cur16 + 8u) >> 4); *d = 0;
  fset(&F_rpm, b, C_ACC, 1);
  fset(&F_rpml, "RPM", C_GRY, 0);
  fset(&F_l1, W.crank >= 0 ? TX("CIG", "CKP") : "   ", C_GRY, 0);
  fset(&F_l2, W.cam >= 0 ? TX("LEV", "CMP") : "   ", C_GRY, 0);
  fset(&F_st, !run ? TX("PARADO", "STOPPED") : (cur16 < 16u ? TX("QUIETO", "AT 0 RPM") : TX("GENERANDO", "RUNNING")), !run ? C_RED : (cur16 < 16u ? C_GRY : C_GRN), 0);
  if (flt) fset(&F_md, TX("FALLA", "FAULT"), C_RED, 1);
  else if (ph10[0] || ph10[1]) fset(&F_md, TX("DESFASE", "PHASE"), C_ACC, 1);
  else fset(&F_md, mode == M_FIJO ? "OK = MENU" : MODE_SHOW[lang][mode], C_GRY, 1);
  { char h[12], *q = put_s(h, "H "); uint32_t dv = udivmod(hall_mv + 50u, 100u).q; q = put_u(q, dv / 10u); *q++ = '.'; q = put_u(q, dv % 10u); *q++ = 'V'; *q = 0;
    if (igf_cyl && adc_ok) {
      int hi = hall_mv > IGF_MAX_MV, lo = hall_mv < IGF_MIN_MV;
      if (hi) put_s(h, TX("IGF ALTO", "IGF HIGH"))[0] = 0;
      else { uint32_t dv = udivmod(hall_mv + 50u, 100u).q; q = put_s(h, "IGF "); q = put_u(q, dv / 10u); *q++ = '.'; q = put_u(q, dv % 10u); *q++ = 'V'; *q = 0; }
      fset(&F_hv, h, hi ? C_RED : lo ? C_ACC : C_GRN, 1);
    } else fset(&F_hv, adc_ok ? h : "", C_GRY, 1); }
  for (unsigned k = 2; k < NFIELDS; k++) fdraw(FIELDS[k]);
}

/* ---- menú y listas ---- */
static int sel = 0, top = 0, pmd = M_FIJO, dirty_cfg = 0;
static const char *MENU_ITEMS[2][9] = {{"Patrones", "Pruebas", "Fallas", "Desfase", "Auxiliares", "Pantalla", "Ajustes", "Acerca de", "Volver"},
                                      {"Patterns", "Test mode", "Faults", "Cam phase", "Aux outputs", "Display", "Settings", "About", "Back"}};
static const char *MODE_ITEMS[2][5] = {{"RPM fija", "Rampa", "Barrido", "Ralenti", "Arranque"}, {"Fixed RPM", "Ramp", "Sweep", "Rough idle", "Cranking"}};
static const uint8_t TDIVS[] = {1, 2, 5, 10, 20, 50};
static uint32_t rampT = 3000, rampR = 500, swR = 1000;
static int list_count(void) {
  switch (scr) {
    case S_MENU: return 9;
    case S_AUX: return 6;
    case S_FAULT: return 8;
    case S_PHASE: return 6;
    case S_PATS: return gc;
    case S_GROUPS: return 3;
    case S_MODES: return 5;
    case S_PARAM: return pmd == M_FIJO ? 2 : pmd == M_RAMPA ? 3 : pmd == M_BARRIDO ? 4 : pmd == M_RALENTI ? 4 : 3;
    case S_DISP: return 2;
    case S_SET: return 8;
  }
  return 0;
}
static uint32_t *param_ptr(int i, uint32_t *step, uint32_t *lo, uint32_t *hi, const char **unit, const char **lab) {
  *step = 50; *lo = 0; *hi = 30000; *unit = " rpm";
  switch (pmd) {
    case M_FIJO: *lab = "RPM"; return &set_rpm;
    case M_RAMPA: if (i == 0) { *lab = TX("Hasta", "To"); return &rampT; } *lab = TX("Ritmo", "Rate"); *unit = " rpm/s"; *lo = 10; *hi = 20000; return &rampR;
    case M_BARRIDO: if (i == 0) { *lab = TX("Desde", "From"); return &swA; } if (i == 1) { *lab = TX("Hasta", "To"); return &swB; } *lab = TX("Ritmo", "Rate"); *unit = " rpm/s"; *lo = 10; *hi = 20000; return &swR;
    case M_RALENTI: if (i == 0) { *lab = TX("Centro", "Center"); return &idC; } if (i == 1) { *lab = TX("Variacion", "Swing +/-"); *step = 10; *hi = 2000; return &idA; }
      *lab = TX("Periodo", "Period"); *unit = " ms"; *step = 250; *lo = 250; *hi = 20000; return &idT;
    case M_ARRANQUE: if (i == 0) { *lab = "RPM"; *step = 10; *lo = 30; *hi = 1500; return &crR; } *lab = TX("Cilindros", "Cylinders"); *unit = ""; *step = 1; *lo = 1; *hi = 12; return &crCyl;
  }
  return 0;
}
static void slot_label(int s, char *o) { /* "35 TOYOTA 4A-FE" (o: 50 caracteres como mínimo) */
  uint16_t n, c; char nm[33]; char *d = put_u(o, (uint32_t)s); *d++ = ' ';
  if (slot_read(s, 0, &n, &c, nm)) d = put_s(d, nm);
  *d = 0;
}
/* "+12.5": décimas de grado con signo */
static char *put_d10(char *d, int32_t v) { if (v) *d++ = v < 0 ? '-' : '+'; if (v < 0) v = -v; udm_t o = udivmod((uint32_t)v, 10u); d = put_u(d, o.q); *d++ = '.'; return put_u(d, o.r); }
static char *put_ver(char *d) { const char *s = VERSION; while (*s < '0' || *s > '9' || s[1] != '.') s++; while (*s != ' ') *d++ = *s++; return d; }
static const uint8_t PH_ST[] = {1, 5, 10, 50}; static uint8_t ph_st = 2; static int ph_msg = 0;   /* paso del ajuste; resultado de «Fijar» */
static int ax_get(int k) { return !k && igf_cyl ? AX_IGF : ax_mode[k]; }
static int flt_count(void) { int c = 0; for (uint8_t f = flt; f; f >>= 1) c += f & 1u; return c; }
static const char *yn(int on) { return on ? TX("Si", "Yes") : "No"; }
static void item_text(int i, char *o) {   /* deja en row_vs / row_vc dónde empieza el valor y de qué color va */
  char v[20]; v[0] = 0; uint16_t vc = C_GRN;
  switch (scr) {
    case S_MENU:
      if (i == 0) { char *d = v; *d++ = 'P'; d = put_u(d, (uint32_t)slot); *d = 0; if (!slot) put_s(v, "USB")[0] = 0; }
      if (i == 1) put_s(v, MODE_SHOW[lang][mode])[0] = 0;
      if (i == 2) { int c = flt_count(); if (!c) put_s(v, TX("Ninguna", "None"))[0] = 0; else { char *d = put_u(v, (uint32_t)c); put_s(d, c == 1 ? TX(" activa", " active") : TX(" activas", " active"))[0] = 0; vc = C_RED; } }
      if (i == 3) { int g = ph10[0] ? 0 : 1; if (ph10[g]) { put_d10(v, ph10[g])[0] = 0; vc = C_ACC; } else if (pb10[0] || pb10[1]) put_s(v, TX("Fijo", "Set"))[0] = 0; else { put_s(v, "0")[0] = 0; vc = C_GRY; } }
      if (i == 4) { int a = ax_get(0), b = ax_get(1); char *d = v; if (a) d = put_s(d, "CH3"); if (a && b) *d++ = ' '; if (b) d = put_s(d, "CH6"); if (!a && !b) d = put_s(d, "No"); *d = 0; if (!a && !b) vc = C_GRY; }
      if (i == 5) put_s(v, view ? TX("Oscilo.", "Scope") : TX("Ciclo", "Cycle"))[0] = 0;
      if (i == 6) put_s(v, lang ? "English" : "Espanol")[0] = 0;
      if (i == 7) { put_ver(v)[0] = 0; vc = C_GRY; }
      lr(o, MENU_ITEMS[lang][i], v); break;
    case S_PATS: { char t[50]; slot_label(ulist[gb + i], t); const char *q = t;
      if (i == sel) { static int ls = -1; static uint32_t t0; if (ls != ulist[gb + i]) { ls = ulist[gb + i]; t0 = ms; } q = marquee(t, 19, t0); }
      int k = 0; while (k < 19 && q[k]) { o[k] = q[k]; k++; } o[k] = 0; row_vs = 19; return; }
    case S_GROUPS: { static const char *GL[2][3] = {{"Biblioteca", "Mis patrones", "Fabrica YC600"}, {"Library", "My patterns", "Factory YC600"}};
      int c = i == 0 ? g_end[2] - g_end[1] : i == 1 ? g_end[1] - g_end[0] : g_end[0];
      put_u(v, (uint32_t)c)[0] = 0; vc = C_GRY; lr(o, GL[lang][i], v); break; }
    case S_MODES: lr(o, MODE_ITEMS[lang][i], i == mode ? TX("activo", "on") : ""); break;
    case S_PARAM: {
      if (i == list_count() - 1) { lr(o, TX("> Iniciar", "> Start"), ""); break; }
      uint32_t st, lo, hi; const char *u, *lab; uint32_t *p = param_ptr(i, &st, &lo, &hi, &u, &lab);
      char *d = put_u(v, p ? *p : 0); put_s(d, u)[0] = 0; lr(o, lab, v); break;
    }
    case S_FAULT: {
      static const char *FL[2][8] = {{"Sin leva", "Sin ciguenal", "Quitar diente", "Pulso falso", "Giro inverso", "Intermitente", "Ruido", "Quitar todas"},
                                     {"No cam", "No crank", "Remove tooth", "Extra pulse", "Reverse", "Intermittent", "Noise", "Clear all"}};
      int on = 0;
      if (i == 0) on = flt & F_NOCAM;
      if (i == 1) on = flt & F_NOCRANK;
      if (i == 2) { on = ft_k != 0; if (on) { char *d = put_s(v, "#"); put_u(d, ft_k)[0] = 0; } }
      if (i == 3) on = flt & F_EXTRA;
      if (i == 4) on = flt & F_REV;
      if (i == 5) on = flt & F_DROP;
      if (i == 6) { on = flt & F_NOISE; if (on) put_s(v, f_noise > 20u ? TX("Alto", "High") : TX("Bajo", "Low"))[0] = 0; }
      if (i <= 6 && !v[0]) put_s(v, yn(on))[0] = 0;
      if (i == 7) { if (flt_count()) put_s(v, "OK")[0] = 0; else put_s(v, TX("nada", "none"))[0] = 0; }
      vc = on ? C_RED : C_GRY;
      lr(o, FL[lang][i], v); break;
    }
    case S_PHASE:
      if (i < 2) {
        if (!gm[i]) { put_s(v, TX("no usa", "unused"))[0] = 0; vc = C_GRY; }
        else { put_d10(v, ph10[i])[0] = 0; vc = ph10[i] ? C_ACC : C_GRN; }
        lr(o, i ? TX("Leva 2 CH3/6", "Cam 2 CH3/6") : TX("Leva 1 CH2/5", "Cam 1 CH2/5"), v);
      }
      if (i == 2) { udm_t t = udivmod(PH_ST[ph_st], 10u); char *d = put_u(v, t.q); *d++ = '.'; d = put_u(d, t.r); put_s(d, TX(" gr", " deg"))[0] = 0; lr(o, TX("Paso", "Step"), v); }
      if (i == 3) { char *d = put_d10(v, pb10[0]); *d++ = ' '; put_d10(d, pb10[1])[0] = 0; vc = (pb10[0] || pb10[1]) ? C_GRN : C_GRY; lr(o, TX("Fijo", "Set"), v); }
      if (i == 4) {
        if (ph_msg > 0) { char *d = put_s(v, "OK P"); put_u(d, (uint32_t)ph_msg)[0] = 0; }
        else if (ph_msg < 0) { put_s(v, ph_msg == -1 ? TX("sin lugar", "full") : ph_msg == -2 ? TX("no cabe", "too big") : "EEPROM")[0] = 0; vc = C_RED; }
        else { int p = ph10[0] || ph10[1]; put_s(v, p ? TX("pulse OK", "press OK") : "-")[0] = 0; vc = p ? C_ACC : C_GRY; }
        lr(o, TX("Fijar", "Save"), v);
      }
      if (i == 5) lr(o, TX("A cero", "Zero"), "");
      break;
    case S_AUX: {
      static const char *MN[2][6] = {{"Apagado", "VSS", "Frecuencia", "Flex fuel", "Nivel", "IGF"}, {"Off", "VSS", "Frequency", "Flex fuel", "Level", "IGF"}};
      static const char *PL[2][6] = {{"", " Velocidad", " Frec.", " Etanol", " Salida", " Cilindros"}, {"", " Speed", " Freq.", " Ethanol", " Output", " Cylinders"}};
      static const char *QL[2][6] = {{"", " Pulsos/km", " En alto", " Temp.", "", " Fase"}, {"", " Pulses/km", " High time", " Temp.", "", " Phase"}};
      int k = i >= 3, m = ax_get(k), r = k ? i - 3 : i; char *d = v;
      if (!r) { put_s(v, MN[lang][m])[0] = 0; vc = !m ? C_GRY : m != AX_IGF && ax_state(k) == 2 ? C_RED : C_GRN; lr(o, k ? "CH6 VR" : "CH3 Hall", v); break; }
      if (m == AX_IGF) { d = put_u(d, r == 1 ? igf_cyl : igf_ph); if (r == 2) d = put_s(d, TX(" gr", " deg")); }
      else if (m) {
        int32_t x = r == 1 ? ax_p[k][m] : ax_q[k][m];
        if (m == AX_LVL) { if (r == 1) d = put_s(d, x ? TX("Alto", "High") : "0 V"); }
        else if (m == AX_FREQ && r == 1) { udm_t t = udivmod((uint32_t)x, 10u); d = put_u(d, t.q); if (t.q < 1000u) { *d++ = '.'; d = put_u(d, t.r); } d = put_s(d, " Hz"); }
        else { if (x < 0) { *d++ = '-'; x = -x; } d = put_u(d, (uint32_t)x); d = put_s(d, m == AX_VSS ? (r == 1 ? " km/h" : "") : (m == AX_FLEX && r == 2) ? " C" : " %"); }
      }
      *d = 0; lr(o, r == 1 ? PL[lang][m] : QL[lang][m], v); break;
    }
    case S_DISP:
      if (i == 0) lr(o, TX("Vista", "View"), view ? TX("Osciloscopio", "Scope") : TX("Ciclo", "Cycle"));
      else { char *d = put_u(v, tdiv_ms); put_s(d, " ms/div")[0] = 0; lr(o, TX("Escala", "Scale"), v); }
      break;
    case S_SET:
      if (i == 0) { char *d = v; int32_t c = cal_ppm; *d++ = c < 0 ? '-' : '+'; d = put_u(d, (uint32_t)(c < 0 ? -c : c)); put_s(d, " ppm")[0] = 0; lr(o, TX("Calibrar", "Clock cal"), v); }
      if (i == 1) lr(o, TX("Invertir Hall", "Invert Hall"), yn(inv & 7u));
      if (i == 2) lr(o, TX("Invertir VR", "Invert VR"), yn(inv & 0x38u));
      if (i == 3) lr(o, TX("Auto generar", "Auto start"), yn(autorun));
      if (i == 4) lr(o, TX("Ciclo patron", "Pattern cycle"), cycle == 720 ? "720" : "360");
      if (i == 5) lr(o, TX("Idioma/Lang", "Language"), lang ? "English" : "Espanol");
      if (i == 6) lr(o, TX("Salida VR", "VR output"), vrb ? "+/-12V" : "0/12V");
      if (i == 7) { uint32_t dv = udivmod(hall_mv + 50u, 100u).q; char *q = put_u(v, dv / 10u); *q++ = '.'; q = put_u(q, dv % 10u); put_s(q, " V")[0] = 0; lr(o, TX("Amplitud Hall", "Hall level"), v); vc = (igf_cyl && hall_mv > IGF_MAX_MV) ? C_RED : C_GRY; }
      break;
    default: o[0] = 0; row_vs = 19; return;
  }
  row_vc = vc;
}
static uint16_t pv_n = 0, pv_c = 360; static wheel_t PW; static uint32_t pv_t = 0;
static void list_update(void) {
  static const char *TITLES[2][13] = {{"", "", "MENU", "PATRONES", "MODO PRUEBA", "PARAMETROS", "PANTALLA", "AJUSTES", "", "FALLAS", "PATRONES", "DESFASE LEVA", "AUXILIARES"},
                                      {"", "", "MENU", "PATTERNS", "TEST MODE", "PARAMETERS", "DISPLAY", "SETTINGS", "", "FAULTS", "PATTERNS", "CAM PHASE", "AUX OUTPUTS"}};
  int n = list_count(), vis = scr == S_PATS ? 4 : 6;
  if (sel >= n) sel = n ? n - 1 : 0;
  if (sel < top) top = sel;
  if (sel >= top + vis) top = sel - vis + 1;
  char rt[8] = "", *d = rt;
  if (scr == S_PATS) { d = put_u(d, (uint32_t)(gc ? sel + 1 : 0)); *d++ = '/'; d = put_u(d, (uint32_t)gc); *d = 0; }
  header(scr == S_PATS ? GNAMES[lang][gsel] : scr == S_PARAM ? MODE_SHOW[lang][pmd] : TITLES[lang][scr], rt);
  for (int r = 0; r < vis; r++) {
    int i = top + r; char t[21];
    uint8_t y = (uint8_t)(16 + r * 15);
    if (scr == S_PATS) y = (uint8_t)(16 + r * 14);
    if (i < n) { item_text(i, t); row_draw(r, y, t, i == sel ? C_ACC : C_WHITE, i == sel ? C_BAR : C_BG, i == sel); }
    else row_draw(r, y, "", C_WHITE, C_BG, 0);
  }
  if (scr == S_PATS) {
    if (!gc) row_draw(0, 16, TX("(vacio)", "(empty)"), C_GRY, C_BG, 0);
    if (gc && pv_slot != ulist[gb + sel] && ms - pv_t > 150u) {   /* vista previa del patrón elegido */
      int s = ulist[gb + sel]; uint16_t nn, cc;
      pv_slot = s; pv_n = 0;
      if (slot_read(s, wbuf, &nn, &cc, 0)) { pv_n = nn; pv_c = cc; wheel_of(wbuf, pv_n, pv_c, &PW); }
      else { put_s(PW.label, "--")[0] = 0; PW.crank = PW.cam = PW.cam2 = -1; }
      { char wl[24]; wheel_txt(PW.label, wl); row_draw(4, 73, wl, C_ACC, C_BG, 0); }
      lcd_fill(0, 88, 26, 25, C_BG);
      { const char *a = TX("CIG", "CKP"), *c = TX("LEV", "CMP");
        for (int k = 0; k < 3; k++) { lcd_char((uint32_t)k * 8u, 88, a[k], C_GRY, C_BG, 1); if (PW.cam >= 0) lcd_char((uint32_t)k * 8u, 100, c[k], C_GRY, C_BG, 1); } }
      strip_buf(90, 9, wbuf, pv_n, PW.crank, C_ACC, 0, 0, 0, 0, 0, 0);
      cams_draw(102, 9, wbuf, pv_n, &PW, 0, 0, 0, 0, 0);
    }
    hint(gc ? TX("OK cargar ESC atras", "OK load  ESC back") : TX("ESC atras", "ESC back"));
  } else if (scr == S_FAULT) hint(sel == 7 ? TX("OK quitar ESC atras", "OK clear  ESC back") : TX("<> cambia ESC sale", "<> change ESC exit"));
  else if (scr == S_PHASE) hint(sel == 4 ? TX("OK guarda ESC sale", "OK save   ESC exit") : sel == 5 ? TX("OK a cero ESC sale", "OK zero   ESC exit") : TX("+ = leva adelantada", "+ = cam advanced"));
  else if (scr == S_AUX) { int k = sel >= 3; hint(ax_get(k) != AX_IGF && ax_state(k) == 2 ? TX("Lo usa el patron", "Used by the pattern") : TX("<> cambia ESC sale", "<> change ESC exit")); }
  else if (scr == S_PARAM || scr == S_DISP || scr == S_SET) hint(scr == S_PARAM ? TX("<> cambia OK inicia", "<> change OK start") : TX("<> cambia ESC sale", "<> change ESC exit"));
  else hint(TX("OK elegir ESC atras", "OK select ESC back"));
}
static void about_draw(void) {
  body_clear(); header(TX("ACERCA DE", "ABOUT"), "");
  logo_draw(17);
  char t[21], *d = put_s(t, "Firmware "); put_ver(d)[0] = 0; text_center(86, t, C_WHITE);
  d = put_s(t, TX("Patrones: ", "Patterns: ")); d = put_u(d, nused); *d = 0;
  text_center(100, t, C_GRY);
  text_center(114, TX("por " AUTOR, "by " AUTOR), C_WHITE);
}
static void ui_enter(int s) {
  scr = s; scr_invalidate();
  if (s == S_ABOUT) { about_draw(); return; }
  lcd_fill(0, 0, LCD_W, 14, C_BAR); lcd_fill(0, 0, 3, 14, C_BRAND);
  body_clear();
  if (s == S_MAIN) lcd_fill(0, 103, LCD_W, 1, C_LINE);
  if (s == S_PATS) { pv_slot = -1; pv_t = 0; }
}
static void ui_update(void) {
  if (scr == S_MAIN) main_update();
  else if (scr != S_ABOUT && scr != S_SPLASH) list_update();
}

/* ---------------- botones ---------------- */
static uint8_t btn_prev = 0; static uint32_t btn_t = 0, btn_rep = 0;
static uint8_t btn_read(void) { /* bit: 0 der 1 izq 2 arriba 3 abajo 4 ok 5 stop */
  uint8_t b = 0;
  for (int i = 0; i < 5; i++) if (!pget(GA, 3u + (uint32_t)i)) b |= (uint8_t)(1u << i);
  if (!pget(GB, 0)) b |= 1u << 5;
  return b;
}
static void start_ramp(uint32_t t, uint32_t r) { mode = M_RAMPA; tgt16 = t * 16u; rate16 = udivmod(r * 16u + 50u, 100u).q; if (!rate16) rate16 = 1; set_rpm = t; }
static void start_sweep(uint32_t a, uint32_t b, uint32_t r) { mode = M_BARRIDO; swA = a; swB = b; swDir = 1; rate16 = udivmod(r * 16u + 50u, 100u).q; if (!rate16) rate16 = 1; cur16 = (a < b ? a : b) * 16u; }
static void start_idle(uint32_t c, uint32_t a, uint32_t t) { mode = M_RALENTI; idC = c; idA = a; idT = t; mode_t0 = ms; }
static void start_crank(uint32_t r, uint32_t c) { mode = M_ARRANQUE; crR = r; crCyl = c; mode_t0 = ms; }
static void run_on(void) { if (!run) { run = 1; set_rate(cur16); } }
static void run_toggle(void) { run = !run; if (!run) { gen_stop(); outputs_idle(); } else set_rate(cur16); }
static void param_start(void) {
  switch (pmd) {
    case M_FIJO: set_mode_fijo(set_rpm); break;
    case M_RAMPA: start_ramp(rampT, rampR); break;
    case M_BARRIDO: start_sweep(swA, swB, swR); break;
    case M_RALENTI: if (idA > idC) idA = idC; start_idle(idC, idA, idT); break;
    case M_ARRANQUE: start_crank(crR, crCyl); break;
  }
  run_on(); ui_enter(S_MAIN);
}
static void list_key(uint8_t k, int fast) {  /* k: 0 der 1 izq 2 arriba 3 abajo 4 ok 5 esc */
  int n = list_count();
  if (k == 2 && n) { sel = sel ? sel - 1 : n - 1; return; }
  if (k == 3 && n) { sel = sel + 1 < n ? sel + 1 : 0; return; }
  int d = k == 0 ? 1 : k == 1 ? -1 : 0;
  switch (scr) {
    case S_MENU:
      if (k == 5 || (k == 4 && sel == 8)) { ui_enter(S_MAIN); return; }
      if (k == 4) {
        static const int GO[] = {S_GROUPS, S_MODES, S_FAULT, S_PHASE, S_AUX, S_DISP, S_SET, S_ABOUT};
        int g = GO[sel]; sel = 0; top = 0;
        if (g == S_GROUPS) sel = slot >= LIB_FIRST ? 0 : slot >= USER_FIRST ? 1 : slot ? 2 : 0;
        if (g == S_MODES) sel = mode;
        ph_msg = 0;
        ui_enter(g);
      }
      return;
    case S_GROUPS:
      if (k == 5) { sel = 0; top = 0; ui_enter(S_MENU); return; }
      if (k == 4) { group_set(sel); sel = 0; top = 0; for (int i = 0; i < gc; i++) if (ulist[gb + i] == slot) sel = i; ui_enter(S_PATS); }
      return;
    case S_PATS:
      if (k == 5) { sel = gsel; top = 0; ui_enter(S_GROUPS); return; }
      if (k == 4 && gc) { load_slot(ulist[gb + sel]); run_on(); dirty_cfg = 1; ui_enter(S_MAIN); }
      if (d && gc) { int j = sel + d * 4; sel = j < 0 ? 0 : j >= gc ? gc - 1 : j; }
      return;
    case S_MODES:
      if (k == 5) { sel = 1; top = 0; ui_enter(S_MENU); return; }
      if (k == 4) { pmd = sel; sel = 0; top = 0; if (pmd == M_FIJO) set_rpm = (cur16 + 8u) >> 4; ui_enter(S_PARAM); }
      return;
    case S_PARAM: {
      if (k == 5) { sel = pmd; top = 0; ui_enter(S_MODES); return; }
      if (k == 4) { param_start(); return; }
      if (d && sel < n - 1) {
        uint32_t st, lo, hi; const char *u, *lab; uint32_t *p = param_ptr(sel, &st, &lo, &hi, &u, &lab);
        if (fast) st *= 5;
        if (p) { int32_t v = (int32_t)*p + d * (int32_t)st; *p = (uint32_t)(v < (int32_t)lo ? (int32_t)lo : v > (int32_t)hi ? (int32_t)hi : v); }
      }
      return;
    }
    case S_FAULT:
      if (k == 5) { sel = 2; top = 0; ui_enter(S_MENU); return; }
      if (k == 4 && sel == 7) { faults_clear(); return; }
      if (!d) return;
      if (sel == 0) flt ^= F_NOCAM;
      if (sel == 1) flt ^= F_NOCRANK;
      if (sel == 2) { uint32_t k2 = ft_k; if (d > 0) k2++; else if (k2) k2--; if (!fault_tooth(k2)) fault_tooth(0); }
      if (sel == 3) fault_extra(!(flt & F_EXTRA));
      if (sel == 4) flt ^= F_REV;
      if (sel == 5) { flt ^= F_DROP; drop_t0 = ms; }
      if (sel == 6) { if (!(flt & F_NOISE)) { flt |= F_NOISE; f_noise = 8; } else if (f_noise <= 20u && d > 0) f_noise = 40; else { flt &= (uint8_t)~F_NOISE; f_noise = 0; } }
      faults_apply(); if (flt & F_NOISE) f_noise = f_noise ? f_noise : 8u;
      return;
    case S_PHASE:
      if (k == 5) { sel = 3; top = 0; ui_enter(S_MENU); return; }
      if (k == 4 && sel == 4 && (ph10[0] || ph10[1])) { char nm[17]; int j = 0; while (j < 16 && pname[j]) { nm[j] = pname[j]; j++; } nm[j] = 0; int r = phase_fix(nm); ph_msg = r ? r : -3; if (r > 0) dirty_cfg = 1; return; }
      if (k == 4 && sel == 5) { ph10[0] = ph10[1] = 0; phase_apply(); ph_msg = 0; return; }
      if (!d) return;
      if (sel < 2 && gm[sel]) { ph_msg = 0; set_phase(sel, ph10[sel] + d * PH_ST[ph_st] * (fast ? 5 : 1)); }
      if (sel == 2) { int j = ph_st + d; ph_st = (uint8_t)(j < 0 ? 0 : j > 3 ? 3 : j); }
      return;
    case S_AUX: {
      if (k == 5 || k == 4) { cfg3_save(); sel = 4; top = 0; ui_enter(S_MENU); return; }
      if (!d) return;
      int c = sel >= 3, m = ax_get(c), r = c ? sel - 3 : sel;
      if (!r) {
        static const uint8_t OR[] = {AX_OFF, AX_VSS, AX_FREQ, AX_FLEX, AX_LVL, AX_IGF}; int nm = c ? 5 : 6, j = 0; while (OR[j] != m) j++;
        j += d; if (j < 0) j = nm - 1; if (j >= nm) j = 0;
        if (OR[j] == AX_IGF) { igf_cyl = 4; ax_igf_wins(); } else { if (!c) igf_cyl = 0; ax_set(c, OR[j]); }
        if (!c) { igf_build(); igf_lock = 0xFF; igf_guard(); }
        return;
      }
      if (m == AX_IGF) {
        if (r == 1) { int x = igf_cyl + d; if (x == 7) x += d; igf_cyl = (uint8_t)(x < 2 ? 8 : x > 8 ? 2 : x); }
        else { int32_t p2 = (int32_t)igf_ph + d * (fast ? 45 : 15); while (p2 < 0) p2 += 720; while (p2 >= 720) p2 -= 720; igf_ph = (uint16_t)p2; }
        igf_build(); return;
      }
      if (!m || (m == AX_LVL && r == 2)) return;
      int32_t *x = r == 1 ? &ax_p[c][m] : &ax_q[c][m], st = 1; const int32_t *lm = AX_LIM[m] + (r == 1 ? 0 : 2);
      if (m == AX_FREQ && r == 1) st = *x + (d < 0 ? -1 : 0) >= 10000 ? 100 : *x + (d < 0 ? -1 : 0) >= 1000 ? 10 : 1;   /* 0,1 Hz · 1 Hz desde 100 · 10 Hz desde 1000 */
      if (fast) st *= (m == AX_VSS && r == 2) ? 50 : (m == AX_FREQ && r == 1) ? 10 : 5;
      int32_t y = *x + d * st; *x = y < lm[0] ? lm[0] : y > lm[1] ? lm[1] : y; ax_touch();
      return;
    }
    case S_DISP:
      if (k == 5 || k == 4) { if (dirty_cfg) { cfg_save(); dirty_cfg = 0; } sel = 5; top = 0; ui_enter(S_MENU); return; }
      if (d && sel == 0) { view ^= 1u; dirty_cfg = 1; }
      if (d && sel == 1) { int j = 0; while (j < 5 && TDIVS[j] < tdiv_ms) j++; j += d; if (j < 0) j = 0; if (j > 5) j = 5; tdiv_ms = TDIVS[j]; dirty_cfg = 1; }
      return;
    case S_SET:
      if (k == 5 || k == 4) { if (dirty_cfg) { cfg_save(); dirty_cfg = 0; } sel = 6; top = 0; ui_enter(S_MENU); return; }
      if (!d) return;
      dirty_cfg = 1;
      if (sel == 0) { int32_t c = cal_ppm + d * (fast ? 1000 : 100); if (c < -50000) c = -50000; if (c > 50000) c = 50000; cal_ppm = c; set_rate(cur16); }
      if (sel == 1) { inv ^= 0x07u; rebuild_lut(); if (!gen_on) outputs_idle(); }
      if (sel == 2) { inv ^= 0x38u; rebuild_lut(); if (!gen_on) outputs_idle(); }
      if (sel == 3) autorun ^= 1u;
      if (sel == 4) { cycle = cycle == 720 ? 360 : 720; pid++; set_rate(cur16); wheel_detect(); igf_build(); }
      if (sel == 5) { lang ^= 1u; ui_enter(S_SET); }
      if (sel == 6) { vrb ^= 1u; rebuild_lut(); if (!gen_on) outputs_idle(); }
      return;
  }
}
/* efecto de los botones, vengan de la placa o del dibujo del equipo en el Studio (orden KEY) */
static void btn_event(uint8_t ev, uint8_t down, uint8_t st, int fast) {
  if (scr == S_SPLASH) return;
  if (scr == S_ABOUT) { if (down) { sel = 7; top = 0; ui_enter(S_MENU); } return; }
  if (scr == S_MAIN) {
    if (down & 1u) { int s = next_slot(slot ? slot : 0, 1); if (s) { load_slot(s); dirty_cfg = 1; } }
    if (down & 2u) { int s = next_slot(slot ? slot : 1, -1); if (s) { load_slot(s); dirty_cfg = 1; } }
    if (ev & 0x0Cu) {
      uint32_t stp = fast ? 250u : 50u, r = (cur16 + 8u) >> 4;
      r = udivmod(r + stp / 2u, stp).q * stp;
      if (st & 4u) r = r + stp > 30000u ? 30000u : r + stp;
      if (st & 8u) r = r > stp ? r - stp : 0;
      set_mode_fijo(r);
    }
    if (down & 16u) { sel = 0; top = 0; ui_enter(S_MENU); }
    if (down & 32u) run_toggle();
    return;
  }
  for (uint8_t k = 0; k < 6; k++) if (ev & (1u << k)) { list_key(k, fast); break; }
  ui_update();
}
static void btn_tick(void) {                                    /* cada 10 ms */
  static uint8_t last = 0;
  uint8_t raw = btn_read(), st = (uint8_t)(raw & last); last = raw;   /* dos lecturas seguidas = pulsado */
  uint8_t down = (uint8_t)(st & ~btn_prev);
  btn_prev = st;
  if (down) { btn_t = ms; btn_rep = ms + 400u; }
  uint8_t rep = 0;
  if ((st & 0x0Fu) && !down && (int32_t)(ms - btn_rep) >= 0) { rep = (uint8_t)(st & 0x0Fu); btn_rep = ms + ((ms - btn_t) > 2000u ? 40u : 90u); }
  uint8_t ev = (uint8_t)(down | rep);
  if (!ev) return;
  btn_event(ev, down, st, (ms - btn_t) > 2000u);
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
static void ax_put(int k) { int m = ax_mode[k]; udec((uint32_t)m); uputc(','); sdec(ax_p[k][m]); uputc(','); sdec(ax_q[k][m]); uputc(','); udec((uint32_t)ax_state(k)); }   /* modo, p, q, estado */
/* dónde va la señal ahora mismo, en centésimas de paso, y el reloj del equipo en ese instante: con las dos cosas
   el Studio dibuja en fase aunque el mensaje tarde en llegar */
static uint32_t pos_now(uint32_t *t) {
  uint32_t n = nsteps, i, c, a, up;
  REG(NVIC_ICER) = 1u << IRQ_TIM3;
  *t = ms; c = REG(TIM3 + TIM_CNT); up = REG(TIM3 + TIM_SR) & 1u; i = idx; a = a_now;
  if (up) { c = REG(TIM3 + TIM_CNT); a = a_next; }                /* el paso siguiente ya empezó y la interrupción espera */
  REG(NVIC_ISER) = 1u << IRQ_TIM3;
  if (!gen_on) return i * 100u;
  c = c >= a ? 99u : udivmod(c * 100u, a).q;
  if (f_rev) { if (!up) i++; return udivmod(i * 100u + 100u - c, n * 100u).r; }
  if (!up) i = i ? i - 1u : n - 1u;
  return i * 100u + c;
}
static void status_line(void) {
  uint32_t t0, at = pos_now(&t0);
  uputs("STUDIO-LIVE 1 n="); udec(nsteps); uputs(" cycle="); udec(cycle); uputs(" rpm="); udec((cur16 + 8u) >> 4);
  uputs(" run="); uputc(run ? '1' : '0'); uputs(" mode="); uputs(MODE_NAME[mode]); uputs(" slot="); udec((uint32_t)slot);
  uputs(" idx="); udec(idx); uputs(" pid="); udec(pid); uputs(" at="); udec(at); uputs(" t="); udec(t0); uputs(" r16="); udec(cur16);
  uputs(" flt="); uhex(flt, 2); uputs(" cam="); sdec((int32_t)udivmod((uint32_t)(ph10[0] < 0 ? -ph10[0] : ph10[0]) * nsteps + cycle * 5u, cycle * 10u).q * (ph10[0] > 0 ? -1 : 1)); uputs(" tooth="); udec(ft_k); uputs(" inv="); uhex(inv, 2); uputs(" hv="); udec(hall_mv); uputs(" tdiv="); udec(tdiv_ms); uputs(" view="); udec(view);
  uputs(" ph="); sdec(ph10[0]); uputc(','); sdec(ph10[1]); uputs(" pf="); sdec(pb10[0]); uputc(','); sdec(pb10[1]); uputs(" cams="); uputc('0' + (gm[0] ? 1 : 0) + (gm[1] ? 2 : 0));
  uputs(" igf="); udec(igf_cyl); uputs(" aux="); ax_put(0); uputc('/'); ax_put(1); uputs("\r\n");
}
/* SCR [suma]: lo que hay escrito en la pantalla, para verla y manejarla desde el Studio. Si la suma no cambió, solo «SCR =».
   Cada texto: tabulador, x, y, escala, color, fondo (hex) y las letras. Las ondas las dibuja el Studio, que ya tiene la señal. */
static uint32_t scr_sum; static int scr_tx;
static void scr_c(char c) { scr_sum = (scr_sum << 5) + (scr_sum >> 27) + (uint8_t)c; if (scr_tx) uputc(c); }
static void scr_h(uint32_t v, int d) { for (int i = d - 1; i >= 0; i--) scr_c("0123456789ABCDEF"[(v >> (4 * i)) & 15u]); }
static void scr_item(uint32_t x, uint32_t y, uint32_t sc, uint16_t fg, uint16_t bg, const char *t, int n) {
  scr_c('\t'); scr_h(x, 2); scr_h(y, 2); scr_h(sc, 1); scr_h(fg, 4); scr_h(bg, 4);
  for (int i = 0; i < n; i++) scr_c(t[i] >= 32 && t[i] < 127 ? t[i] : ' ');
}
static void scr_all(void) {
  scr_h((uint32_t)scr, 1); scr_c(' '); scr_h(scr == S_PATS && gc && pv_slot > 0 ? (uint32_t)pv_slot : 0u, 3);
  for (unsigned k = 0; k < (scr == S_MAIN ? NFIELDS : 2u); k++) { field_t *f = FIELDS[k]; scr_item(f->x, f->y, f->sc, f->sfg, f->bg, f->shown, f->len); }
  if (scr != S_MAIN && scr != S_ABOUT) for (int r = 0; r < ROWS; r++) if (rw_txt[r][0] >= 32) {
    scr_item(6, rw_y[r], 1, rw_fg[r], rw_bg[r], rw_txt[r], rw_vs[r]);
    if (rw_vs[r] < 19) scr_item(6u + rw_vs[r] * 8u, rw_y[r], 1, rw_vc[r], rw_bg[r], rw_txt[r] + rw_vs[r], 19 - rw_vs[r]);
  }
}
static uint32_t crc32_upd(uint32_t c, uint8_t b) { c ^= b; for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u))); return c; }
static void handle(char *l) {
  if (l[0] == '?') { uputs(VERSION "\r\n"); status_line(); return; }
  if (is_word(l, "ST")) { status_line(); return; }
  if (is_word(l, "SCR")) {
    scr_tx = 0; scr_sum = 0; scr_all(); uint32_t sm = scr_sum;
    if (num(skip(l), 16) == sm) { uputs("SCR =\r\n"); return; }
    uputs("SCR "); uhex(sm, 8); uputc(' '); scr_tx = 1; scr_all(); uputs("\t.\r\n"); return;
  }
  /* KEY <0 der|1 izq|2 arriba|3 abajo|4 ok|5 stop>: como pulsar ese botón */
  if (is_word(l, "KEY")) {
    uint32_t k = num(skip(l), 10); if (k > 5u || !*skip(l)) { uputs("ERR KEY\r\n"); return; }
    uint8_t b = (uint8_t)(1u << k); btn_event(b, b, b, 0); ui_update(); uputs("OK KEY\r\n"); return;
  }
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
    for (uint32_t i = 0; i < n; i++) wbuf[i] = (uint8_t)(((hexv(s[2 * i]) << 4) | hexv(s[2 * i + 1])) & 0x3F);
    rpm16 = cur16; load_pattern(wbuf, (uint16_t)n, (uint16_t)c); pv_slot = -1;
    slot = 0; { const char *u = "PATRON DEL STUDIO"; int k = 0; while (u[k]) { pname[k] = u[k]; k++; } pname[k] = 0; }
    uputs("OK P "); udec(n); uputs(" pid="); udec(pid); uputs("\r\n"); return;
  }
  if (is_word(l, "RAMP")) {
    const char *s = skip(l); uint32_t t = num(s, 10), r = num(skip(s), 10);
    if (t > 30000u || r < 1 || r > 100000u) { uputs("ERR RAMP\r\n"); return; }
    rampT = t; rampR = r; start_ramp(t, r);
    uputs("OK RAMP\r\n"); return;
  }
  if (is_word(l, "SWEEP")) {
    const char *s = skip(l); uint32_t a = num(s, 10); s = skip(s); uint32_t b = num(s, 10); uint32_t r = num(skip(s), 10);
    if (a > 30000u || b > 30000u || r < 1 || r > 100000u) { uputs("ERR SWEEP\r\n"); return; }
    swR = r; start_sweep(a, b, r); uputs("OK SWEEP\r\n"); return;
  }
  if (is_word(l, "IDLE")) {
    const char *s = skip(l); uint32_t c = num(s, 10); s = skip(s); uint32_t a = num(s, 10); uint32_t t = num(skip(s), 10);
    if (c > 30000u || a > c || t < 100u || t > 60000u) { uputs("ERR IDLE\r\n"); return; }
    start_idle(c, a, t); uputs("OK IDLE\r\n"); return;
  }
  if (is_word(l, "CRANK")) {
    const char *s = skip(l); uint32_t r = num(s, 10), c = num(skip(s), 10);
    if (r < 30u || r > 1500u || c < 1u || c > 12u) { uputs("ERR CRANK\r\n"); return; }
    start_crank(r, c); uputs("OK CRANK\r\n"); return;
  }
  if (is_word(l, "SLOT")) {
    uint32_t s = num(skip(l), 10);
    if (!load_slot((int)s)) { uputs("ERR SLOT\r\n"); return; }
    dirty_cfg = 1;                                             /* al encender vuelve a este, igual que si se elige con los botones */
    uputs("OK SLOT "); udec(s); uputs(" n="); udec(nsteps); uputs(" cycle="); udec(cycle); uputc(' '); uputs(pname); uputs("\r\n"); return;
  }
  if (is_word(l, "LIST")) {
    for (int k = 0; k < nused; k++) { char t[50]; slot_label(ulist[k], t); uputs("SLOT "); uputs(t); uputs("\r\n"); }
    uputs("OK LIST "); udec(g_end[0]); uputc(' '); udec((uint32_t)(g_end[1] - g_end[0])); uputc(' '); udec((uint32_t)(g_end[2] - g_end[1])); uputs("\r\n"); return;
  }
  if (is_word(l, "GETS")) {
    int sn = (int)num(skip(l), 10); uint16_t n, c; char nm[33]; wheel_t w;
    if (!slot_read(sn, wbuf, &n, &c, nm)) { uputs("ERR GETS\r\n"); return; }
    uputs("PAT "); udec(c); uputc(' '); udec(n); uputc(' '); for (uint16_t i = 0; i < n; i++) uhex(wbuf[i], 2);
    uputs(" ph="); sdec(rd_ph[0]); uputc(','); sdec(rd_ph[1]);
    wheel_of(wbuf, n, c, &w); pv_slot = -1;
    uputs("\r\nNAME "); uputs(nm); uputc('|'); uputs(w.label); uputs("\r\n"); return;
  }
  if (is_word(l, "PUT")) {                                   /* PUT <pos> <ciclo> <n> <hex> <nombre> */
    const char *s = skip(l); int sn = (int)num(s, 10); s = skip(s); uint32_t c = num(s, 10); s = skip(s); uint32_t n = num(s, 10); s = skip(s);
    int kd = slot_kind(sn);
    if ((kd != 1 && kd != 2) || (c != 360 && c != 720) || n < 2 || n > MAXN) { uputs("ERR PUT\r\n"); return; }
    for (uint32_t i = 0; i < n; i++) { int a = hexv(s[2 * i]), b = a < 0 ? -1 : hexv(s[2 * i + 1]); if (a < 0 || b < 0) { uputs("ERR hex\r\n"); return; } wbuf[i] = (uint8_t)(((a << 4) | b) & 0x3F); }
    const char *nm = s + 2 * n; while (*nm == ' ') nm++;
    char name[17]; int L = 0; while (nm[L] && L < 16) { name[L] = (nm[L] >= 32 && nm[L] < 127) ? nm[L] : '?'; L++; } name[L] = 0;
    pv_slot = -1;
    int r = slot_write(sn, wbuf, (uint16_t)n, (uint16_t)c, name);
    if (r < 0) { uputs(kd == 1 ? "ERR PUT fabrica admite hasta 256 pasos\r\n" : "ERR PUT no cabe en Mis patrones\r\n"); return; }
    if (!r) { uputs("ERR EEPROM\r\n"); return; }
    scan_slots(); uputs("OK PUT "); udec((uint32_t)sn); uputs("\r\n"); return;
  }
  if (is_word(l, "DEL")) {
    int sn = (int)num(skip(l), 10);
    if (!slot_delete(sn)) { uputs("ERR DEL\r\n"); return; }
    pv_slot = -1; scan_slots(); uputs("OK DEL "); udec((uint32_t)sn); uputs("\r\n"); return;
  }
  if (is_word(l, "GET")) {
    uputs("PAT "); udec(cycle); uputc(' '); udec(nsteps); uputc(' ');
    for (uint16_t i = 0; i < nsteps; i++) uhex(pat[i], 2);
    uputs("\r\nNAME "); uputs(pname); uputs("|"); uputs(W.label); uputs("\r\n"); return;
  }
  /* PH <1|2|0> <décimas de grado>: desfase en vivo de la leva 1, la 2 o las dos; + = adelantada */
  if (is_word(l, "PH")) {
    const char *a = skip(l); uint32_t g = num(a, 10); int32_t v = snum(skip(a));
    if (*a) { if (g > 2u || v < -3600 || v > 3600) { uputs("ERR PH\r\n"); return; } if (g != 2u) set_phase(0, v); if (g != 1u) set_phase(1, v); }
    uputs("OK PH "); sdec(ph10[0]); uputc(' '); sdec(ph10[1]); uputs("\r\n"); return;
  }
  /* PHFIX [nombre]: guarda el desfase con el patrón (copia en Mis patrones si no está ahí) */
  if (is_word(l, "PHFIX")) {
    char nm[17]; const char *a = skip(l); if (!*a) a = pname; int k = 0; while (k < 16 && a[k]) { nm[k] = a[k]; k++; } nm[k] = 0;
    int r = phase_fix(nm);
    if (r <= 0) { uputs(r == -1 ? "ERR PHFIX no hay lugar en Mis patrones\r\n" : r == -2 ? "ERR PHFIX el patron no deja espacio para el desfase\r\n" : "ERR PHFIX EEPROM\r\n"); return; }
    dirty_cfg = 1; uputs("OK PHFIX "); udec((uint32_t)r); uputs("\r\n"); return;
  }
  if (is_word(l, "CAMOFS")) {                                  /* anterior a 1.5: pasos, + = atrasada, las dos levas */
    int32_t v = -(int32_t)snum(skip(l)), q = (int32_t)udivmod((uint32_t)(v < 0 ? -v : v) * cycle * 10u, nsteps).q; if (v < 0) q = -q;
    set_phase(0, q); set_phase(1, q); uputs("OK CAMOFS\r\n"); return;
  }
  if (is_word(l, "FAULT")) {
    const char *s = skip(l), *a = skip(s); uint32_t v = num(a, 10);
    if (is_word(s, "OFF")) faults_clear();
    else if (is_word(s, "NOCAM")) { if (v) flt |= F_NOCAM; else flt &= (uint8_t)~F_NOCAM; }
    else if (is_word(s, "NOCRANK")) { if (v) flt |= F_NOCRANK; else flt &= (uint8_t)~F_NOCRANK; }
    else if (is_word(s, "TOOTH")) { if (!fault_tooth(v)) { uputs("ERR TOOTH\r\n"); return; } }
    else if (is_word(s, "EXTRA")) fault_extra((int)v);
    else if (is_word(s, "REV")) { if (v) flt |= F_REV; else flt &= (uint8_t)~F_REV; }
    else if (is_word(s, "DROP")) {
      if (v) { flt |= F_DROP; drop_t0 = ms; const char *b = skip(a); uint32_t off = num(b, 10), per = num(skip(b), 10);
        if (off >= 10u && per > off && per <= 60000u) { drop_off = off; drop_per = per; } }
      else flt &= (uint8_t)~F_DROP;
    }
    else if (is_word(s, "NOISE")) { if (v > 255u) v = 255u; f_noise = (uint8_t)v; if (v) flt |= F_NOISE; else flt &= (uint8_t)~F_NOISE; }
    else { uputs("ERR FAULT\r\n"); return; }
    faults_apply(); if (flt & F_NOISE) f_noise = f_noise ? f_noise : 8u;
    uputs("OK FAULT "); uhex(flt, 2); uputs("\r\n"); return;
  }
  if (is_word(l, "VIEW")) { view = (uint8_t)(num(skip(l), 10) & 1u); uputs("OK VIEW\r\n"); return; }
  if (is_word(l, "BOOT")) {                                    /* entrar al cargador para actualizar por USB */
    if (ax_dirty) cfg4_save();                                 /* lo que estaba por guardarse no se pierde al actualizar */
    if (dirty_cfg) { cfg_save(); dirty_cfg = 0; }
    uputs("OK BOOT\r\n"); delay_ms(20);
    run = 0; gen_stop(); outputs_idle();
#ifndef SIM
    *(volatile uint32_t *)0x200000C0u = 0xB007B007u;
    REG(0xE000ED0Cu) = 0x05FA0004u;                                           /* reinicio por software */
    for (;;) {}
#endif
    return;
  }
  if (is_word(l, "SAVE")) { cfg_save(); uputs("OK SAVE\r\n"); return; }
  if (is_word(l, "CFG")) { uputs("CFG lang="); udec(lang); uputs(" auto="); udec(autorun); uputs(" cal="); sdec(cal_ppm); uputs(" view="); udec(view);
    uputs(" tdiv="); udec(tdiv_ms); uputs(" inv="); uhex(inv, 2); uputs(" vrb="); udec(vrb);
    uputs(" igf="); udec(igf_cyl); uputs(","); udec(igf_ph); uputs(","); udec(igf_w); uputs(","); udec(igf_inv); uputs("\r\n"); return; }
  /* IGF [cilindros 0|2-8] [fase 0-719] [ancho 1-180] [inv 0|1]: IGF simulado en CH3 (0 = apagado) */
  if (is_word(l, "IGF")) {
    const char *a = skip(l);
    if (*a) {
      uint32_t c = num(a, 10), ph = igf_ph, w = igf_w, iv = igf_inv; const char *b = skip(a);
      if (*b) { ph = num(b, 10); b = skip(b); if (*b) { w = num(b, 10); b = skip(b); if (*b) iv = num(b, 10) & 1u; } }
      if ((c != 0 && (c < 2u || c > 8u)) || ph > 719u || w < 1u || w > 180u) { uputs("ERR IGF\r\n"); return; }
      igf_cyl = (uint8_t)c; igf_ph = (uint16_t)ph; igf_w = (uint8_t)w; igf_inv = (uint8_t)iv;
      igf_build(); ax_igf_wins(); igf_lock = 0xFF; igf_guard(); cfg3_save();
    }
    uputs("IGF cyl="); udec(igf_cyl); uputs(" ph="); udec(igf_ph); uputs(" w="); udec(igf_w); uputs(" inv="); udec(igf_inv);
    uputs(" on="); udec(igf_on); uputs(" lock="); udec(igf_lock); uputs(" mv="); udec(hall_mv); uputs("\r\n"); return;
  }
  /* AUX [3|6 modo p q]: señal auxiliar. 0 apagada, 1 VSS (km/h, pulsos/km), 2 frecuencia (Hz×10, % en alto), 3 flex (% etanol, °C), 4 nivel (0|1) */
  if (is_word(l, "AUX")) {
    const char *a = skip(l);
    if (*a) {
      uint32_t c = num(a, 10); int k = c == 6u; a = skip(a); uint32_t m = num(a, 10); const char *b = skip(a);
      if ((c != 3u && c != 6u) || !*a || m >= AX_N) { uputs("ERR AUX\r\n"); return; }
      int32_t p = ax_p[k][m], q = ax_q[k][m]; if (*b) { p = snum(b); b = skip(b); if (*b) q = snum(b); }
      if (!ax_valid(m, p, q)) { uputs("ERR AUX fuera de rango\r\n"); return; }
      ax_p[k][m] = p; ax_q[k][m] = q; if (ax_mode[k] != m) ax_set(k, (uint8_t)m); else ax_touch();
    }
    uputs("AUX"); for (int k = 0; k < 2; k++) { uputs(k ? " 6," : " 3,"); ax_put(k); }
    uputs("\r\n"); return;
  }
  /* IO <pata> 0|1|Z|U|D|? : diagnóstico de patas libres o de función desconocida (PB1, PB8, PB9, PA0…).
     Nunca toca botones, USB, SWD, canales, pantalla ni EEPROM. */
  if (is_word(l, "IO")) {
    const char *a = skip(l); uint32_t port = a[1] == 'A' ? GA : a[1] == 'B' ? GB : a[1] == 'F' ? GF : 0, n = 99;
    if (a[0] == 'P' && port) { n = 0; const char *q = a + 2; while (*q >= '0' && *q <= '9') { n = n * 10u + (uint32_t)(*q - '0'); q++; } }
    static const uint8_t OKA[] = {1, 2, 11, 12, 15, 99}, OKB[] = {1, 8, 9, 10, 11}, OKF[] = {0, 1};
    const uint8_t *ok = port == GA ? OKA : port == GB ? OKB : OKF; int nk = port == GA ? 6 : port == GB ? 5 : 2, good = 0;
    for (int k = 0; port && k < nk; k++) if (ok[k] == n) good = 1;
    if (!good) { uputs("ERR IO pata no permitida\r\n"); return; }
    if (port == GB && ((PARTMASK >> n) & 1u) && (vrb || (ax_pins(ax_own) >> n) & 1u)) { uputs("ERR IO es la mitad negativa de una salida VR (desmarque ±12 V para probarla)\r\n"); return; }
    const char *m = skip(a);
    if (*m == '1') { pmode(port, n, 1, 0, 0); pset(port, n, 1); }
    else if (*m == '0') { pmode(port, n, 1, 0, 0); pset(port, n, 0); }
    else if (*m == 'Z') pmode(port, n, 0, 0, 0);
    else if (*m == 'U') pmode(port, n, 0, 1, 0);
    else if (*m == 'D') pmode(port, n, 0, 2, 0);
    uputs("OK IO "); uputc(a[0]); uputc(a[1]); udec(n); uputs(" lee="); uputc(pget(port, n) ? '1' : '0'); uputs("\r\n"); return;
  }
  if (is_word(l, "HALL")) { hall_read(); uputs("HALL mv="); udec(hall_mv); uputs(" pata="); udec(hall_pin); uputs(" k="); udec(hk); uputs(adc_ok ? "\r\n" : " sin ADC\r\n"); return; }
  if (is_word(l, "HALLCAL")) {                   /* HALLCAL <mV medidos con el multímetro en la salida Hall> */
    uint32_t real = num(skip(l), 10); hall_read();
    if (real < 500u || real > 30000u || hall_pin < 50u) { uputs("ERR HALLCAL\r\n"); return; }
    hk = udivmod(real * 1000u, hall_pin).q; cfg2_save(); hall_read();
    uputs("OK HALLCAL k="); udec(hk); uputs("\r\n"); return;
  }
  if (is_word(l, "VRB")) { vrb = (uint8_t)(num(skip(l), 10) & 1u); rebuild_lut(); if (!gen_on) outputs_idle(); uputs(vrb ? "OK VRB 1\r\n" : "OK VRB 0\r\n"); return; }
  if (is_word(l, "LANG")) { lang = (uint8_t)(num(skip(l), 10) & 1u); if (scr != S_SPLASH) ui_enter(scr); uputs("OK LANG\r\n"); return; }
  if (is_word(l, "AUTORUN")) { autorun = (uint8_t)(num(skip(l), 10) & 1u); uputs("OK AUTORUN\r\n"); return; }
  if (is_word(l, "TDIV")) { uint32_t t = num(skip(l), 10); if (t < 1 || t > 200) { uputs("ERR TDIV\r\n"); return; } tdiv_ms = t; uputs("OK TDIV\r\n"); return; }
  if (is_word(l, "CYCLE")) { uint32_t c = num(skip(l), 10); if (c != 360 && c != 720) { uputs("ERR CYCLE\r\n"); return; } cycle = (uint16_t)c; pid++; set_rate(cur16); wheel_detect(); igf_build(); uputs("OK CYCLE\r\n"); return; }
  if (is_word(l, "INV")) { inv = (uint8_t)(num(skip(l), 16) & 0x3F); rebuild_lut(); if (!gen_on) outputs_idle(); uputs("OK INV "); uhex(inv, 2); uputs("\r\n"); return; }
  if (is_word(l, "CAL")) { int32_t c = snum(skip(l)); if (c < -50000 || c > 50000) { uputs("ERR CAL\r\n"); return; } cal_ppm = c; set_rate(cur16); uputs("OK CAL "); sdec(c); uputs("\r\n"); return; }
  if (is_word(l, "I2C")) {
    i2c_init(); i2c_start(); int ack = i2c_write(0xA0); i2c_stop();
    uputs(ack ? "OK I2C SDA=PF7 SCL=PF6 ADDR=50\r\n" : "ERR I2C no encontrada\r\n"); return;
  }
  if (is_word(l, "E")) {
    const char *s = skip(l); uint32_t a = num(s, 16), n = num(skip(s), 10);
    if (n < 1 || n > 256 || a > 0xFFFF) { uputs("ERR E\r\n"); return; }
    if (!ee_read(a, wbuf, n)) { uputs("ERR EEPROM no responde\r\n"); return; }
    uputs("E "); uhex(a, 4); uputc(':'); for (uint32_t i = 0; i < n; i++) uhex(wbuf[i], 2); uputs("\r\n"); return;
  }
  if (is_word(l, "DUMP")) {
    uint32_t crc = 0xFFFFFFFFu;
    for (uint32_t a = 0; a < 0x10000u; a += 32) {
      if (!ee_read(a, wbuf, 32)) { uputs("ERR EEPROM en "); uhex(a, 4); uputs("\r\n"); return; }
      uhex(a, 4); uputc(':');
      for (int i = 0; i < 32; i++) { uhex(wbuf[i], 2); crc = crc32_upd(crc, wbuf[i]); }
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
      lcd_hw = (lcd_mosi_port == GB && lcd_mosi_n == 15);                         /* SPI2 solo si SDA está en PB15 */
    } else if (is_word(s, "ROT")) lcd_rot = (uint8_t)(num(skip(s), 10) & 3u);
    else if (is_word(s, "BGR")) lcd_bgr = (uint8_t)(num(skip(s), 10) & 1u);
    else if (is_word(s, "INV")) lcd_inv = (uint8_t)(num(skip(s), 10) & 1u);
    else if (is_word(s, "OFS")) { const char *t = skip(s); lcd_ox = (uint8_t)num(t, 10); lcd_oy = (uint8_t)num(skip(t), 10); }
    else { uputs("ERR LCD\r\n"); return; }
    lcd_init(); ui_enter(scr == S_SPLASH ? S_MAIN : scr); ui_update();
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
  REG(RCC + 0x18) |= (1u << 17);                                             /* TIM16 */
  REG(RCC + 0x1C) |= (1u << 1) | (1u << 8);                                  /* TIM3, TIM14 */
  /* salidas de canal en reposo lo antes posible */
  rebuild_lut();
  for (int ch = 0; ch < 6; ch++) pmode(GB, CHPIN[ch], 1, 0, 0);
  outputs_idle();
  /* pantalla primero: el logo aparece en cuanto el controlador despierta */
  lcd_init();
  splash();
  uint32_t t_splash = ms;
  /* USART1: PA9 TX, PA10 RX */
  REG(GA + AFRH) = (REG(GA + AFRH) & ~(0xFFu << 4)) | (0x11u << 4);
  REG(GA + MODER) = (REG(GA + MODER) & ~(0xFu << 18)) | (0xAu << 18);
  REG(GA + PUPDR) = (REG(GA + PUPDR) & ~(3u << 20)) | (1u << 20);
  REG(USART1 + 0x0C) = 417u;
  REG(USART1 + 0x00) = (1u << 5) | (1u << 3) | (1u << 2) | 1u;               /* RXNEIE TE RE UE */
  REG(NVIC_IPR + 4u * 4u) = (REG(NVIC_IPR + 16u) & ~0xFFu) | 0x00u;          /* TIM3 (IRQ16): prioridad máxima */
  REG(NVIC_IPR + 24u) = (REG(NVIC_IPR + 24u) & 0x00FFFFFFu) | (0x40u << 24);  /* USART1 (IRQ27) */
  REG(NVIC_IPR + 16u) = (REG(NVIC_IPR + 16u) & 0x00FFFFFFu) | (0x40u << 24);  /* TIM14 (IRQ19) y TIM16 (IRQ21): debajo de TIM3 */
  REG(NVIC_IPR + 20u) = (REG(NVIC_IPR + 20u) & 0xFFFF00FFu) | (0x40u << 8);
  REG(NVIC_ISER) = (1u << IRQ_TIM3) | (1u << IRQ_USART1);
  /* botones */
  for (uint32_t n = 3; n <= 7; n++) pmode(GA, n, 0, 1, 0);
  pmode(GB, 0, 0, 1, 0);
  uputs("\r\n" VERSION "\r\n");
  i2c_init();
  cfg_load(); cfg2_load(); cfg3_load(); cfg4_load();
  adc_init(); hall_read(); igf_guard();
  rebuild_lut(); outputs_idle();                 /* polaridad y salida VR guardadas */
  scan_slots();
  splash_progress(1, 1);
  { uint8_t last = 0; ee_read(0xFF80u, &last, 1);
    int s = is_used(cfg_last_slot) ? cfg_last_slot : is_used(last) ? last : next_slot(0, 1);
    if (!s || !load_slot(s)) { static const uint8_t sq[2] = {0x3F, 0x00}; load_pattern(sq, 2, 360); } }
  run = autorun;
  set_mode_fijo(set_rpm);
  if (!run) { gen_stop(); outputs_idle(); }
  while (ms - t_splash < 1300u) {}
  ui_enter(S_MAIN); ui_update();
  uint32_t t10 = ms, tui = ms, twv = ms, tcfg = ms, thv = ms; uint32_t llen = 0; int ldrop = 0;
  for (;;) {
    int c; SIM_IDLE();
    while ((c = ugetc()) >= 0) {
      if (c == '\r' || c == '\n') { if (ldrop) { ldrop = 0; uputs("ERR largo\r\n"); } else if (llen) { line[llen] = 0; handle(line); } llen = 0; }
      else if (ldrop) continue;                                /* renglón demasiado largo: se descarta entero, la cola no es una orden */
      else if (llen < sizeof(line) - 1) line[llen++] = (char)c;
      else ldrop = 1;
    }
    if (ms - t10 >= 10u) { t10 += 10u; mode_tick(); btn_tick(); ax_tick(); }
    if (ms - tui >= 100u) { tui = ms; ui_update(); }
    if (ms - twv >= 40u) { twv = ms; strips_draw(); }
    if (ms - thv >= 250u) { thv = ms; hall_read(); igf_guard(); }
    if (ms - tcfg >= 5000u) { tcfg = ms; if (dirty_cfg && scr == S_MAIN) { cfg_save(); dirty_cfg = 0; } }   /* recuerda el último patrón */
  }
}

/* ---------------- tabla de vectores ---------------- */
extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
void Reset_Handler(void) {
#ifndef SIM
  /* el M0 no tiene VTOR: se copia la tabla de vectores al inicio de la RAM y se mapea la RAM en 0x0 */
  { extern void (*const vectors[48])(void); const uint32_t *v = (const uint32_t *)vectors; uint32_t *r = (uint32_t *)0x20000000u;
    for (int i = 0; i < 48; i++) r[i] = v[i];
    REG(RCC + 0x18) |= 1u;                                                    /* SYSCFG */
    REG(0x40010000u) = (REG(0x40010000u) & ~3u) | 3u; }                       /* MEM_MODE = SRAM */
#endif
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
  TIM3_IRQHandler, Default_Handler, 0, TIM14_IRQHandler, Default_Handler, TIM16_IRQHandler, Default_Handler, Default_Handler,
  Default_Handler, Default_Handler, Default_Handler, USART1_IRQHandler, Default_Handler, 0, 0, 0,
};
#endif
