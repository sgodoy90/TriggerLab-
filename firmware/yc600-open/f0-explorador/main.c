/*
 * YC600 Open – F0 "Explorador"
 * Firmware de diagnóstico para la placa del YC600 (STM32F030C8T6).
 *
 *  - Habla con YC600 Studio por el USB del equipo (CH340N → USART1 PA9/PA10, 115200 8N1).
 *  - Encuentra sola la EEPROM AT24C512 (I²C por software) y la respalda completa.
 *  - Clasifica todas las patas (libre / alto externo / bajo externo).
 *  - Mueve una pata, recorre las patas libres una por una y vigila botones.
 *
 * No toca: PA9/PA10 (USB serie) ni PA13/PA14 (SWD, para poder volver a grabar siempre).
 * Nunca activa la protección de lectura.
 *
 * Protocolo de texto (una orden por línea, respuestas terminadas en \r\n):
 *   ?                  identificación
 *   SCAN               clasifica todas las patas
 *   I2C [sda scl]      busca y valida la EEPROM (prueba pares de patas, o las indicadas)
 *   E <dir> <n>        lee n bytes (1–256) de la EEPROM desde dir (hex)
 *   DUMP               vuelca los 64 KB de la EEPROM (líneas "AAAA:hex…", luego "END <crc32>")
 *   P <pata> <modo>    modo: 0 = salida baja, 1 = salida alta, Z = entrada, U = entrada con pull-up
 *   T <pata> <hz>      onda cuadrada continua en la pata (1–500 Hz) hasta otra orden
 *   WALK [ms]          recorre las patas: cada una oscila 5 Hz durante ms (por defecto 3000);
 *                      las que tienen resistencia externa se manejan con cuidado y las firmes se saltan
 *   MON                informa cambios en todas las patas (con pull-up) hasta recibir cualquier byte
 *   STOP               detiene T/WALK y deja todas las patas como entradas
 * Licencia: GPL-3.0 (ver LICENSE en la raíz del repositorio).
 */
#include <stdint.h>

#ifndef REG
#define REG(a) (*(volatile uint32_t *)(a))
#endif
#define RCC 0x40021000u
#define FLASHR 0x40022000u
#define USART1 0x40013800u
#define SYST 0xE000E010u
static const uint32_t PORT_BASE[4] = {0x48000000u, 0x48000400u, 0x48000800u, 0x48001400u}; /* A B C F */
static const char PORT_CH[4] = {'A', 'B', 'C', 'F'};
#define MODER 0x00u
#define OTYPER 0x04u
#define OSPEEDR 0x08u
#define PUPDR 0x0Cu
#define IDR 0x10u
#define ODR 0x14u
#define BSRR 0x18u
#define AFRH 0x24u

/* ---- patas disponibles en el LQFP48 (puerto<<4 | número) ---- */
static const uint8_t PINS[] = {
  0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x0B, 0x0C, 0x0F,             /* PA (sin 9,10,13,14) */
  0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1A, 0x1B, 0x1C, 0x1D, 0x1E, 0x1F, /* PB */
  0x2D, 0x2E, 0x2F,                                                                    /* PC13-15 */
  0x30, 0x31, 0x36, 0x37,                                                              /* PF0 PF1 PF6 PF7 */
};
#define NPINS (sizeof(PINS))
static const uint8_t LQFP[] = { /* número de pata física, mismo orden que PINS */
  10, 11, 12, 13, 14, 15, 16, 17, 29, 32, 33, 38,
  18, 19, 20, 39, 40, 41, 42, 43, 45, 46, 21, 22, 25, 26, 27, 28,
  2, 3, 4,
  5, 6, 35, 36,
};

static volatile uint32_t ms;
void SysTick_Handler(void) { ms++; }
static void delay_ms(uint32_t d) { uint32_t t = ms; while (ms - t < d) {} }
static void delay_us(uint32_t us) { for (volatile uint32_t i = 0; i < us * 8u; i++) {} }

