/* STM32F030C8 con el cargador Trigger Lab: el firmware vive en 0x08002000 (55 KB).
   0x08000000–0x08001FFF = cargador, 0x0800FC00 = registro de validez.
   RAM: 0x20000000–0x200000BF = copia de la tabla de vectores (el M0 no tiene VTOR),
   0x200000C0 = palabra mágica para entrar al cargador; el firmware usa desde 0x20000100. */
MEMORY {
  FLASH (rx)  : ORIGIN = 0x08002000, LENGTH = 0xDC00
  RAM   (rwx) : ORIGIN = 0x20000100, LENGTH = 8K - 0x100
}
ENTRY(Reset_Handler)
_estack = 0x20002000;
SECTIONS {
  .isr_vector : { KEEP(*(.isr_vector)) } > FLASH
  .text : { *(.text*) *(.rodata*) . = ALIGN(4); } > FLASH
  _sidata = LOADADDR(.data);
  .data : { _sdata = .; *(.data*) . = ALIGN(4); _edata = .; } > RAM AT > FLASH
  .bss (NOLOAD) : { _sbss = .; *(.bss*) *(COMMON) . = ALIGN(4); _ebss = .; } > RAM
}
