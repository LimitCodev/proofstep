// evidence/interpreter/hash.ts - one number and one text for any value, the same in every run.

export function hash(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) { const s = `${p}\u0001`; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}
export const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join()}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`).join()}}` : JSON.stringify(v ?? null);