/* ---------------- GPIO ---------------- */
static uint32_t pbase(uint8_t p) { return PORT_BASE[p >> 4]; }
static void pin_mode(uint8_t p, uint32_t mode, uint32_t pull, uint32_t od) {
  uint32_t b = pbase(p), n = p & 15u;
  REG(b + PUPDR) = (REG(b + PUPDR) & ~(3u << (2 * n))) | (pull << (2 * n));
  REG(b + OTYPER) = (REG(b + OTYPER) & ~(1u << n)) | (od << n);
  REG(b + MODER) = (REG(b + MODER) & ~(3u << (2 * n))) | (mode << (2 * n));
}
static void pin_set(uint8_t p, int v) { REG(pbase(p) + BSRR) = v ? (1u << (p & 15u)) : (1u << ((p & 15u) + 16)); }
static int pin_get(uint8_t p) { return (int)((REG(pbase(p) + IDR) >> (p & 15u)) & 1u); }
/* EEPROM del YC600 (medido con continuidad): SDA = PF7 (pata 36), SCL = PF6 (pata 35), sin resistencias
   externas: se usan las pull-up internas. Nunca se mueven en el recorrido. */
#define EE_SDA 0x37u
#define EE_SCL 0x36u
static int drivable(uint8_t p) { (void)p; return 1; }
static void all_inputs(void) { for (unsigned i = 0; i < NPINS; i++) pin_mode(PINS[i], 0, 0, 0); }

/* ---------------- USART1 ---------------- */
static void uputc(char c) { while (!(REG(USART1 + 0x1C) & (1u << 7))) {} REG(USART1 + 0x28) = (uint8_t)c; }
static void uputs(const char *s) { while (*s) uputc(*s++); }
static void uhex(uint32_t v, int digits) { for (int i = digits - 1; i >= 0; i--) uputc("0123456789ABCDEF"[(v >> (4 * i)) & 15u]); }
static void udec(uint32_t v) { char b[11]; int i = 0; do { b[i++] = (char)('0' + v % 10); v /= 10; } while (v); while (i) uputc(b[--i]); }
static int urx_ready(void) {
  uint32_t isr = REG(USART1 + 0x1C);
  if (isr & (1u << 3)) REG(USART1 + 0x20) = (1u << 3); /* borrar overrun */
  return (int)((isr >> 5) & 1u);
}
static char ugetc(void) { return (char)REG(USART1 + 0x24); }
static void pin_name(uint8_t p) { uputc('P'); uputc(PORT_CH[p >> 4]); udec(p & 15u); }

/* ---------------- I²C por software (drenador abierto) ---------------- */
static uint8_t SDA = 0xFF, SCL = 0xFF;
static void i2c_line(uint8_t p, int v) { pin_set(p, v); }
static void i2c_init_pins(void) { pin_set(SDA, 1); pin_set(SCL, 1); pin_mode(SDA, 1, 1, 1); pin_mode(SCL, 1, 1, 1); }
static void i2c_start(void) { i2c_line(SDA, 1); i2c_line(SCL, 1); delay_us(10); i2c_line(SDA, 0); delay_us(10); i2c_line(SCL, 0); delay_us(10); }
static void i2c_stop(void) { i2c_line(SDA, 0); delay_us(10); i2c_line(SCL, 1); delay_us(10); i2c_line(SDA, 1); delay_us(10); }
static int i2c_write(uint8_t b) {
  for (int i = 7; i >= 0; i--) { i2c_line(SDA, (b >> i) & 1); delay_us(5); i2c_line(SCL, 1); delay_us(8); i2c_line(SCL, 0); delay_us(3); }
  i2c_line(SDA, 1); delay_us(5); i2c_line(SCL, 1); delay_us(8);
  int ack = !pin_get(SDA);
  i2c_line(SCL, 0); delay_us(3);
  return ack;
}
static uint8_t i2c_read(int ack) {
  uint8_t b = 0;
  i2c_line(SDA, 1);
  for (int i = 0; i < 8; i++) { delay_us(5); i2c_line(SCL, 1); delay_us(8); b = (uint8_t)((b << 1) | pin_get(SDA)); i2c_line(SCL, 0); delay_us(3); }
  i2c_line(SDA, ack ? 0 : 1); delay_us(5); i2c_line(SCL, 1); delay_us(8); i2c_line(SCL, 0); i2c_line(SDA, 1); delay_us(3);
  return b;
}
static uint8_t EEADDR = 0x50;
static int ee_read(uint32_t addr, uint8_t *buf, uint32_t n) {
  i2c_start();
  if (!i2c_write((uint8_t)(EEADDR << 1))) { i2c_stop(); return 0; }
  i2c_write((uint8_t)(addr >> 8)); i2c_write((uint8_t)addr);
  i2c_start();
  if (!i2c_write((uint8_t)((EEADDR << 1) | 1))) { i2c_stop(); return 0; }
  for (uint32_t i = 0; i < n; i++) buf[i] = i2c_read(i + 1 < n);
  i2c_stop();
  return 1;
}

