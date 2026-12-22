// src/validate.ts - everything that reaches a function is untrusted: the browser, Rovo and any MCP client can send what they like.
import { LIMITS, type ErrorCode, type Logic } from '../shared/contracts';
import { NotARule } from './adapt';
import { EngineCrash, EngineUnavailable } from './engine';

export class Bad extends Error { constructor(public code: ErrorCode, public ref?: number) { super(code); } }
export const codeOf = (e: unknown): ErrorCode => e instanceof Bad ? e.code : e instanceof NotARule ? 'NOT_A_RULE'
  : e instanceof EngineCrash ? 'ENGINE_CRASH' : e instanceof EngineUnavailable ? 'ENGINE_UNAVAILABLE' : 'INTERNAL';

type Obj = Record<string, unknown>;
const MAX_ITEMS = 2_000;
const MAX_DEPTH = 100;                             // the engine's JSON reader stops at 128, wrapper included
const FORBIDDEN = ['__proto__', 'constructor', 'prototype'];
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

/** Every value with its depth. Iterative: a recursive walk (JSON.stringify included) overflows on hostile nesting. */
function* walk(root: unknown): Generator<[unknown, number]> {
  const stack: [unknown, number][] = [[root, 1]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    yield top;
    const [x, depth] = top;
    if (x && typeof x === 'object') for (const kid of Object.values(x)) stack.push([kid, depth + 1]);
  }
}

/** Returns the size, which is never more than the UTF-8 JSON of the same value. */
export function guard(root: unknown, max: number, ref?: number): number {
  let size = 0;
  for (const [x, depth] of walk(root)) {
    size += typeof x === 'string' ? x.length + 1 : 1;
    if (isObj(x)) for (const k of Object.keys(x)) {
      if (FORBIDDEN.includes(k)) throw new Bad('INVALID_INPUT', ref);
      size += k.length;
    }
    if (depth > MAX_DEPTH || size > max) throw new Bad('INVALID_INPUT', ref);
  }
  return size;
}

/** JSON.parse rounds these, so two different numbers can look equal. */
export function hasRoundedNumber(root: unknown): boolean {
  for (const [x] of walk(root)) if (typeof x === 'number' && Math.abs(x) > Number.MAX_SAFE_INTEGER) return true;
  return false;
}

/** JSON.parse keeps the last of two equal keys. Another reader may keep the first. Only for text that already parsed. */
export function repeatsKey(text: string, root: unknown): boolean {
  let written = 0, kept = 0;
  for (const m of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?/g)) if (m[1]) written++;
  for (const [x] of walk(root)) if (isObj(x)) kept += Object.keys(x).length;
  return written !== kept;
}

function shape(x: unknown, keys: string[], ref?: number): Obj {
  if (!isObj(x) || Object.keys(x).some((k) => !keys.includes(k))) throw new Bad('INVALID_INPUT', ref);
  return x;
}
function envelope(p: unknown, ...keys: string[]): Obj {
  const o = shape(p, ['v', ...keys]);
  if (o.v !== 1) throw new Bad('INVALID_INPUT');
  return o;
}
function logic(x: unknown, ref?: number): Logic {
  if (!isObj(x) || !isObj(x.trigger) || !Array.isArray(x.components)) throw new Bad('NOT_A_RULE', ref);
  shape(x, ['trigger', 'components', 'canOtherRuleTrigger'], ref);
  if (x.canOtherRuleTrigger != null && typeof x.canOtherRuleTrigger !== 'boolean') throw new Bad('INVALID_INPUT', ref);
  return x as unknown as Logic;                    // the engine checks the nodes
}
function list<K extends string>(p: unknown, name: string, keys: K[]): ({ ref: number } & Record<K, Logic>)[] {
  const all = envelope(p, name)[name];
  if (!Array.isArray(all) || !all.length || all.length > MAX_ITEMS) throw new Bad('INVALID_INPUT');
  const seen = new Set<unknown>();
  let left: number = LIMITS.batchBytes;
  return all.map((item: unknown) => {
    const o = shape(item, ['ref', ...keys]), ref = o.ref as number;
    // Two results with one ref could put a verdict on the wrong rule.
    if (!Number.isSafeInteger(ref) || ref < 0 || seen.has(ref)) throw new Bad('INVALID_INPUT');
    seen.add(ref);
    left -= guard(o, left, ref);
    return { ref, ...Object.fromEntries(keys.map((k) => [k, logic(o[k], ref)])) } as { ref: number } & Record<K, Logic>;
  });
}

export const analyzeInput = (p: unknown) => list(p, 'items', ['logic']);
export const verifyInput = (p: unknown) => list(p, 'pairs', ['before', 'after']);
export const explainInput = (p: unknown): Logic => {
  const l = envelope(p, 'logic').logic;
  guard(l, LIMITS.batchBytes);
  return logic(l);
};
export const healthInput = (p: unknown): void => { envelope(p); };
