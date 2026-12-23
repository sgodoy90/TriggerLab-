"""Emulador mínimo de Cortex-M0 (ARMv6-M, Thumb) + periféricos del STM32F030 usados por Trigger Lab.

Sirve para ejecutar el código ARM REAL del cargador y del firmware (no una recompilación para PC) y
comprobar lo que el simulador en C no puede: el salto del cargador al firmware, la tabla de vectores
copiada a la RAM (el M0 no tiene VTOR), las interrupciones por esa tabla, el reinicio por software y la
escritura de la flash.

Uso desde Python:
    sim = Stm32(); sim.load_hex('trigger-lab-completo.hex'); sim.reset(); sim.run_until(lambda: b'TLBOOT' in sim.tx)
"""
import struct

M32 = 0xFFFFFFFF


def sx(v, bits):
    v &= (1 << bits) - 1
    return v - (1 << bits) if v >> (bits - 1) else v


class Fault(Exception):
    pass


class Stm32:
    FLASH, SRAM = 0x08000000, 0x20000000

    def __init__(self):
        self.flash = bytearray(b'\xff' * 0x10000)
        self.sram = bytearray(0x2000)
        self.tx = bytearray()
        self.rx = bytearray()
        self.keys_ok_stop = False
        self.lcd_bytes = 0
        self.erases = 0
        self.isr_count = {15: 0, 32: 0, 43: 0}
        self.instr = 0
        self.tick_every = 2000
        self.power_on()

    # ---------- reinicios ----------
    def power_on(self):
        self.p = {}
        self.p[0x40022010] = 0x80                   # FLASH_CR: bloqueada
        self.flash_keys = 0
        self.mem_mode = 0
        self.nvic_en = 0
        self.nvic_pend = 0
        self.systick_cnt = 0

    def reset(self):
        self.power_on()
        self.r = [0] * 16
        self.N = self.Z = self.C = self.V = 0
        self.ipsr = 0
        self.primask = 0
        self.r[13] = self.rd32(0)
        self.r[15] = self.rd32(4) & ~1
        self.resets = getattr(self, 'resets', -1) + 1

    def load_hex(self, path):
        upper = 0
        for line in open(path):
            line = line.strip()
            if not line.startswith(':'):
                continue
            b = bytes.fromhex(line[1:])
            n, a, t = b[0], (b[1] << 8) | b[2], b[3]
            if t == 4:
                upper = (b[4] << 8) | b[5]
            elif t == 0:
                addr = (upper << 16) | a
                off = addr - self.FLASH
                self.flash[off:off + n] = b[4:4 + n]

    # ---------- memoria ----------
    def _map(self, a):
        if a < 0x10000:
            return (self.sram, a) if self.mem_mode == 3 else (self.flash, a)
        if self.FLASH <= a < self.FLASH + 0x10000:
            return self.flash, a - self.FLASH
        if self.SRAM <= a < self.SRAM + 0x2000:
            return self.sram, a - self.SRAM
        return None, a

    def rd(self, a, n):
        buf, o = self._map(a)
        if buf is not None:
            return int.from_bytes(buf[o:o + n], 'little')
        return self.prd(a & ~3, n, a & 3)

    def wr(self, a, v, n):
        buf, o = self._map(a)
        if buf is self.sram:
            buf[o:o + n] = (v & ((1 << (8 * n)) - 1)).to_bytes(n, 'little')
            return
        if buf is self.flash:
            self.flash_prog(o, v, n)
            return
        if buf is None:
            self.pwr(a, v, n)

    def rd32(self, a): return self.rd(a, 4)

    # ---------- flash ----------
    def flash_prog(self, o, v, n):
        cr = self.p.get(0x40022010, 0x80)
        if cr & 0x80 or not cr & 1:
            raise Fault(f'escritura a flash sin PG/desbloqueo en {o + self.FLASH:08X}')
        if n != 2:
            raise Fault('la flash del F0 se programa por medias palabras')
        old = int.from_bytes(self.flash[o:o + 2], 'little')
        if old != 0xFFFF:
            self.p[0x4002200C] = self.p.get(0x4002200C, 0) | 4      # PGERR
            return
        self.flash[o:o + 2] = (v & 0xFFFF).to_bytes(2, 'little')
        self.p[0x4002200C] = self.p.get(0x4002200C, 0) | 0x20       # EOP

    # ---------- periféricos ----------
    def gpio_idr(self, base):
        moder = self.p.get(base, 0); odr = self.p.get(base + 0x14, 0); pupd = self.p.get(base + 0x0C, 0)
        v = 0
        for n in range(16):
            mode = (moder >> (2 * n)) & 3
            if mode == 1:
                lvl = (odr >> n) & 1
            else:
                lvl = 1 if ((pupd >> (2 * n)) & 3) != 2 else 0
            if self.keys_ok_stop and ((base == 0x48000000 and n == 7) or (base == 0x48000400 and n == 0)):
                lvl = 0
            v |= lvl << n
        return v

    def prd(self, a, n, sub):
        if a == 0x40021000: v = self.p.get(a, 0) | (1 << 25) | 2
        elif a == 0x40021004: c = self.p.get(a, 0); v = (c & ~0xC) | ((c & 3) << 2)
        elif a == 0x4001381C: v = (1 << 7) | (1 << 6) | ((1 << 5) if self.rx else 0)
        elif a == 0x40013824:
            v = self.rx.pop(0) if self.rx else 0
            self._usart_irq()
        elif a == 0x40003808: v = 2
        elif a == 0x4002200C: v = self.p.get(a, 0) & ~1
        elif a in (0x48000010, 0x48000410, 0x48000810, 0x48001410): v = self.gpio_idr(a - 0x10)
        elif a == 0xE000E100: v = self.nvic_en
        else: v = self.p.get(a, 0)
        return (v >> (8 * sub)) & ((1 << (8 * n)) - 1)

    def pwr(self, a, v, n):
        sub = a & 3; a &= ~3
        if n < 4:
            old = self.p.get(a, 0); mask = ((1 << (8 * n)) - 1) << (8 * sub)
            full = (old & ~mask) | ((v << (8 * sub)) & mask)
        else:
            full = v
        if a == 0x40013828:
            self.tx.append(v & 0xFF); return
        if a == 0x4000380C:
            self.lcd_bytes += 1; return
        if a == 0x40022004:
            self.flash_keys = (self.flash_keys << 32 | v) & 0xFFFFFFFFFFFFFFFF
            if self.flash_keys == 0x45670123CDEF89AB:
                self.p[0x40022010] = self.p.get(0x40022010, 0x80) & ~0x80
            return
        if a == 0x4002200C:
            self.p[a] = self.p.get(a, 0) & ~(full & 0x34); return
        if a == 0x40022010:
            if self.p.get(a, 0x80) & 0x80 and not full & 0x80:
                full |= 0x80                                   # LOCK solo se quita con las llaves
            self.p[a] = full
            if full & (1 << 6) and full & 2 and not full & 0x80:
                ar = self.p.get(0x40022014, 0); o = (ar - self.FLASH) & ~1023
                if o < 0x2000:
                    raise Fault(f'se intentó borrar el cargador ({ar:08X})')
                self.flash[o:o + 1024] = b'\xff' * 1024; self.erases += 1
                self.p[a] = full & ~(1 << 6)
                self.p[0x4002200C] = self.p.get(0x4002200C, 0) | 0x20
            return
        if a in (0x48000018, 0x48000418, 0x48000818, 0x48001418):
            old = self.p.get(a - 4, 0); odr = old | (full & 0xFFFF); odr &= ~(full >> 16); self.p[a - 4] = odr
            if a == 0x48000018 and (old ^ odr) & 1: self.pa0_edges = getattr(self, 'pa0_edges', 0) + 1
            return
        if a == 0x40010000:
            self.mem_mode = full & 3; self.p[a] = full; return
        if a == 0xE000E100: self.nvic_en |= full; return
        if a == 0xE000E180: self.nvic_en &= ~full; return
        if a == 0xE000E280: self.nvic_pend &= ~full; return
        if a == 0xE000ED0C and (full >> 16) == 0x05FA and full & 4:
            raise ResetRequest()
        self.p[a] = full
        if a == 0x4001380C or a == 0x40013800:
            self._usart_irq()

    def _usart_irq(self):
        if self.rx and self.p.get(0x40013800, 0) & (1 << 5):
            self.nvic_pend |= 1 << 27

    # ---------- excepciones ----------
    def exc_enter(self, num):
        sp = self.r[13]
        align = sp & 4
        sp = (sp - 32) & ~7
        xpsr = (self.N << 31) | (self.Z << 30) | (self.C << 29) | (self.V << 28) | (1 << 24) | self.ipsr | (align << 7)
        for i, v in enumerate([self.r[0], self.r[1], self.r[2], self.r[3], self.r[12], self.r[14], self.r[15], xpsr]):
            self.wr(sp + 4 * i, v, 4)
        self.r[13] = sp
        self.r[14] = 0xFFFFFFF9
        self.ipsr = num
        vec = self.rd32(4 * num)
        if not vec:
            raise Fault(f'vector {num} vacío (¿tabla no copiada a la RAM?)')
        self.r[15] = vec & ~1
        self.isr_count[num] = self.isr_count.get(num, 0) + 1

    def exc_return(self):
        sp = self.r[13]
        f = [self.rd32(sp + 4 * i) for i in range(8)]
        self.r[0], self.r[1], self.r[2], self.r[3], self.r[12], self.r[14], pc, xpsr = f
        self.r[15] = pc & ~1
        self.N, self.Z, self.C, self.V = (xpsr >> 31) & 1, (xpsr >> 30) & 1, (xpsr >> 29) & 1, (xpsr >> 28) & 1
        self.ipsr = xpsr & 0x3F
        self.r[13] = sp + 32 + (4 if xpsr & (1 << 9) else 0)

    def branch(self, v):
        if v >= 0xFFFFFFF0:
            self.exc_return()
        else:
            self.r[15] = v & ~1

    def poll_irq(self):
        if self.primask or self.ipsr:
            return
        st = self.p.get(0xE000E010, 0)
        if st & 3 == 3:
            self.systick_cnt += 1
            if self.systick_cnt >= self.tick_every:
                self.systick_cnt = 0
                self.exc_enter(15)
                return
        tim3 = self.p.get(0x40000400, 0) & 1 and self.p.get(0x4000040C, 0) & 1
        if tim3 and self.instr % 3000 == 0:
            self.p[0x40000410] = 1                     # actualización (UIF)
            self.nvic_pend |= 1 << 16
        cc = self.p.get(0x4000040C, 0) & 6
        if tim3 and cc and self.instr % 3000 == 1500:
            self.p[0x40000410] = self.p.get(0x40000410, 0) | cc     # comparadores (flanco de leva en medio del paso)
            self.nvic_pend |= 1 << 16
        if self.rx and self.p.get(0x40013800, 0) & (1 << 5):
            self.nvic_pend |= 1 << 27
        # TIM14 (PA0 oscilando): alterna actualización (SR=1) y comparación (SR=2)
        if self.p.get(0x40002000, 0) & 1 and self.p.get(0x4000200C, 0) & 3 and self.instr % 1000 == 500:
            self.t14 = getattr(self, 't14', 0) ^ 1
            self.p[0x40002010] = 1 if self.t14 else 2
            self.nvic_pend |= 1 << 19
        pend = self.nvic_pend & self.nvic_en
        for irq in (16, 19, 27):
            if pend & (1 << irq):
                self.nvic_pend &= ~(1 << irq)
                if irq == 27 and not self.rx:
                    continue
                self.exc_enter(16 + irq)
                return

    # ---------- núcleo ----------
    def setnz(self, v):
        v &= M32; self.N = v >> 31; self.Z = 1 if v == 0 else 0
        return v

    def addc(self, x, y, c):
        r = x + y + c
        res = r & M32
        self.C = 1 if r > M32 else 0
        self.V = 1 if ((x ^ res) & (y ^ res)) >> 31 else 0
        return self.setnz(res)

    def cond(self, c):
        N, Z, C, V = self.N, self.Z, self.C, self.V
        return [Z, not Z, C, not C, N, not N, V, not V, C and not Z, (not C) or Z, N == V, N != V, (not Z) and N == V, Z or N != V, True][c]

    def step(self):
        r = self.r
        pc = r[15]
        h = self.rd(pc, 2)
        r[15] = pc + 2
        P = pc + 4                                           # valor de PC al leerlo
        self.instr += 1
        t5 = h >> 11
        if t5 < 3:
            op, imm, rm, rd = t5, (h >> 6) & 31, r[(h >> 3) & 7], h & 7
            if op == 0:
                if imm: self.C = (rm >> (32 - imm)) & 1; v = rm << imm
                else: v = rm
            elif op == 1:
                imm = imm or 32; self.C = (rm >> (imm - 1)) & 1; v = rm >> imm if imm < 32 else 0
            else:
                imm = imm or 32; self.C = (rm >> (imm - 1)) & 1 if imm < 32 else rm >> 31
                v = (sx(rm, 32) >> min(imm, 31)) & M32
            r[rd] = self.setnz(v)
        elif t5 == 3:
            rn, rd = r[(h >> 3) & 7], h & 7
            x = (h >> 6) & 7 if h & 0x400 else r[(h >> 6) & 7]
            r[rd] = self.addc(rn, (~x) & M32, 1) if h & 0x200 else self.addc(rn, x, 0)
        elif t5 < 8:
            op, rd, imm = t5 & 3, (h >> 8) & 7, h & 0xFF
            if op == 0: r[rd] = self.setnz(imm)
            elif op == 1: self.addc(r[rd], (~imm) & M32, 1)
            elif op == 2: r[rd] = self.addc(r[rd], imm, 0)
            else: r[rd] = self.addc(r[rd], (~imm) & M32, 1)
        elif h >> 10 == 0x10:
            op, rm, rd = (h >> 6) & 15, r[(h >> 3) & 7], h & 7
            a = r[rd]
            if op == 0: r[rd] = self.setnz(a & rm)
            elif op == 1: r[rd] = self.setnz(a ^ rm)
            elif op in (2, 3, 4, 7):
                s = rm & 0xFF; v = a
                if s:
                    if op == 2:
                        if s < 32: self.C = (a >> (32 - s)) & 1; v = a << s
                        else: self.C = a & 1 if s == 32 else 0; v = 0
                    elif op == 3:
                        if s < 32: self.C = (a >> (s - 1)) & 1; v = a >> s
                        else: self.C = a >> 31 if s == 32 else 0; v = 0
                    elif op == 4:
                        if s < 32: self.C = (a >> (s - 1)) & 1; v = (sx(a, 32) >> s) & M32
                        else: self.C = a >> 31; v = M32 if a >> 31 else 0
                    else:
                        s &= 31
                        v = ((a >> s) | (a << (32 - s))) & M32 if s else a
                        self.C = v >> 31
                r[rd] = self.setnz(v)
            elif op == 5: r[rd] = self.addc(a, rm, self.C)
            elif op == 6: r[rd] = self.addc(a, (~rm) & M32, self.C)
            elif op == 8: self.setnz(a & rm)
            elif op == 9: r[rd] = self.addc(0, (~rm) & M32, 1)
            elif op == 10: self.addc(a, (~rm) & M32, 1)
            elif op == 11: self.addc(a, rm, 0)
            elif op == 12: r[rd] = self.setnz(a | rm)
            elif op == 13: r[rd] = self.setnz(a * rm)
            elif op == 14: r[rd] = self.setnz(a & ~rm)
            else: r[rd] = self.setnz(~rm)
        elif h >> 10 == 0x11:
            op, rmi, rdn = (h >> 8) & 3, (h >> 3) & 15, ((h >> 4) & 8) | (h & 7)
            rm = P if rmi == 15 else r[rmi]
            if op == 0:
                v = ((P if rdn == 15 else r[rdn]) + rm) & M32
                if rdn == 15: self.branch(v)
                else: r[rdn] = v
            elif op == 1: self.addc(P if rdn == 15 else r[rdn], (~rm) & M32, 1)
            elif op == 2:
                if rdn == 15: self.branch(rm)
                else: r[rdn] = rm
            else:
                if h & 0x80: r[14] = (pc + 2) | 1
                self.branch(rm)
        elif t5 == 9:
            r[(h >> 8) & 7] = self.rd32(((P & ~3) + (h & 0xFF) * 4))
        elif h >> 12 == 5:
            op, a, rt = (h >> 9) & 7, (r[(h >> 6) & 7] + r[(h >> 3) & 7]) & M32, h & 7
            if op == 0: self.wr(a, r[rt], 4)
            elif op == 1: self.wr(a, r[rt], 2)
            elif op == 2: self.wr(a, r[rt], 1)
            elif op == 3: r[rt] = sx(self.rd(a, 1), 8) & M32
            elif op == 4: r[rt] = self.rd(a, 4)
            elif op == 5: r[rt] = self.rd(a, 2)
            elif op == 6: r[rt] = self.rd(a, 1)
            else: r[rt] = sx(self.rd(a, 2), 16) & M32
        elif h >> 13 == 3:
            byte, load, imm, rn, rt = (h >> 12) & 1, (h >> 11) & 1, (h >> 6) & 31, (h >> 3) & 7, h & 7
            n = 1 if byte else 4
            a = (r[rn] + imm * n) & M32
            if load: r[rt] = self.rd(a, n)
            else: self.wr(a, r[rt], n)
        elif h >> 12 == 8:
            load, imm, rn, rt = (h >> 11) & 1, (h >> 6) & 31, (h >> 3) & 7, h & 7
            a = (r[rn] + imm * 2) & M32
            if load: r[rt] = self.rd(a, 2)
            else: self.wr(a, r[rt], 2)
        elif h >> 12 == 9:
            a = (r[13] + (h & 0xFF) * 4) & M32; rt = (h >> 8) & 7
            if h & 0x800: r[rt] = self.rd(a, 4)
            else: self.wr(a, r[rt], 4)
        elif h >> 12 == 10:
            rd = (h >> 8) & 7
            r[rd] = ((r[13] if h & 0x800 else (P & ~3)) + (h & 0xFF) * 4) & M32
        elif h >> 12 == 11:
            if h & 0xFF00 == 0xB000:
                d = (h & 0x7F) * 4
                r[13] = (r[13] - d if h & 0x80 else r[13] + d) & M32
            elif h & 0xFF00 == 0xB200:
                op, rm, rd = (h >> 6) & 3, r[(h >> 3) & 7], h & 7
                r[rd] = [sx(rm, 16) & M32, sx(rm, 8) & M32, rm & 0xFFFF, rm & 0xFF][op]
            elif h & 0xFE00 == 0xB400:
                regs = [i for i in range(8) if h & (1 << i)] + ([14] if h & 0x100 else [])
                sp = r[13] - 4 * len(regs)
                for i, rg in enumerate(regs): self.wr(sp + 4 * i, r[rg], 4)
                r[13] = sp
            elif h & 0xFE00 == 0xBC00:
                regs = [i for i in range(8) if h & (1 << i)]
                sp = r[13]
                for i, rg in enumerate(regs): r[rg] = self.rd32(sp + 4 * i)
                sp += 4 * len(regs)
                if h & 0x100:
                    v = self.rd32(sp); sp += 4; r[13] = sp; self.branch(v)
                else:
                    r[13] = sp
            elif h & 0xFFE8 == 0xB660:
                self.primask = 1 if h & 0x10 else 0
            elif h & 0xFF00 == 0xBA00:
                op, rm, rd = (h >> 6) & 3, r[(h >> 3) & 7], h & 7
                if op == 0: r[rd] = int.from_bytes(rm.to_bytes(4, 'little'), 'big')
                elif op == 1: r[rd] = ((rm & 0x00FF00FF) << 8 | (rm >> 8) & 0x00FF00FF) & M32
                else: r[rd] = sx(((rm & 0xFF) << 8) | ((rm >> 8) & 0xFF), 16) & M32
            elif h & 0xFF00 == 0xBF00:
                pass
            elif h & 0xFF00 == 0xBE00:
                raise Fault(f'BKPT en {pc:08X}')
            else:
                raise Fault(f'instrucción misc desconocida {h:04X} en {pc:08X}')
        elif h >> 12 == 12:
            load, rn, lst = (h >> 11) & 1, (h >> 8) & 7, h & 0xFF
            a = r[rn]; regs = [i for i in range(8) if lst & (1 << i)]
            for i, rg in enumerate(regs):
                if load: r[rg] = self.rd32(a + 4 * i)
                else: self.wr(a + 4 * i, r[rg], 4)
            if not (load and lst & (1 << rn)):
                r[rn] = (a + 4 * len(regs)) & M32
        elif h >> 12 == 13:
            c = (h >> 8) & 15
            if c == 15: raise Fault(f'SVC en {pc:08X}')
            if c == 14: raise Fault(f'UDF en {pc:08X}')
            if self.cond(c): r[15] = (P + sx(h & 0xFF, 8) * 2) & M32
        elif t5 == 28:
            r[15] = (P + sx(h & 0x7FF, 11) * 2) & M32
        elif t5 == 30:
            h2 = self.rd(pc + 2, 2); r[15] = pc + 4
            if h2 & 0xD000 == 0xD000:
                S = (h >> 10) & 1; j1 = (h2 >> 13) & 1; j2 = (h2 >> 11) & 1
                i1 = 1 - (j1 ^ S); i2 = 1 - (j2 ^ S)
                imm = sx((S << 24) | (i1 << 23) | (i2 << 22) | ((h & 0x3FF) << 12) | ((h2 & 0x7FF) << 1), 25)
                r[14] = (pc + 4) | 1
                r[15] = (pc + 4 + imm) & M32
            elif h & 0xFFF0 == 0xF380:
                sysm, v = h2 & 0xFF, r[h & 15]
                if sysm == 8: r[13] = v & ~3
                elif sysm == 16: self.primask = v & 1
            elif h == 0xF3EF:
                sysm = h2 & 0xFF
                r[(h2 >> 8) & 15] = {8: r[13], 16: self.primask, 5: self.ipsr}.get(sysm, 0)
            elif h == 0xF3BF:
                pass
            else:
                raise Fault(f'instrucción de 32 bits desconocida {h:04X} {h2:04X} en {pc:08X}')
        else:
            raise Fault(f'instrucción desconocida {h:04X} en {pc:08X}')
        r[15] &= M32

    def run_until(self, cond, max_instr=40_000_000, tick_every=2000):
        self.tick_every = tick_every
        start = self.instr
        while self.instr - start < max_instr:
            for _ in range(500):
                try:
                    self.poll_irq()
                    self.step()
                except ResetRequest:
                    self.reset()
            if cond():
                return True
        return False


class ResetRequest(Exception):
    pass
