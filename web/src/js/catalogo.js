// SPDX-License-Identifier: GPL-3.0-or-later
// Cómo se ordena la biblioteca. Lo usan la página y el servidor, para que las dos cosas digan lo mismo.
// Cada marca con los otros nombres con que la gente la escribe.
const M = `Acura|Alfa Romeo|Aston Martin|Audi|BAIC|Baojun|Bentley|BMW|Brilliance|Buick|BYD|Cadillac|Case|Caterpillar=cat|Changan=chana|Chery|Chevrolet=chevy,chev,gm|Chrysler|Citroën|Cummins|Dacia|Daewoo|DAF|Daihatsu|Detroit Diesel=detroit|Dodge|Dongfeng=dfm,dfsk|Ducati|FAW|Ferrari|Fiat|Ford|Foton|Freightliner|GAC|Geely|Genesis|GMC|Great Wall=greatwall,gwm|Haima|Harley-Davidson=harley|Haval|Hino|Honda|Hummer|Hyundai|Infiniti|International=navistar|Isuzu|Iveco|JAC|Jaguar|Jeep|Jetour|JMC|John Deere=deere|Kawasaki|Kenworth|Kia|Komatsu|KTM|Kubota|Lada=vaz|Lamborghini|Lancia|Land Rover=landrover,range rover|Lexus|Lifan|Lincoln|Mack|Mahindra|MAN|Maserati|Mazda|Mercedes-Benz=mercedes,mb,benz|MG|Mini|Mitsubishi=mitsu|Nissan=datsun|Oldsmobile|Opel|Perkins|Peterbilt|Peugeot|Pontiac|Porsche|Proton|RAM|Renault|Rover|Saab|Samsung|Saturn|Scania|Scion|SEAT|Škoda|Smart|SsangYong|Subaru|Suzuki|Tata|Tesla|Toyota|UAZ|Volkswagen=vw|Volvo|Wuling|Yamaha|Yuchai`;
const plano = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export const MARCAS = M.split('|').map(x => x.split('=')[0]);
const POR = new Map(M.split('|').flatMap(x => { const [n, o] = x.split('='); return [n, ...(o ? o.split(',') : [])].map(k => [plano(k), n]); }));
// «vw», «VOLKSWAGEN» y «Volkswagen» son la misma; una que no está en la lista se acepta tal cual, con mayúscula inicial
export const marca = s => { const t = String(s || '').replace(/[|]/g, ' ').replace(/\s+/g, ' ').trim(); return POR.get(plano(t)) || (t ? t[0].toUpperCase() + t.slice(1) : ''); };
export const conocida = s => POR.has(plano(s));
// 4AFE, 4a-fe y 4A FE son el mismo motor
export const motorClave = s => plano(s);
export const GEN = '~';                 // «~» va después de las letras: las genéricas y los de varios motores quedan al final
export const ficha = t => t.generica ? `${GEN}|${String(t.rueda || '').toLowerCase().replace('+ cam ', '+ leva ')}` : `${plano(marca(t.marca))}|${t.motor === VARIOS ? GEN : motorClave(t.motor)}`;
export const VARIOS = 'Varios motores';
// «1995», «1995-1998» o vacío → [desde, hasta]; null si no se entiende
export function anios(s) {
  const t = String(s || '').trim(); if (!t) return [null, null];
  const m = t.match(/^((?:19|20)\d\d)(?:\s*(?:-|–|a|al|to)\s*((?:19|20)\d\d))?$/); if (!m) return null;
  const a = +m[1], b = +(m[2] || a); return a <= b ? [a, b] : [b, a];
}
// el mismo patrón girado es el mismo trigger: se guarda la lectura que queda primera de todas las vueltas posibles
// no depende de por qué salidas va cada señal: el mismo trigger en Hall, en magnético o en las dos es uno solo
export function firma(p) {
  const par = [1, 2, 4].map(m => { const a = p.d.some(v => v >> 3 & m), b = p.d.some(v => v & m); return a !== b ? m : 0; }).reduce((x, m) => x | m, 0);
  const d = p.d.map(v => { const x = (v | v >> 3) & par; return v | x | x << 3; }), n = d.length; let b = 0;
  for (let i = 1; i < n; i++) for (let k = 0; k < n; k++) { const x = d[(i + k) % n] - d[(b + k) % n]; if (x) { if (x < 0) b = i; break; } }
  return p.cycle + ':' + d.map((_, k) => d[(b + k) % n]).join(',');
}
// Vehículo de los patrones que ya trae Trigger Lab; los que no están aquí son genéricos
export const DE = {
  gdi16: { marca: 'Hyundai', motor: '1.6 GDI (G4FD)', modelo: 'Veloster, Accent; Kia Soul' }, r20a3: { marca: 'Honda', motor: 'R20A3', modelo: 'Accord 8' }, jl486: { marca: 'Changan', motor: 'JL486ZQ2', modelo: 'CS75', anio: '2013' },
  '4afe': { marca: 'Toyota', motor: '4A-FE', modelo: 'Corolla, Tercel' }, ne24g1: { marca: 'Toyota', motor: VARIOS }, ne24g4: { marca: 'Toyota', motor: VARIOS }, ne24g2: { marca: 'Toyota', motor: VARIOS },
  honda24: { marca: 'Honda', motor: VARIOS }, honda16: { marca: 'Honda', motor: VARIOS, anio: '1988-1991' },
};
