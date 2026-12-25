// Banco de pruebas en PC para F1: registros del STM32F030 simulados (RCC, GPIO, USART1, TIM3, NVIC)
// + EEPROM AT24C512 por I2C en PF7/PF6 con los patrones en el formato del YC600.
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <map>
#include <deque>
#include <vector>
uint32_t sim_read(uint32_t a);
void sim_write(uint32_t a, uint32_t v);
struct RegRef {
  uint32_t a;
  operator uint32_t() const { return sim_read(a); }
  RegRef &operator=(uint32_t v) { sim_write(a, v); return *this; }
  RegRef &operator|=(uint32_t v) { sim_write(a, sim_read(a) | v); return *this; }
  RegRef &operator&=(uint32_t v) { sim_write(a, sim_read(a) & v); return *this; }
};
#define REG(a) (RegRef{(uint32_t)(a)})
#define REG8(a) (RegRef{(uint32_t)(a)})
#define SIM 1
void sim_idle();
#define SIM_IDLE() sim_idle()
#define main fw_main
uint32_t _estack, _sidata, _sdata, _edata, _sbss, _ebss;
