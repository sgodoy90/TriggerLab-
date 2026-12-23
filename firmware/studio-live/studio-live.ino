/*
 * Studio Live — generador de cigüeñal/leva en tiempo real para YC600 Studio
 * Placa: Arduino Nano / Uno (ATmega328P, 16 MHz)
 *
 * Salidas (las 6 cambian a la vez porque se escribe el puerto D completo):
 *   CH1 -> D2   CH2 -> D3   CH3 -> D4      (Hall en el YC600)
 *   CH4 -> D5   CH5 -> D6   CH6 -> D7      (magnético en el YC600)
 * Las salidas son 0–5 V. Vea docs/HARDWARE.md para conectarlas a una ECU.
 *
 * Protocolo serie: 115200 8N1, una orden por línea terminada en '\n'
 *   ?                      -> "STUDIO-LIVE 1 n=<pasos> cycle=<grados> rpm=<rpm> run=<0|1>"
 *   P <ciclo> <n> <hex>    -> carga el patrón: n pasos (2–240), 2 dígitos hex por paso,
 *                             bit0 = CH1 … bit5 = CH6. ciclo = 360 o 720.
 *   R <rpm>                -> cambia la RPM al instante (0 = detener)
 *   G                      -> generar
 *   S                      -> detener (todas las salidas en bajo)
 * Respuestas: "OK ..." o "ERR ...".
 *
 * Licencia: MIT (ver LICENSE en la raíz del repositorio).
 */
#include <Arduino.h>

#define MAX_STEPS 240
#define LINE_MAX  (MAX_STEPS * 2 + 24)

static volatile uint8_t pattern[MAX_STEPS];
static volatile uint8_t nSteps = 2;
static volatile uint8_t idx = 0;
static uint16_t cycleDeg = 720;
static uint32_t rpm = 800;
static bool running = false;

static char line[LINE_MAX];
static uint16_t lineLen = 0;

ISR(TIMER1_COMPA_vect) {
  PORTD = (PORTD & 0x03) | (pattern[idx] << 2);
  if (++idx >= nSteps) idx = 0;
}

static void outputsLow() { PORTD &= 0x03; }

// Ajusta el Timer1 (modo CTC) para la tasa de pasos pedida
static void applyRate() {
  if (!running || rpm == 0) {
    TIMSK1 &= ~_BV(OCIE1A);
    outputsLow();
    return;
  }
  // pasos por segundo = rpm/60 * n * 360/ciclo
  float sps = (float)rpm / 60.0f * (float)nSteps * 360.0f / (float)cycleDeg;
  const uint16_t pres[] = {1, 8, 64, 256, 1024};
  const uint8_t bits[] = {_BV(CS10), _BV(CS11), _BV(CS11) | _BV(CS10), _BV(CS12), _BV(CS12) | _BV(CS10)};
  uint8_t k = 0;
  float top = 0;
  for (k = 0; k < 5; k++) {
    top = (float)F_CPU / ((float)pres[k] * sps) - 1.0f;
    if (top <= 65535.0f) break;
  }
  if (k == 5) { k = 4; top = 65535.0f; }
  if (top < 159.0f) top = 159.0f;  // máximo 100 000 pasos/s: más rápido no le da tiempo a la interrupción
  uint8_t s = SREG;
  cli();
  OCR1A = (uint16_t)top;
  if (TCNT1 > OCR1A) TCNT1 = 0;
  TCCR1B = _BV(WGM12) | bits[k];
  TIMSK1 |= _BV(OCIE1A);
  SREG = s;
}

static int hexv(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

static void status() {
  Serial.print(F("STUDIO-LIVE 1 n=")); Serial.print(nSteps);
  Serial.print(F(" cycle=")); Serial.print(cycleDeg);
  Serial.print(F(" rpm=")); Serial.print(rpm);
  Serial.print(F(" run=")); Serial.println(running ? 1 : 0);
}

static void handle(char *l) {
  switch (l[0]) {
    case '?': status(); break;
    case 'G': running = true; applyRate(); Serial.println(F("OK G")); break;
    case 'S': running = false; applyRate(); Serial.println(F("OK S")); break;
    case 'R': {
      long v = atol(l + 1);
      if (v < 0 || v > 20000) { Serial.println(F("ERR rpm")); break; }
      rpm = (uint32_t)v; applyRate();
      Serial.print(F("OK R ")); Serial.println(rpm);
      break;
    }
    case 'P': {
      char *p = l + 1;
      long c = strtol(p, &p, 10);
      long n = strtol(p, &p, 10);
      while (*p == ' ') p++;
      if ((c != 360 && c != 720) || n < 2 || n > MAX_STEPS || (long)strlen(p) < n * 2) { Serial.println(F("ERR P")); break; }
      uint8_t tmp[MAX_STEPS];
      for (long i = 0; i < n; i++) {
        int a = hexv(p[i * 2]), b = hexv(p[i * 2 + 1]);
        if (a < 0 || b < 0) { Serial.println(F("ERR hex")); return; }
        tmp[i] = (uint8_t)(((a << 4) | b) & 0x3F);
      }
      uint8_t s = SREG;
      cli();
      for (long i = 0; i < n; i++) pattern[i] = tmp[i];
      nSteps = (uint8_t)n;
      if (idx >= nSteps) idx = 0;
      SREG = s;
      cycleDeg = (uint16_t)c;
      applyRate();
      Serial.print(F("OK P ")); Serial.println(n);
      break;
    }
    default: Serial.println(F("ERR ?"));
  }
}

void setup() {
  DDRD |= 0xFC;          // D2..D7 como salidas
  outputsLow();
  pattern[0] = 0x3F; pattern[1] = 0x00;  // patrón inicial: onda cuadrada en todos los canales
  TCCR1A = 0;
  TCCR1B = _BV(WGM12);
  Serial.begin(115200);
  status();
}

void loop() {
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch == '\r') continue;
    if (ch == '\n') {
      line[lineLen] = 0;
      if (lineLen) handle(line);
      lineLen = 0;
    } else if (lineLen < LINE_MAX - 1) {
      line[lineLen++] = ch;
    } else {
      lineLen = 0;
      Serial.println(F("ERR linea larga"));
    }
  }
}
