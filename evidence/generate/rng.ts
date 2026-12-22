// evidence/generate/rng.ts - seeded choices.

/** mulberry32: small, seeded and good enough to pick test cases. */
export class Rng {
  constructor(private s: number) {}
  next(): number { let t = (this.s = (this.s + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(n: number): number { return Math.floor(this.next() * n); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(l: readonly T[]): T { return l[this.int(l.length)]; }
}
export const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
