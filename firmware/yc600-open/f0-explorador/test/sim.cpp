#include "sim.hpp"
#include <thread>
#include <atomic>
#include <chrono>
#include <mutex>
#include <unistd.h>
static std::mutex rxm; static bool interactive = false;
#include "../main.c"
#undef main
// ---------- estado simulado ----------
static std::map<uint32_t, uint32_t> mem;
static std::deque<char> rx; static std::string tx;
static uint64_t reads = 0, idle = 0;
static const uint32_t PB[4] = {0x48000000u, 0x48000400u, 0x48000800u, 0x48001400u};
// mundo externo por pata (puerto*16+n): 0 flotante, 1 pull-up externo, 2 pull-down externo
static int ext[64];
static int SDA_P = 0x1B, SCL_P = 0x1A;   // EEPROM en PB11 (SDA) / PB10 (SCL)
static uint8_t eep[65536];
// ---- esclavo I2C ----
static int slave_low = 0, prev_sda = 1, prev_scl = 1, st = 0, bitn = 0, rw = 0, nbyte = 0, addressed = 0; static uint8_t sh = 0; static uint16_t ptr = 0;
static int port_of(uint32_t a) { for (int i = 0; i < 4; i++) if (a >= PB[i] && a < PB[i] + 0x400) return i; return -1; }
static uint32_t R(uint32_t a) { auto it = mem.find(a); return it == mem.end() ? 0 : it->second; }
static int master_low(int p) {
  uint32_t b = PB[p >> 4], n = p & 15;
  uint32_t mode = (R(b) >> (2 * n)) & 3, odr = (R(b + 0x14) >> n) & 1;
  return mode == 1 && odr == 0;
}
static int master_high_pp(int p) {
  uint32_t b = PB[p >> 4], n = p & 15;
  uint32_t mode = (R(b) >> (2 * n)) & 3, odr = (R(b + 0x14) >> n) & 1, od = (R(b + 4) >> n) & 1;
  return mode == 1 && odr == 1 && !od;
}
static bool ee_internal = false;  // EEPROM sin resistencias externas (como el YC600 real)
static int bus(int p) { // nivel real de una línea I2C
  if (master_low(p)) return 0;
  if (p == SDA_P && slave_low) return 0;
  if (ee_internal) { uint32_t b = PB[p >> 4], n = p & 15; return ((R(b + 0x0C) >> (2 * n)) & 3) != 2; }
  return 1; // pull-up externo
}
static void i2c_eval() {
  int sda = bus(SDA_P), scl = bus(SCL_P);
  if (scl && prev_scl && sda != prev_sda) {          // START / STOP
    if (!sda) { st = 1; bitn = 0; sh = 0; nbyte = 0; slave_low = 0; addressed = 0; }
    else { st = 0; slave_low = 0; }
  } else if (st && scl && !prev_scl) {               // flanco de subida
    if (st == 1 && bitn < 8) { sh = (uint8_t)((sh << 1) | sda); bitn++; }
    else if (st == 2 && bitn == 9) { if (sda) { st = 0; slave_low = 0; } } // 9.º pulso: NACK del maestro = fin de lectura
  } else if (st && !scl && prev_scl) {               // flanco de bajada
    if (st == 1) {
      if (bitn == 8) {
        if (nbyte == 0) { addressed = (sh >> 1) == 0x50; rw = sh & 1; }
        else if (addressed && nbyte == 1) ptr = (uint16_t)((ptr & 0x00FF) | (sh << 8));
        else if (addressed && nbyte == 2) ptr = (uint16_t)((ptr & 0xFF00) | sh);
        slave_low = addressed; bitn = 9; nbyte++;
      } else if (bitn == 9) {
        slave_low = 0; bitn = 0; sh = 0;
        if (addressed && rw) { st = 2; bitn = 0; sh = eep[ptr]; slave_low = !((sh >> 7) & 1); bitn = 1; }
      }
    } else if (st == 2) {
      if (bitn < 8) { slave_low = !((sh >> (7 - bitn)) & 1); bitn++; }
      else if (bitn == 8) { slave_low = 0; bitn = 9; }
      else { ptr++; sh = eep[ptr]; slave_low = !((sh >> 7) & 1); bitn = 1; }
    }
  }
  prev_sda = sda; prev_scl = scl;
}
uint32_t sim_read(uint32_t a) {
  if (a == 0x40021000u) return R(a) | (1u << 25);                              // PLL listo
  if (a == 0x40021004u) return (R(a) & ~0xCu) | ((R(a) & 3u) << 2);            // SWS = SW
  if (a == 0x4001381Cu) { std::lock_guard<std::mutex> g(rxm); if (interactive) return (1u << 7) | (rx.empty() ? 0 : (1u << 5)); if (rx.empty()) { if (++idle > (getenv("IDLE") ? strtoull(getenv("IDLE"),0,10) : 20000000ull)) { fputs(tx.c_str(), stdout); exit(0); } } else idle = 0;
                          return (1u << 7) | (rx.empty() ? 0 : (1u << 5)); }
  if (a == 0x40013824u) { std::lock_guard<std::mutex> g(rxm); if (rx.empty()) return 0; char c = rx.front(); rx.pop_front(); return (uint8_t)c; }
  int p = port_of(a);
  if (p >= 0 && a - PB[p] == 0x10) {                                           // IDR
    uint32_t v = 0;
    for (int n = 0; n < 16; n++) {
      int pin = p * 16 + n, lvl;
      uint32_t mode = (R(PB[p]) >> (2 * n)) & 3, pupd = (R(PB[p] + 0xC) >> (2 * n)) & 3;
      if (pin == SDA_P || pin == SCL_P) lvl = bus(pin);
      else if (master_low(pin)) lvl = 0;
      else if (master_high_pp(pin)) lvl = 1;
      else if (ext[pin] == 1) lvl = 1;
      else if (ext[pin] == 2) lvl = 0;
      else lvl = pupd == 1 ? 1 : 0;
      (void)mode;
      v |= (uint32_t)lvl << n;
    }
    return v;
  }
  return R(a);
}
void sim_write(uint32_t a, uint32_t v) {
  int p = port_of(a);
  if (a == 0x40013828u) { if (interactive) { putchar((char)v); if (v == '\n') fflush(stdout); } else tx += (char)v; return; }
  if (p >= 0 && a - PB[p] == 0x18) { uint32_t o = R(PB[p] + 0x14); o |= v & 0xFFFF; o &= ~(v >> 16); mem[PB[p] + 0x14] = o; i2c_eval(); return; }
  mem[a] = v;
  if (p >= 0) i2c_eval();
}
int main(int argc, char **argv) {
  for (int i = 0; i < 65536; i++) eep[i] = (uint8_t)(i * 7 + (i >> 8));
  eep[0] = 'Y'; eep[1] = 'C';
  ext[0x13] = 1;   // PB3: botón con pull-up externo (debe salir "alto")
  ext[0x00] = 2;   // PA0: tirada a masa (debe salir "bajo")
  interactive = getenv("INTERACTIVE") != nullptr;
  if (getenv("EE_PF")) { SDA_P = 0x37; SCL_P = 0x36; ee_internal = true; }
  if (interactive) std::thread([] { char c; while (read(0, &c, 1) == 1) { std::lock_guard<std::mutex> g(rxm); rx.push_back(c); } exit(0); }).detach();
  std::string cmds = interactive ? "" : (argc > 1 ? argv[1] : "?\n");
  for (char c : cmds) rx.push_back(c == '|' ? '\n' : c);
  std::thread([] { for (;;) { std::this_thread::sleep_for(std::chrono::microseconds(20)); SysTick_Handler(); } }).detach(); // 1 ms simulado cada 20 µs
  fw_main();
}
