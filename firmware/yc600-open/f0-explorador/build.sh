#!/bin/sh
# Compila con clang/lld (no requiere arm-none-eabi-gcc). Salida: yc600-f0-explorador.bin / .hex
set -e
cd "$(dirname "$0")"
clang --target=thumbv6m-none-eabi -mcpu=cortex-m0 -mthumb -Os -ffreestanding -fno-builtin -nostdlib \
      -ffunction-sections -fdata-sections -Wall -Wextra -c main.c -o main.o
ld.lld -T stm32f030c8.ld --gc-sections main.o -o yc600-f0-explorador.elf
llvm-objcopy -O binary yc600-f0-explorador.elf yc600-f0-explorador.bin
llvm-objcopy -O ihex   yc600-f0-explorador.elf yc600-f0-explorador.hex
ls -l yc600-f0-explorador.bin
