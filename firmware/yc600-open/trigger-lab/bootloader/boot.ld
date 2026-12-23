/* Cargador: 8 KB al inicio de la flash. Su RAM empieza en 0x20000100 para no pisar la palabra
   mágica en 0x200000C0 ni la copia de vectores del firmware (0x20000000–0x200000BF). */
MEMORY {
  FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 8K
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