/* ---------------- clasificación de patas ---------------- */
static uint8_t cls[NPINS]; /* 0 libre, 1 alto externo, 2 bajo externo, 3 raro */
static void scan(int print) {
  for (unsigned i = 0; i < NPINS; i++) {
    uint8_t p = PINS[i];
    pin_mode(p, 0, 1, 0); delay_ms(2); int up = pin_get(p);
    pin_mode(p, 0, 2, 0); delay_ms(2); int dn = pin_get(p);
    pin_mode(p, 0, 0, 0);
    cls[i] = (up && !dn) ? 0 : (up && dn) ? 1 : (!up && !dn) ? 2 : 3;
    if (print) {
      pin_name(p); uputc(' '); udec(LQFP[i]); uputc(' ');
      uputs(cls[i] == 0 ? "libre" : cls[i] == 1 ? "alto" : cls[i] == 2 ? "bajo" : "raro"); uputs("\r\n");
    }
  }
}

static int i2c_probe(uint8_t ad) { i2c_start(); int ack = i2c_write((uint8_t)(ad << 1)); i2c_stop(); return ack; }
/* Valida un par SDA/SCL: ambas líneas altas en reposo, una dirección inexistente NO responde,
   y dos lecturas seguidas devuelven lo mismo. Devuelve la dirección (0x50–0x57) o 0. */
static int i2c_check(uint8_t sda, uint8_t scl, int report) {
  SDA = sda; SCL = scl; i2c_init_pins(); delay_us(20);
  int ok = 0; uint8_t ad = 0; uint8_t a1[16], a2[16];
  if (!pin_get(SDA) || !pin_get(SCL)) { if (report) uputs("I2C reposo bajo\r\n"); goto fin; }
  for (uint8_t a = 0x50; a <= 0x57 && !ad; a++) if (i2c_probe(a)) ad = a;
  if (!ad) { if (report) uputs("I2C sin respuesta\r\n"); goto fin; }
  if (i2c_probe(0x0C) || i2c_probe(0x31)) { if (report) uputs("I2C responde a todo (falso)\r\n"); goto fin; }
  EEADDR = ad;
  if (!ee_read(0, a1, 16) || !ee_read(0, a2, 16)) { if (report) uputs("I2C lectura falla\r\n"); goto fin; }
  for (int i = 0; i < 16; i++) if (a1[i] != a2[i]) { if (report) uputs("I2C lecturas distintas\r\n"); goto fin; }
  ok = ad;
fin:
  if (!ok) { pin_mode(SDA, 0, 0, 0); pin_mode(SCL, 0, 0, 0); SDA = SCL = 0xFF; }
  return ok;
}
static int find_eeprom(void) {
  if (i2c_check(EE_SDA, EE_SCL, 0)) return 1;   /* primero, las patas medidas en la placa */
  scan(0);
  for (unsigned a = 0; a < NPINS; a++) {
    if (cls[a] != 1 || !drivable(PINS[a])) continue;  /* las líneas I²C tienen resistencias a 3,3 V: leen alto */
    for (unsigned b = 0; b < NPINS; b++) {
      if (b == a || cls[b] != 1 || !drivable(PINS[b])) continue;
      if (i2c_check(PINS[a], PINS[b], 0)) return 1;
    }
  }
  SDA = SCL = 0xFF;
  return 0;
}

static uint32_t crc32_upd(uint32_t c, uint8_t b) {
  c ^= b;
  for (int k = 0; k < 8; k++) c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u)));
  return c;
}

