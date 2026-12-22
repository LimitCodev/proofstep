import { cleanup, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import sampleText from '../../../fixtures/sample-export.json?raw';
import temptingText from '../../../fixtures/tempting-rewrite.json?raw';
// Loaded by name: its types need Node's, which the app must not see.
const path = new URL('../../../src/resolvers.ts', import.meta.url).pathname, server = (await import(/* @vite-ignore */ path)).handlers();

export const sample = () => JSON.parse(sampleText);
export const tempting = () => JSON.parse(temptingText);

/** What the server would answer, from the app's own resolvers. */
export const real = async (name: string, payload: any): Promise<any> => server[name]({ payload });
const h = vi.hoisted(() => ({ invoke: undefined as any }));
vi.mock('@forge/bridge', () => ({ invoke: (n: string, p: unknown) => h.invoke(n, JSON.parse(JSON.stringify(p))), view: { theme: { enable: async () => {} } } }));
export const invoke = vi.fn(real);
h.invoke = invoke;
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); (globalThis as any).__bridge = { callBridge() {} }; invoke.mockReset().mockImplementation(real); });
afterEach(cleanup);

export async function open(...clicks: string[]) {
  const { App } = await import('../src/App');
  const user = userEvent.setup(), view = render(<App />);
  for (const name of clicks) await user.click(view.getByRole('button', { name }));
  return { user, ...view };
}
export const calls = (name: string) => invoke.mock.calls.filter(([n]) => n === name);
export const jsonFile = (v: unknown, name = 'export.json') => new File([typeof v === 'string' ? v : JSON.stringify(v)], name, { type: 'application/json' });
