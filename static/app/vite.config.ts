import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const root = resolve(import.meta.dirname, '../..');

/** `npm run dev` only: answers with the app's own resolvers and engine, so the interface can be used without Jira. */
function localEngine(): Plugin {
  return {
    name: 'proofstep-local-engine',
    apply: 'serve',
    configureServer(server) {
      const tsx = createRequire(resolve(root, 'package.json')).resolve('tsx/esm/api');
      const resolvers = import(pathToFileURL(tsx).href)
        .then((m) => m.tsImport(pathToFileURL(resolve(root, 'src/resolvers.ts')).href, import.meta.url))
        .then((m) => (m.default ?? m).handlers());
      resolvers.catch(() => {}); // reported on the first request
      server.middlewares.use('/__engine', (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c)).on('end', async () => {
          try {
            const { name, payload } = JSON.parse(Buffer.concat(chunks).toString());
            res.end(JSON.stringify((await resolvers)[name]({ payload })));
          } catch (err) {
            server.config.logger.error(`local engine: ${(err as Error).name}`);
            res.end(JSON.stringify({ ok: false, error: 'ENGINE_CRASH' }));
          }
        });
      });
    },
  };
}

/** The build fails if development code reaches the published files. */
function noDevCode(): Plugin {
  return {
    name: 'proofstep-no-dev-code',
    apply: 'build',
    generateBundle(_, bundle) {
      for (const f of Object.values(bundle))
        if (f.type === 'chunk' && Object.keys(f.modules).some((m) => m.includes('/src/dev/'))) this.error(`${f.fileName} contains development code`);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), localEngine(), noDevCode()],
  build: { outDir: 'dist', sourcemap: false },
  server: { host: '127.0.0.1', fs: { allow: [root] } }, // shared/ and fixtures/ live outside this folder
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'] },
});