/* ---------------- intérprete de órdenes ---------------- */
static char line[64];
static unsigned llen;
static int parse_pin(const char *s, uint8_t *out) {
  if ((s[0] != 'P' && s[0] != 'p') || !s[1]) return 0;
  char pc = (char)(s[1] & ~0x20); int port = pc == 'A' ? 0 : pc == 'B' ? 1 : pc == 'C' ? 2 : pc == 'F' ? 3 : -1;
  if (port < 0 || s[2] < '0' || s[2] > '9') return 0;
  int n = s[2] - '0'; if (s[3] >= '0' && s[3] <= '9') n = n * 10 + (s[3] - '0');
  uint8_t p = (uint8_t)((port << 4) | n);
  for (unsigned i = 0; i < NPINS; i++) if (PINS[i] == p) { *out = p; return 1; }
  return 0;
}
static const char *skip(const char *s) { while (*s && *s != ' ') s++; while (*s == ' ') s++; return s; }
static uint32_t num(const char *s, int base) {
  uint32_t v = 0;
  for (;; s++) {
    int d = (*s >= '0' && *s <= '9') ? *s - '0' : (base == 16 && (*s | 0x20) >= 'a' && (*s | 0x20) <= 'f') ? (*s | 0x20) - 'a' + 10 : -1;
    if (d < 0) return v;
    v = v * (uint32_t)base + (uint32_t)d;
  }
}
static int starts(const char *s, const char *w) { while (*w) if ((*s++ & ~0x20) != (*w++ & ~0x20)) return 0; return *s == 0 || *s == ' '; }

static uint8_t tpin = 0xFF; static uint32_t thalf = 0, tlast = 0; static int tstate = 0;
static int walk_on = 0; static unsigned walk_i = 0; static uint32_t walk_ms = 3000, walk_t0 = 0;
static int mon_on = 0; static uint8_t mon_prev[NPINS];

static void stop_all(void) { tpin = 0xFF; walk_on = 0; mon_on = 0; all_inputs(); if (SDA != 0xFF) { pin_mode(SDA, 1, 1, 1); pin_mode(SCL, 1, 1, 1); } }

/* Recorrido: libre → empuje-tirón; alto externo → solo tira a masa (drenador abierto);
   bajo externo → empuje-tirón tras comprobar que no está unida a masa; raro → se salta.
   Antes de cada pata se prueba 1 µs que la línea obedece; si no, se salta como "fuerte". */
static void walk_next(void) {
  if (tpin != 0xFF) pin_mode(tpin, 0, 0, 0);
  tpin = 0xFF;
  while (walk_i < NPINS) {
    unsigned i = walk_i++; uint8_t p = PINS[i], c = cls[i];
    if (p == EE_SDA || p == EE_SCL || p == SDA || p == SCL || c == 3) continue;
    int ok;
    if (c == 1) { pin_set(p, 0); pin_mode(p, 1, 0, 1); delay_us(1); ok = !pin_get(p); }
    else if (c == 2) { pin_set(p, 1); pin_mode(p, 1, 0, 0); delay_us(1); ok = pin_get(p); }
    else { pin_set(p, 0); pin_mode(p, 1, 0, 0); ok = 1; }
    if (!ok) { pin_mode(p, 0, 0, 0); uputs("SALTA "); pin_name(p); uputc(' '); udec(LQFP[i]); uputs(" fuerte\r\n"); continue; }
    tpin = p; thalf = 100; tstate = 0; pin_set(p, 0); tlast = ms; walk_t0 = ms;
    uputs("WALK "); pin_name(p); uputc(' '); udec(LQFP[i]); uputc(' ');
    uputs(c == 0 ? "libre" : c == 1 ? "alto" : "bajo"); uputs("\r\n");
    return;
  }
  walk_on = 0; uputs("WALK FIN\r\n");
}

