// Development only: outside Jira there is no bridge, so calls go to the engine that vite.config.ts serves.
export async function send(name: string, payload: unknown): Promise<unknown> {
  const r = await fetch('/__engine', { method: 'POST', body: JSON.stringify({ name, payload }) });
  return r.json();
}
export function followSystemTheme(): void {
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const set = () => { document.documentElement.dataset.colorMode = dark.matches ? 'dark' : 'light'; };
  dark.addEventListener('change', set);
  set();
}
