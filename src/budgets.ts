// src/budgets.ts - how much work one call may ask from the engine, and the answer for numbers it can't hold.
import type { Proof } from '../shared/contracts';

export const VERIFY_BUDGET = 300_000;              // cases per rule. Slowest rule tried: 0.4 s with Wasm, 2.1 s with asm.js
export const ANALYZE_BUDGET = 100_000;             // spent once per rewrite tried. Slowest rule tried: 0.6 s and 3.4 s

export const ROUNDED = { verdict: 'unknown', reason: 'UNSUPPORTED_VALUE', detail: 'a number is too large to compare exactly' } as const satisfies Proof;