static void handle(char *l) {
  if (starts(l, "?")) { uputs("YC600-OPEN F0 EXPLORADOR 0.3 STM32F030C8\r\n"); return; }
  if (starts(l, "STOP")) { stop_all(); uputs("OK STOP\r\n"); return; }
  if (starts(l, "SCAN")) { stop_all(); uputs("SCAN\r\n"); scan(1); all_inputs(); uputs("OK SCAN\r\n"); return; }
  if (starts(l, "I2C")) {
    stop_all();
    const char *s = skip(l); uint8_t a, b;
    if (*s) {
      if (!parse_pin(s, &a) || !parse_pin(skip(s), &b) || !drivable(a) || !drivable(b)) { uputs("ERR I2C <sda> <scl>\r\n"); return; }
      if (i2c_check(a, b, 1)) { uputs("OK I2C SDA="); pin_name(SDA); uputs(" SCL="); pin_name(SCL); uputs(" ADDR="); uhex(EEADDR, 2); uputs("\r\n"); }
      else uputs("ERR I2C no valida en esas patas\r\n");
      return;
    }
    if (find_eeprom()) { uputs("OK I2C SDA="); pin_name(SDA); uputs(" SCL="); pin_name(SCL); uputs(" ADDR="); uhex(EEADDR, 2); uputs("\r\n"); }
    else { all_inputs(); uputs("ERR I2C no encontrada\r\n"); }
    return;
  }
  if (starts(l, "E")) {
    if (SDA == 0xFF) { uputs("ERR I2C primero\r\n"); return; }
    const char *s = skip(l); uint32_t a = num(s, 16); uint32_t n = num(skip(s), 10);
    if (n < 1 || n > 256 || a > 0xFFFF) { uputs("ERR E\r\n"); return; }
    static uint8_t buf[256];
    if (!ee_read(a, buf, n)) { uputs("ERR EEPROM no responde\r\n"); return; }
    uputs("E "); uhex(a, 4); uputc(':'); for (uint32_t i = 0; i < n; i++) uhex(buf[i], 2); uputs("\r\n");
    return;
  }
  if (starts(l, "DUMP")) {
    if (SDA == 0xFF && !find_eeprom()) { uputs("ERR I2C no encontrada\r\n"); return; }
    static uint8_t buf[32];
    uint32_t crc = 0xFFFFFFFFu;
    for (uint32_t a = 0; a < 0x10000u; a += 32) {
      if (!ee_read(a, buf, 32)) { uputs("ERR EEPROM en "); uhex(a, 4); uputs("\r\n"); return; }
      uhex(a, 4); uputc(':');
      for (int i = 0; i < 32; i++) { uhex(buf[i], 2); crc = crc32_upd(crc, buf[i]); }
      uputs("\r\n");
      if (urx_ready() && ugetc() == 0x1B) { uputs("ERR cancelado\r\n"); return; }
    }
    uputs("END "); uhex(~crc, 8); uputs("\r\n");
    return;
  }
  if (starts(l, "P")) {
    uint8_t p; const char *s = skip(l);
    if (!parse_pin(s, &p)) { uputs("ERR pata\r\n"); return; }
    char m = *skip(s);
    if ((m == '0' || m == '1') && !drivable(p)) { uputs("ERR pata de alimentacion (solo lectura)\r\n"); return; }
    if (p == tpin) tpin = 0xFF;
    if (m == '0' || m == '1') { pin_set(p, m == '1'); pin_mode(p, 1, 0, 0); }
    else if ((m | 0x20) == 'u') pin_mode(p, 0, 1, 0);
    else if ((m | 0x20) == 'z') pin_mode(p, 0, 0, 0);
    else { uputs("ERR modo\r\n"); return; }
    uputs("OK P "); pin_name(p); uputc(' '); uputc(m); uputs(" lee="); uputc((char)('0' + pin_get(p))); uputs("\r\n");
    return;
  }
  if (starts(l, "T")) {
    uint8_t p; const char *s = skip(l);
    if (!parse_pin(s, &p)) { uputs("ERR pata\r\n"); return; }
    if (!drivable(p)) { uputs("ERR pata de alimentacion (solo lectura)\r\n"); return; }
    uint32_t hz = num(skip(s), 10); if (hz < 1) hz = 1; if (hz > 500) hz = 500;
    if (tpin != 0xFF && tpin != p) pin_mode(tpin, 0, 0, 0);
    tpin = p; thalf = 500u / hz; if (!thalf) thalf = 1; tstate = 0; tlast = ms; walk_on = 0;
    pin_mode(p, 1, 0, 0);
    uputs("OK T "); pin_name(p); uputc(' '); udec(hz); uputs("\r\n");
    return;
  }
  if (starts(l, "WALK")) {
    stop_all(); scan(0);
    uint32_t w = num(skip(l), 10); walk_ms = (w >= 500 && w <= 60000) ? w : 3000;
    walk_on = 1; walk_i = 0; walk_next();
    return;
  }
  if (starts(l, "MON")) {
    stop_all();
    for (unsigned i = 0; i < NPINS; i++) { pin_mode(PINS[i], 0, 1, 0); }
    delay_ms(5);
    for (unsigned i = 0; i < NPINS; i++) mon_prev[i] = (uint8_t)pin_get(PINS[i]);
    mon_on = 1; uputs("OK MON (envíe cualquier tecla para salir)\r\n");
    return;
  }
  uputs("ERR orden\r\n");
}

