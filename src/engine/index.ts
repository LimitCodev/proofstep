import WASM_B64 from './wasm-bytes';

interface Exports { memory: WebAssembly.Memory; alloc(n: number): number; dealloc(p: number, n: number): void; engine_run(p: number, n: number): number }
let ex: Exports | undefined;                       // compiled code only; never customer data
export let backend: 'wasm' | 'asmjs' = 'wasm';

function load(): Exports {
  if (ex) return ex;
  if (process.env.PROOFSTEP_ENGINE !== 'asmjs') {
    try {
      ex = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(WASM_B64, 'base64')), {}).exports as unknown as Exports;
      backend = 'wasm';
      return ex;
    } catch (e) { console.error('wasm unavailable, using asm.js', (e as Error).name); }
  }
  backend = 'asmjs';
  try {
    delete require.cache[require.resolve('./asm')]; // after a crash the cached module still holds the broken memory
    return (ex = require('./asm') as Exports);      // lazy: parsed only if Wasm fails
  } catch (e) { throw new EngineUnavailable((e as Error).name); }
}

export class EngineCrash extends Error {}
export class EngineUnavailable extends Error {}

export function engine<T>(input: unknown): T {
  const e = load();
  const bytes = new TextEncoder().encode(JSON.stringify(input));
  try {
    const p = e.alloc(bytes.length);
    new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes);
    const q = e.engine_run(p, bytes.length) >>> 0;                 // points to [u32 LE length][json bytes]
    const n = new DataView(e.memory.buffer).getUint32(q, true);
    const out = new TextDecoder().decode(new Uint8Array(e.memory.buffer, q + 4, n));
    e.dealloc(q, n + 4); e.dealloc(p, bytes.length);
    return JSON.parse(out) as T;
  } catch (err) {
    ex = undefined;                                                // a trap may leave the instance poisoned
    throw new EngineCrash((err as Error).name);
  }
}
