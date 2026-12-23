#!/bin/sh
# Compila con clang/lld (no requiere arm-none-eabi-gcc). Salida: trigger-lab.bin / .hex
set -e
cd "$(dirname "$0")"
clang --target=thumbv6m-none-eabi -mcpu=cortex-m0 -mthumb -Os -ffreestanding -fno-builtin -nostdlib \
      -ffunction-sections -fdata-sections -Wall -Wextra -c main.c -o main.o
ld.lld -T stm32f030c8.ld --gc-sections main.o -o trigger-lab.elf
llvm-objcopy -O binary trigger-lab.elf trigger-lab.bin
llvm-objcopy -O ihex   trigger-lab.elf trigger-lab.hex
ls -l trigger-lab.bin