/* ---------------- arranque ---------------- */
static void clock_48mhz(void) {
  REG(FLASHR + 0x00) = (1u << 4) | 1u;                    /* prefetch + 1 espera */
  REG(RCC + 0x04) = (REG(RCC + 0x04) & ~(0xFu << 18) & ~(1u << 16)) | (10u << 18); /* HSI/2 × 12 */
  REG(RCC + 0x00) |= (1u << 24);
  while (!(REG(RCC + 0x00) & (1u << 25))) {}
  REG(RCC + 0x04) = (REG(RCC + 0x04) & ~3u) | 2u;
  while (((REG(RCC + 0x04) >> 2) & 3u) != 2u) {}
}

int main(void) {
  clock_48mhz();
  REG(SYST + 0x04) = 48000u - 1u; REG(SYST + 0x08) = 0; REG(SYST + 0x00) = 7u; /* 1 ms */
  REG(RCC + 0x14) |= (1u << 17) | (1u << 18) | (1u << 19) | (1u << 22);         /* GPIO A B C F */
  REG(RCC + 0x18) |= (1u << 14);                                                /* USART1 */
  /* PA9 TX, PA10 RX en función alternativa 1 */
  REG(PORT_BASE[0] + AFRH) = (REG(PORT_BASE[0] + AFRH) & ~(0xFFu << 4)) | (0x11u << 4);
  REG(PORT_BASE[0] + MODER) = (REG(PORT_BASE[0] + MODER) & ~(0xFu << 18)) | (0xAu << 18);
  REG(PORT_BASE[0] + PUPDR) = (REG(PORT_BASE[0] + PUPDR) & ~(3u << 20)) | (1u << 20); /* RX con pull-up */
  REG(USART1 + 0x0C) = 417u;                                                    /* 48 MHz / 115200 */
  REG(USART1 + 0x00) = (1u << 3) | (1u << 2) | 1u;
  all_inputs();
  delay_ms(50);
  uputs("\r\nYC600-OPEN F0 EXPLORADOR 0.3 STM32F030C8\r\n");

  for (;;) {
    if (urx_ready()) {
      char c = ugetc();
      if (mon_on) { mon_on = 0; all_inputs(); uputs("OK MON FIN\r\n"); continue; }
      if (c == '\r' || c == '\n') { if (llen) { line[llen] = 0; handle(line); llen = 0; } }
      else if (llen < sizeof(line) - 1) line[llen++] = c;
      else llen = 0;
    }
    if (tpin != 0xFF && ms - tlast >= thalf) { tlast = ms; tstate ^= 1; pin_set(tpin, tstate); }
    if (walk_on && ms - walk_t0 >= walk_ms) walk_next();
    if (mon_on) {
      for (unsigned i = 0; i < NPINS; i++) {
        uint8_t v = (uint8_t)pin_get(PINS[i]);
        if (v != mon_prev[i]) { mon_prev[i] = v; uputs("MON "); pin_name(PINS[i]); uputc(' '); udec(LQFP[i]); uputc(' '); uputc((char)('0' + v)); uputs("\r\n"); }
      }
      delay_ms(5);
    }
  }
}

/* ---------------- división sin hardware (Cortex-M0 no divide) ---------------- */
static uint32_t udivmod(uint32_t n, uint32_t d, uint32_t *rem) {
  uint32_t q = 0, r = 0;
  if (!d) { *rem = 0; return 0xFFFFFFFFu; }
  for (int i = 31; i >= 0; i--) { r = (r << 1) | ((n >> i) & 1u); if (r >= d) { r -= d; q |= 1u << i; } }
  *rem = r; return q;
}
uint32_t __aeabi_uidiv(uint32_t n, uint32_t d) { uint32_t r; return udivmod(n, d, &r); }
/* devuelve cociente en r0 y resto en r1 (convención AEABI) */
uint64_t __aeabi_uidivmod(uint32_t n, uint32_t d) { uint32_t r; uint32_t q = udivmod(n, d, &r); return ((uint64_t)r << 32) | q; }

/* ---------------- tabla de vectores y arranque en C ---------------- */
extern uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
void Reset_Handler(void) {
  uint32_t *s = &_sidata, *d = &_sdata;
  while (d < &_edata) *d++ = *s++;
  for (d = &_sbss; d < &_ebss;) *d++ = 0;
  main();
  for (;;) {}
}
void Default_Handler(void) { for (;;) {} }
__attribute__((section(".isr_vector"), used)) void (*const vectors[48])(void) = {
  (void (*)(void))(&_estack), Reset_Handler, Default_Handler, Default_Handler,
  0, 0, 0, 0, 0, 0, 0, Default_Handler, 0, 0, Default_Handler, SysTick_Handler,
};
