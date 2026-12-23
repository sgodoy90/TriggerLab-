#!/bin/sh
# Compila el cargador: boot.bin / boot.hex (8 KB en 0x08000000)
set -e
cd "$(dirname "$0")"
clang --target=thumbv6m-none-eabi -mcpu=cortex-m0 -mthumb -Os -ffreestanding -fno-builtin -nostdlib \
      -ffunction-sections -fdata-sections -Wall -Wextra -c boot.c -o boot.o
ld.lld -T boot.ld --gc-sections boot.o -o boot.elf
llvm-objcopy -O binary boot.elf boot.bin
llvm-objcopy -O ihex boot.elf boot.hex
rm -f boot.o
ls -l boot.bin
