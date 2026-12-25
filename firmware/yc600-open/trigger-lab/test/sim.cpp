#include "sim.hpp"
#include <thread>
#include <atomic>
#include <chrono>
#include <mutex>
#include <cstring>
#include <unistd.h>
#include "../main.c"
#undef main
static std::mutex rxm;
// VIVO: a la velocidad real y con el puerto serie a 115200, para conectarle el Studio (ver vivo/)
static bool VIVO = false; static double VEL = 50;
using mclk = std::chrono::steady_clock; static mclk::time_point tx_free = mclk::now();
static const auto BYTE_T = std::chrono::nanoseconds(86806);
static std::map<uint32_t, uint32_t> mem; static std::atomic<int> adc_raw{993};
static std::deque<char> rx; static std::string tx; static std::mutex txm;
static const uint32_t PBASE[4] = {0x48000000u, 0x48000400u, 0x48000800u, 0x48001400u};
static int ext[64];                      // 0 flotante, 1 pull-up externo, 2 a masa (botón pulsado)
static const int SDA_P = 0x37, SCL_P = 0x36;
static uint8_t eep[65536];
static std::atomic<uint32_t> nvic_en{0};
static thread_local bool in_isr = false, in_isr_uart = false;
static uint64_t isr_seq = 0, last_seq = ~0ull;   // una sola muestra por interrupción (la última escritura)
static std::atomic<uint64_t> vt{0};      // tiempo virtual en ticks de 48 MHz
struct Ev { uint64_t t; uint32_t odr; };
static std::vector<Ev> evs; static std::mutex evm;
struct Fe { double pos; uint32_t odr; bool upd; };          // toda escritura, con su lugar exacto en pasos
static std::vector<Fe> fine; static double cc_pos = 0; static bool in_cc = false;
static int slave_low = 0, prev_sda = 1, prev_scl = 1, st = 0, bitn = 0, rw = 0, nbyte = 0, addressed = 0; static uint8_t sh = 0; static uint16_t ptr = 0;
static int port_of(uint32_t a) { for (int i = 0; i < 4; i++) if (a >= PBASE[i] && a < PBASE[i] + 0x400) return i; return -1; }
static uint32_t R(uint32_t a) { auto it = mem.find(a); return it == mem.end() ? 0 : it->second; }
static int master_low(int p) { uint32_t b = PBASE[p >> 4], n = p & 15; return ((R(b) >> (2 * n)) & 3) == 1 && !((R(b + 0x14) >> n) & 1); }
static int master_high_pp(int p) { uint32_t b = PBASE[p >> 4], n = p & 15; return ((R(b) >> (2 * n)) & 3) == 1 && ((R(b + 0x14) >> n) & 1) && !((R(b + 4) >> n) & 1); }
static int bus(int p) { if (master_low(p)) return 0; if (p == SDA_P && slave_low) return 0; uint32_t b = PBASE[p >> 4], n = p & 15; return ((R(b + 0x0C) >> (2 * n)) & 3) != 2; }
static void i2c_eval() {
  int sda = bus(SDA_P), scl = bus(SCL_P);
  if (scl && prev_scl && sda != prev_sda) { if (!sda) { st = 1; bitn = 0; sh = 0; nbyte = 0; slave_low = 0; addressed = 0; } else { st = 0; slave_low = 0; } }
  else if (st && scl && !prev_scl) {
    if (st == 1 && bitn < 8) { sh = (uint8_t)((sh << 1) | sda); bitn++; }
    else if (st == 2 && bitn == 9) { if (sda) { st = 0; slave_low = 0; } }
  } else if (st && !scl && prev_scl) {
    if (st == 1) {
      if (bitn == 8) {
        if (nbyte == 0) { addressed = (sh >> 1) == 0x50; rw = sh & 1; }
        else if (addressed && nbyte == 1) ptr = (uint16_t)((ptr & 0x00FF) | (sh << 8));
        else if (addressed && nbyte == 2) ptr = (uint16_t)((ptr & 0xFF00) | sh);
        else if (addressed && !rw && nbyte >= 3) { eep[ptr] = sh; ptr = (uint16_t)((ptr & ~127u) | ((ptr + 1u) & 127u)); }
        slave_low = addressed; bitn = 9; nbyte++;
      } else if (bitn == 9) {
        slave_low = 0; bitn = 0; sh = 0;
        if (addressed && rw) { st = 2; sh = eep[ptr]; slave_low = !((sh >> 7) & 1); bitn = 1; }
      }
    } else if (st == 2) {
      if (bitn < 8) { slave_low = !((sh >> (7 - bitn)) & 1); bitn++; }
      else if (bitn == 8) { slave_low = 0; bitn = 9; }
      else { ptr++; sh = eep[ptr]; slave_low = !((sh >> 7) & 1); bitn = 1; }
    }
  }
  prev_sda = sda; prev_scl = scl;
}
static std::recursive_mutex regm; static uint32_t sh_psc = 0, sh_arr = 0; static mclk::time_point base_t = mclk::now(); static uint64_t step_vt = 0, step_dur = 1;
static void lcd_byte(uint8_t b, bool data);
void sim_idle() { if (VIVO) std::this_thread::sleep_for(std::chrono::microseconds(100)); }
uint32_t sim_read(uint32_t a) {
  if (VIVO && a == 0x4001381Cu && !in_isr_uart) std::this_thread::sleep_until(tx_free);      // esperar el puerto sin gastar CPU
  std::lock_guard<std::recursive_mutex> g(regm);
  if (VIVO && a == 0x40000424u) { double v = std::chrono::duration<double>(mclk::now() - base_t).count() * 48e6 * VEL - (double)step_vt; return v < 0 ? 0 : (uint32_t)(v / (sh_psc + 1)); }
  if (a == 0x40021000u) return R(a) | (1u << 25);
  if (a == 0x40003808u) return 2u;                                            // SPI2: TXE, sin BSY
  if (a == 0x40021004u) return (R(a) & ~0xCu) | ((R(a) & 3u) << 2);
  if (a == 0x4001381Cu) { std::lock_guard<std::mutex> g2(rxm); return ((!VIVO || mclk::now() >= tx_free) ? 1u << 7 : 0) | (rx.empty() ? 0 : (1u << 5)); }
  if (a == 0x40013824u) { std::lock_guard<std::mutex> g2(rxm); if (rx.empty()) return 0; char c = rx.front(); rx.pop_front(); return (uint8_t)c; }
  int p = port_of(a);
  if (p >= 0 && a - PBASE[p] == 0x10) {
    uint32_t v = 0;
    for (int n = 0; n < 16; n++) {
      int pin = p * 16 + n, lvl; uint32_t pupd = (R(PBASE[p] + 0xC) >> (2 * n)) & 3;
      if (pin == SDA_P || pin == SCL_P) lvl = bus(pin);
      else if (master_low(pin)) lvl = 0; else if (master_high_pp(pin)) lvl = 1;
      else if (ext[pin] == 1) lvl = 1; else if (ext[pin] == 2) lvl = 0; else lvl = pupd == 1;
      v |= (uint32_t)lvl << n;
    }
    return v;
  }
  return R(a);
}
// TIM3: registros de precarga y sombra
static std::atomic<bool> tim_kick{false};
// TIM14 y TIM16 (salidas auxiliares CH3 y CH6), con precarga, sobre el mismo tiempo virtual
struct Aux { uint32_t base; int irq; uint32_t psc, arr; uint64_t next; };
static Aux auxt[2] = {{0x40002000u, 19, 0, 0, 0}, {0x40014400u, 21, 0, 0, 0}};
struct Ae { uint64_t t; uint32_t odr; }; static std::vector<Ae> aev[2]; static uint32_t both_on = 0;
void sim_write(uint32_t a, uint32_t v) {
  std::lock_guard<std::recursive_mutex> g(regm);
  if (a == 0x40013828u) { std::lock_guard<std::mutex> g2(txm); tx += (char)v; if (VIVO) { auto n = mclk::now(); tx_free = (tx_free > n - BYTE_T ? tx_free : n) + BYTE_T; } return; }
  if (a == 0xE000E100u) { nvic_en |= v; return; }
  if (a == 0xE000E180u) { nvic_en &= ~v; return; }
  if (a == 0x40000414u && (v & 1)) { sh_psc = R(0x40000428u); sh_arr = R(0x4000042Cu); tim_kick = true; return; } // EGR UG
  for (auto &x : auxt) if (a == x.base + 0x14 && (v & 1)) { x.psc = R(x.base + 0x28); x.arr = R(x.base + 0x2C); x.next = vt + (uint64_t)(x.psc + 1) * (x.arr + 1); return; }
  int p = port_of(a);
  if (p >= 0 && a - PBASE[p] == 0x18) {
    uint32_t o = R(PBASE[p] + 0x14); o |= v & 0xFFFF; o &= ~(v >> 16); mem[PBASE[p] + 0x14] = o;
    if (p == 1 && (((o >> 6) & (o >> 8) & 1) || ((o >> 7) & (o >> 9) & 1) || ((o >> 2) & (o >> 1) & 1))) both_on++;   // las dos mitades de una VR a la vez: nunca
    if (in_isr && p == 1) { std::lock_guard<std::mutex> g3(evm);
      if (!fine.empty() && fine.back().pos == cc_pos && fine.back().upd == !in_cc) fine.back().odr = o; else fine.push_back({cc_pos, o, !in_cc});
      if (in_cc) { i2c_eval(); return; }
      if (last_seq == isr_seq && !evs.empty()) evs.back().odr = o; else evs.push_back({vt.load(), o}); last_seq = isr_seq; }
    i2c_eval(); return;
  }
  if (a == 0x40012408u) {   // ADC_CR: calibración instantánea, ADEN → ADRDY, ADSTART → EOC con 0,80 V en PA0
    uint32_t cr = v & ~((1u << 31) | (1u << 2));
    if (v & 1u) mem[0x40012400u] |= 1u;
    if (v & (1u << 2)) { mem[0x40012400u] |= 1u << 2; mem[0x40012440u] = (uint32_t)adc_raw; }
    mem[a] = cr; return;
  }
  if (a == 0x4000380Cu) { lcd_byte((uint8_t)v, (R(0x48000014u) >> 8) & 1u); return; }
  if (a == 0x40000410u) { mem[a] = R(a) & v; return; }        // TIM3_SR: los indicadores solo se borran con 0
  mem[a] = v;
  if (p >= 0) i2c_eval();
}
static void aux_run(uint64_t until) {            // con regm tomado
  for (;;) {
    int b = -1; for (int k = 0; k < 2; k++) { auto &x = auxt[k]; if ((R(x.base) & 1) && (R(x.base + 0xC) & 1) && (nvic_en & (1u << x.irq)) && x.next <= until && (b < 0 || x.next < auxt[b].next)) b = k; }
    if (b < 0) return;
    auto &x = auxt[b]; uint64_t t = x.next; x.psc = R(x.base + 0x28); x.arr = R(x.base + 0x2C); x.next = t + (uint64_t)(x.psc + 1) * (x.arr + 1);
    if (b) TIM16_IRQHandler(); else TIM14_IRQHandler();
    aev[b].push_back({t, R(0x48000414u)});
  }
}
static std::atomic<bool> done{false};
// pantalla ST7735 emulada (comandos 2A/2B/2C, 16 bits por píxel) para revisar el diseño
static uint16_t fb[162][162]; static int lc_cmd = 0, lc_n = 0, cx0, cx1, cy0, cy1, wx, wy; static uint8_t hi; static bool hib = false;
static void lcd_byte(uint8_t b, bool data) {
  if (!data) { lc_cmd = b; lc_n = 0; if (b == 0x2C) { wx = cx0; wy = cy0; hib = false; } return; }
  if (lc_cmd == 0x2A) { if (lc_n == 1) cx0 = b; if (lc_n == 3) cx1 = b; lc_n++; return; }
  if (lc_cmd == 0x2B) { if (lc_n == 1) cy0 = b; if (lc_n == 3) cy1 = b; lc_n++; return; }
  if (lc_cmd == 0x2C) {
    if (!hib) { hi = b; hib = true; return; }
    hib = false; if (wx < 162 && wy < 162) fb[wy][wx] = (uint16_t)(hi << 8 | b);
    if (++wx > cx1) { wx = cx0; wy++; }
  }
}
static void dump_ppm(const char *path) {
  FILE *f = fopen(path, "wb"); fprintf(f, "P6 160 128 255\n");
  for (int y = 2; y < 130; y++) for (int x = 1; x < 161; x++) { uint16_t c = fb[y][x]; uint8_t rgb[3] = {(uint8_t)((c >> 11) << 3), (uint8_t)(((c >> 5) & 63) << 2), (uint8_t)((c & 31) << 3)}; fwrite(rgb, 1, 3, f); }
  fclose(f);
}
static uint32_t cc_lost = 0, cc_n = 0; 
static void tim_thread() {
  using clk = std::chrono::steady_clock; auto t0 = clk::now();
  while (!done) {
    bool on;
    { std::lock_guard<std::recursive_mutex> g(regm); on = (R(0x40000400u) & 1) && (R(0x4000040Cu) & 1); }
    if (!on || !(nvic_en & (1u << 16))) { std::this_thread::sleep_for(std::chrono::microseconds(20)); { std::lock_guard<std::recursive_mutex> g(regm); aux_run(vt + 960); vt += 960; } t0 = clk::now() - std::chrono::nanoseconds((uint64_t)(vt / 48.0 * 1000 / VEL)); base_t = t0; continue; }
    uint64_t dur;
    { std::lock_guard<std::recursive_mutex> g(regm); if (tim_kick) tim_kick = false; dur = (uint64_t)(sh_psc + 1) * (sh_arr + 1); }
    if (VIVO) { auto w = t0 + std::chrono::nanoseconds((uint64_t)((vt + dur) / 48.0 * 1000 / VEL)); if (w > clk::now()) std::this_thread::sleep_until(w); }
    { std::unique_lock<std::recursive_mutex> g(regm); aux_run(vt + dur); vt += dur; sh_psc = R(0x40000428u); step_vt = vt; sh_arr = R(0x4000042Cu); in_isr = true; isr_seq++; step_dur = (uint64_t)(sh_psc + 1) * (sh_arr + 1);
      uint32_t st0 = idx; bool rev = f_rev; static uint64_t turn = 0; turn++; (void)turn;
      cc_pos = rev ? st0 + 1.0 : (double)st0; in_cc = false;
      mem[0x40000410u] = 1; mem[0x40000424u] = 0; TIM3_IRQHandler();
      // comparadores del paso que empieza, en orden
      for (int pass = 0; pass < 2; pass++) {
        uint32_t di = R(0x4000040Cu) & 6u; if (!di) break;
        uint32_t c1 = (di & 2) ? R(0x40000434u) : 0xFFFFFFFFu, c2 = (di & 4) ? R(0x40000438u) : 0xFFFFFFFFu, c = c1 < c2 ? c1 : c2;
        if (c > sh_arr) { cc_lost++; break; }
        if (VIVO) { g.unlock(); std::this_thread::sleep_until(t0 + std::chrono::nanoseconds((uint64_t)((vt + (double)c * (sh_psc + 1)) / 48.0 * 1000 / VEL))); g.lock(); if (!(R(0x4000040Cu) & 6u)) break; }
        cc_pos = rev ? st0 + 1.0 - (double)c / (sh_arr + 1) : st0 + (double)c / (sh_arr + 1); in_cc = true;
        mem[0x40000410u] = (c1 == c ? 2u : 0u) | (c2 == c ? 4u : 0u); mem[0x40000424u] = c; TIM3_IRQHandler(); in_cc = false; cc_n++;
      }
      in_isr = false; }
    if (VIVO) { if (evs.size() > 60000) { std::lock_guard<std::mutex> g3(evm); evs.clear(); fine.clear(); } continue; }
    // ritmo: 1 ms simulado (48 000 ticks) cada 20 µs reales, igual que SysTick
    auto target = t0 + std::chrono::nanoseconds(vt.load() * 1000 / 48 / 50);
    if (target > clk::now() + std::chrono::microseconds(50)) std::this_thread::sleep_until(target);
  }
}
static void put_slot(int s, const std::vector<uint8_t> &yc, const std::string &name, uint16_t freq) {
  uint32_t b = (uint32_t)(s - 1) * 0x200;
  memset(eep + b, 0, 0x200);
  for (size_t i = 0; i < yc.size(); i++) eep[b + i] = yc[i];
  memcpy(eep + b + 0x100, name.data(), name.size());
  eep[b + 0x1F6] = (uint8_t)(yc.size() >> 8); eep[b + 0x1F7] = (uint8_t)yc.size(); eep[b + 0x1F9] = 0; eep[b + 0x1FB] = (uint8_t)name.size();
  eep[b + 0x1FC] = freq >> 8; eep[b + 0x1FD] = freq & 255; eep[b + 0x1FF] = 125;
}
static std::vector<uint8_t> read_yc(const char *path) {
  std::vector<uint8_t> v; FILE *f = fopen(path, "rb"); if (!f) return v;
  char buf[8192]; size_t n = fread(buf, 1, sizeof buf - 1, f); buf[n] = 0; fclose(f);
  char *p = buf; if ((uint8_t)p[0] == 0xEF) p += 3;
  int N = (int)strtol(p, &p, 10);
  for (int i = 0; i < N; i++) { p++; v.push_back((uint8_t)strtol(p, &p, 10)); }
  return v;
}
int main(int argc, char **argv) {
  memset(eep, 0xFF, sizeof eep);
  for (int s = 1; s <= 100; s++) put_slot(s, {}, "------", 0);
  std::string dir = argc > 2 ? argv[2] : "../../../patrones/";
  put_slot(1, read_yc((dir + "60-2.yc").c_str()), "60-2", 810);
  put_slot(35, read_yc((dir + "TOYOTA 4A 4+1.yc").c_str()), "TOYOTA 4A-FE", 400);
  put_slot(36, read_yc((dir + "36-2 + LEVA 1.yc").c_str()), "36-2 + LEVA 1", 10);
  eep[0xFF80] = 35;
  if (argc > 1 && !strcmp(argv[1], "--vivo")) {
    VIVO = true; VEL = getenv("SIM_RELOJ") ? atof(getenv("SIM_RELOJ")) : 1;       // p. ej. 1.01: el oscilador del equipo adelanta un 1 %
    if (getenv("SIM_LLENA")) for (int s = 1; s <= 100; s++) { char nm[40]; snprintf(nm, 40, s % 3 ? "BOSCH ME17-9-%d" : "MARCA LARGA MODELO MUY LARGO %d", s); put_slot(s, read_yc((dir + (s % 2 ? "60-2 + LEVA 1.yc" : "36-2.yc")).c_str()), nm, 100); }
    if (const char *e = getenv("SIM_EEP")) if (FILE *f = fopen(e, "rb")) { (void)!fread(eep, 1, sizeof eep, f); fclose(f); }
  }
  for (int pin : {0x03, 0x04, 0x05, 0x06, 0x07, 0x10}) ext[pin] = 1;   // botones sueltos
  std::thread([] { auto t = mclk::now(); for (;;) { if (VIVO) { t += std::chrono::nanoseconds((uint64_t)(1e6 / VEL)); std::this_thread::sleep_until(t); } else std::this_thread::sleep_for(std::chrono::microseconds(20)); SysTick_Handler(); } }).detach();
  std::thread([] { for (;;) { bool has; { std::lock_guard<std::mutex> g(rxm); has = !rx.empty(); } if (has) { in_isr_uart = true; USART1_IRQHandler(); if (VIVO) std::this_thread::sleep_for(std::chrono::microseconds(30)); } else std::this_thread::sleep_for(std::chrono::microseconds(30)); } }).detach();
  std::thread(tim_thread).detach();
  std::thread([] { fw_main(); }).detach();
  if (VIVO) {   // 0/1 = puerto serie; 3 = órdenes de prueba; 4 = lo que de verdad hace el equipo, cada 5 ms
    std::thread([] { char b[512]; ssize_t n; while ((n = read(0, b, sizeof b)) > 0) for (ssize_t i = 0; i < n; i++) { std::lock_guard<std::mutex> g(rxm); rx.push_back(b[i]); } _exit(0); }).detach();
    std::thread([] { for (;;) { std::string o; { std::lock_guard<std::mutex> g(txm); o.swap(tx); } if (o.size()) (void)!write(1, o.data(), o.size()); std::this_thread::sleep_for(std::chrono::milliseconds(1)); } }).detach();
    std::thread([] { FILE *f = fdopen(3, "r"); char l[256]; while (f && fgets(l, sizeof l, f)) { l[strcspn(l, "\n")] = 0;
      if (l[0] == '+' || l[0] == '-') { std::lock_guard<std::recursive_mutex> g(regm); ext[strtol(l + 1, 0, 16)] = l[0] == '+' ? 2 : 1; }
      else if (!strncmp(l, "SHOT ", 5)) { std::string t = std::string(l + 5) + ".tmp"; { std::lock_guard<std::recursive_mutex> g(regm); dump_ppm(t.c_str()); } rename(t.c_str(), l + 5); }
      else if (!strncmp(l, "ADC ", 4)) adc_raw = atoi(l + 4);
      else if (!strncmp(l, "EEP ", 4)) { FILE *q = fopen(l + 4, "wb"); fwrite(eep, 1, sizeof eep, q); fclose(q); } } }).detach();
    for (;;) { std::this_thread::sleep_for(std::chrono::milliseconds(5)); std::string o;
      { std::lock_guard<std::recursive_mutex> g(regm); double now = std::chrono::duration<double, std::milli>(std::chrono::system_clock::now().time_since_epoch()).count();
        double vn = std::chrono::duration<double>(mclk::now() - base_t).count() * 48e6 * VEL, fr = gen_on ? (vn - (double)step_vt) / (double)step_dur : 0;
        int out = f_rev ? (idx + 1) % nsteps : (idx + nsteps - 1) % nsteps; char b[200];
        snprintf(b, 200, "%.2f %.3f %u %u %.3f %d %d %d %d %d %d %u %.3f\n", now, f_rev ? out + 1 - fr : out + fr, nsteps, cycle, cur16 / 16.0, gen_on, ph10[0] + pb10[0], ph10[1] + pb10[1], pid, scr, sel, R(0x48000414u) & 0x3FE, fr); o = b; }
      if (write(4, o.data(), o.size()) < 0) _exit(0); }
  }
  // guion: órdenes separadas por '|'; "@N" espera N ms simulados; "+PP"/"-PP" pulsa/suelta la pata PP (hex); "?M ch" mide
  std::string script = argc > 1 ? argv[1] : "?";
  size_t i = 0;
  auto wait_sim = [](uint32_t msim) { uint32_t t = ms; while (ms - t < msim) std::this_thread::sleep_for(std::chrono::microseconds(50)); };
  wait_sim(800);
  while (i <= script.size()) {
    size_t j = script.find('|', i); if (j == std::string::npos) j = script.size();
    std::string c = script.substr(i, j - i); i = j + 1;
    if (c.empty()) continue;
    if (c[0] == '@') { wait_sim((uint32_t)atoi(c.c_str() + 1)); continue; }
    if (c[0] == '+' || c[0] == '-') { int pin = (int)strtol(c.c_str() + 1, 0, 16); std::lock_guard<std::recursive_mutex> g(regm); ext[pin] = c[0] == '+' ? 2 : 1; continue; }
    if (c.rfind("SHOT", 0) == 0) { std::lock_guard<std::recursive_mutex> g(regm); dump_ppm(c.size() > 5 ? c.substr(5).c_str() : "pantalla.ppm"); continue; }
    if (c.rfind("PHCHK", 0) == 0) {     // PHCHK: flancos de subida de cada canal en el último ciclo, en grados
      std::lock_guard<std::recursive_mutex> g0(regm); std::lock_guard<std::mutex> g(evm);
      static const int pins[6] = {3, 4, 5, 2, 7, 6}; double deg = (double)cycle / nsteps; size_t need = 0, k = fine.size();
      size_t e1 = k; while (e1 > 0 && !(fine[e1 - 1].upd && fine[e1 - 1].pos == (f_rev ? 1.0 : 0.0))) e1--;       // último comienzo de ciclo
      size_t e0 = e1 ? e1 - 1 : 0; while (e0 > 0 && !(fine[e0 - 1].upd && fine[e0 - 1].pos == (f_rev ? 1.0 : 0.0))) e0--; (void)need;
      printf("FLANCOS cc=%u perdidos=%u", cc_n, cc_lost);
      if (e0 && e1) for (int ch = 0; ch < 6; ch++) {
        std::string o; int cnt = 0;
        for (size_t e = e0; e < e1; e++) { int a = (fine[e - 1].odr >> pins[ch]) & 1, b = (fine[e].odr >> pins[ch]) & 1; if (!f_rev ? (!a && b) : (a && !b)) { cnt++; if (cnt <= 6) { char h[20]; snprintf(h, 20, " %.2f", fine[e].pos * deg); o += h; } } }
        if (cnt) printf(" | CH%d %d:%s", ch + 1, cnt, o.c_str());
      }
      printf("\n"); continue;
    }
    if (c.rfind("AUXCHK", 0) == 0) {    // AUXCHK: frecuencia, % en alto y tiempo en bajo medidos en CH3 y CH6
      std::lock_guard<std::recursive_mutex> g0(regm); uint32_t o = R(0x48000414u);
      printf("AUXCHK dobles=%u", both_on);
      for (int k = 0; k < 2; k++) {
        auto &v = aev[k]; bool on = R(auxt[k].base) & 1; int pin = k ? 6 : 5;
        printf(" | CH%d %s", k ? 6 : 3, on ? "" : k ? ((o >> 6) & 1 ? "fijo +12" : (o >> 8) & 1 ? "fijo -12" : "fijo 0") : ((o >> 5) & 1 ? "fijo 0V" : "fijo alto"));
        size_t n = v.size(); if (!on || n < 3) { if (on) printf("pocos flancos"); v.clear(); continue; }
        size_t m = (n - 1) / 2 * 2; if (m > 40) m = 40; uint64_t T = v[n - 1].t - v[n - 1 - m].t, hi = 0; uint32_t neg = 0;
        for (size_t e = n - 1 - m; e < n - 1; e++) { bool h = k ? (v[e].odr >> 6) & 1 : !((v[e].odr >> pin) & 1); if (h) hi += v[e + 1].t - v[e].t; else if (k && ((v[e].odr >> 8) & 1)) neg++; }
        double per = T / 48e6 / (m / 2); printf("%.3f Hz alto=%.2f%% bajo=%.4f ms neg=%u n=%zu", 1 / per, 100.0 * hi / T, per * 1e3 * (T - hi) / T, neg, n); v.clear();
      }
      printf("\n"); continue;
    }
    if (c.rfind("CH6CHK", 0) == 0) {    // CH6 (PB6) y su compañera (PB8) en el último ciclo: ¿cambian?
      std::lock_guard<std::recursive_mutex> g0(regm); std::lock_guard<std::mutex> g(evm);
      size_t k = evs.size(); int p6 = 0, p8 = 0, t6 = 0; uint32_t n = nsteps;
      for (uint32_t q = 0; k > n && q < n; q++) { uint32_t o = evs[k - n + q].odr; p6 += (o >> 6) & 1; p8 += (o >> 8) & 1; if (q && (((o ^ evs[k - n + q - 1].odr) >> 6) & 1)) t6++; }
      printf("CH6 pasos_PB6_alto=%d pasos_PB8_alto=%d cambios=%d de %u\n", p6, p8, t6, n);
      continue;
    }
    if (c.rfind("IGFCHK", 0) == 0) {    // CH3 (PB5) en el último ciclo: grados donde la salida va a 0 V
      std::lock_guard<std::recursive_mutex> g0(regm); std::lock_guard<std::mutex> g(evm);
      size_t k = evs.size(); uint32_t n = nsteps;
      if (k > n + 2) {
        uint32_t start = (idx + nsteps - (uint32_t)(n % nsteps)) % nsteps; std::string o; int pulses = 0, prev = (evs[k - 1].odr >> 5) & 1;
        for (uint32_t q = 0; q < n; q++) { int b = (evs[k - n + q].odr >> 5) & 1; if (b && !prev) { pulses++; char h[16]; snprintf(h, 16, " %.1f", ((start + q) % n) * (double)cycle / n); o += h; } prev = b; }
        printf("IGF pulsos=%d en grados:%s\n", pulses, o.c_str());
      } else printf("IGF sin pasos\n");
      continue;
    }
    if (c.rfind("MEASURE", 0) == 0) {
      // RPM medida con los últimos pasos generados: ciclo = n pasos
      std::lock_guard<std::recursive_mutex> g0(regm); std::lock_guard<std::mutex> g(evm);
      size_t k = evs.size();
      uint32_t n = nsteps; uint32_t cyc = cycle;
      if (k > n + 2) {
        double dt = (double)(evs[k - 1].t - evs[k - 1 - n].t) / 48e6;          // un ciclo completo
        double rpm = 60.0 / dt * (cyc / 360.0);
        // patrón: reconstruir los bits de canal del último ciclo
        static const int pins[6] = {3, 4, 5, 2, 7, 6};
        std::string got;
        for (size_t e = k - n; e < k; e++) { int b = 0; for (int ch = 0; ch < 6; ch++) if ((evs[e].odr >> pins[ch]) & 1) b |= 1 << ch; char h[3]; snprintf(h, 3, "%02X", b); got += h; }
        // alinear con pat[] (el último evento escrito fue el paso idx-1)
        std::string exp;
        uint32_t start = (idx + nsteps - (uint32_t)(n % nsteps)) % nsteps;
        for (uint32_t q = 0; q < n; q++) { char h[3]; snprintf(h, 3, "%02X", pat[(start + q) % nsteps]); exp += h; }
        // VR bipolar: la pata compañera (PB8, PB9, PB1) va siempre al revés de CH4, CH5, CH6
        static const int part[3] = {1, 9, 8}; int vrok = 1, vrseen = 0;
        for (size_t e = k - n; e < k; e++) for (int c = 0; c < 3; c++) {
          int a = (evs[e].odr >> pins[3 + c]) & 1, b = (evs[e].odr >> part[c]) & 1; if (b) vrseen = 1;
          if (vrb ? (a == b) : b) vrok = 0;
        }
        printf("MEDIDO rpm=%.2f n=%u ciclo=%u patron=%s vr=%s%s\n", rpm, n, cyc, got == exp ? "OK" : "DISTINTO", vrok ? "OK" : "MAL", vrb ? (vrseen ? " bipolar" : " bipolar(sin uso)") : " unipolar");
        if (got != exp) printf("  got=%s\n  exp=%s\n", got.substr(0, 80).c_str(), exp.substr(0, 80).c_str());
      } else printf("MEDIDO sin pasos (%zu)\n", k);
      continue;
    }
    { std::lock_guard<std::mutex> g(rxm); for (char ch : c) rx.push_back(ch); rx.push_back('\n'); }
  }
  wait_sim(200);
  done = true;
  { std::lock_guard<std::mutex> g(txm); fputs(tx.c_str(), stdout); }
  fflush(stdout);
  _exit(0);
}
