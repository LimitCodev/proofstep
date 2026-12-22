import { cleanup, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import sampleText from '../../../fixtures/sample-export.json?raw';
import temptingText from '../../../fixtures/tempting-rewrite.json?raw';
// Loaded by name: its types need Node's, which the app must not see.
const adapt = new URL('../../../src/adapt.ts', import.meta.url).pathname, engine = await import(/* @vite-ignore */ adapt);

export const sample = () => JSON.parse(sampleText);
export const tempting = () => JSON.parse(temptingText);

/** What the server would answer, from the real engine. */
export async function real(name: string, p: any): Promise<any> {
  const data = name === 'verifyBatch' ? { results: p.pairs.map((x: any) => ({ ref: x.ref, proof: engine.verify(x.before, x.after) })), deferred: [] }
    : name === 'analyzeBatch' ? { results: p.items.map((i: any) => engine.analyzeOne(i.ref, i.logic)), deferred: [] } : engine.explain(p.logic);
  return { ok: true, data, engine: 'test', ms: 1 };
}
const h = vi.hoisted(() => ({ invoke: undefined as any }));
vi.mock('@forge/bridge', () => ({ invoke: (n: string, p: unknown) => h.invoke(n, JSON.parse(JSON.stringify(p))), view: { theme: { enable: async () => {} } } }));
export const invoke = vi.fn(real);
h.invoke = invoke;
beforeEach(() => { (globalThis as any).__bridge = { callBridge() {} }; invoke.mockReset().mockImplementation(real); });
afterEach(cleanup);

export async function open(...clicks: string[]) {
  const { App } = await import('../src/App');
  const user = userEvent.setup(), view = render(<App />);
  for (const name of clicks) await user.click(view.getByRole('button', { name }));
  return { user, ...view };
}
export const calls = (name: string) => invoke.mock.calls.filter(([n]) => n === name);
export const jsonFile = (v: unknown, name = 'export.json') => new File([typeof v === 'string' ? v : JSON.stringify(v)], name, { type: 'application/json' });
