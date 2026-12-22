// The only file that talks to the server side of the app.
import type { ErrorCode, Reply, Resolvers } from '../../../shared/contracts';

type Data<K extends keyof Resolvers> = Resolvers[K]['out'] extends Reply<infer T> ? T : never;
export class CallFailed extends Error {
  constructor(readonly code: ErrorCode | 'NO_REPLY', readonly ref?: number) { super(code); }
}

const REPLY_MS = 30_000; // the function itself stops at 25 s
const outsideJira = () => !(globalThis as { __bridge?: unknown }).__bridge;

// @forge/bridge throws when it is imported outside Jira, so it is always imported on demand.
async function send(name: string, payload: object): Promise<unknown> {
  if (import.meta.env.DEV && outsideJira()) return (await import('./dev/adapter')).send(name, payload);
  const { invoke } = await import('@forge/bridge');
  return invoke(name, payload);
}

export async function call<K extends keyof Resolvers>(name: K, payload: Resolvers[K]['in']): Promise<Data<K>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new CallFailed('NO_REPLY')), REPLY_MS); });
  try {
    const r = (await Promise.race([send(name, payload), late])) as Reply<Data<K>> | undefined;
    if (r?.ok) return r.data;
    throw new CallFailed(r?.error ?? 'NO_REPLY', r?.ref);
  } catch (e) {
    throw e instanceof CallFailed ? e : new CallFailed('NO_REPLY');
  } finally { clearTimeout(timer); }
}

/** Follows Jira's light or dark theme. Never holds the first paint for more than a second. */
export async function followTheme(): Promise<void> {
  if (import.meta.env.DEV && outsideJira()) return (await import('./dev/adapter')).followSystemTheme();
  await Promise.race([
    import('@forge/bridge').then((b) => b.view.theme.enable()).catch(() => {}),
    new Promise<void>((r) => setTimeout(r, 1000)),
  ]);
}
