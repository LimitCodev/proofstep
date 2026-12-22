# Working on ProofStep

## The rule that matters
Saying **Same result** about two rules that differ is the worst bug this project can have. When in doubt the answer is `unknown`.

## Setup
Node `^22.23.4`, `^24.22.1` or `>=26.12.1`. Rust is only needed to change `engine/`; the compiled engine is committed.

```bash
npm ci && npm --prefix static/app ci
scripts/check.sh          # everything CI runs
scripts/check.sh engine   # only Rust
scripts/check.sh app      # only TypeScript
```

After changing any file in `engine/src`, run `npm run engine` and commit the generated files with it. It builds in a fixed container (podman or docker), so CI can rebuild them and compare every byte.

## Layout
| Folder | What it holds |
|---|---|
| `engine/` | Rust checker, cost model and rewrites |
| `shared/` | Contracts, export reader and secret masking. No dependencies |
| `src/` | Forge functions: resolvers and Rovo/MCP actions |
| `static/app/` | Interface: React, Tailwind, Vite |
| `fixtures/` | Fictional rules. Never commit a real export |
| `tools/`, `scripts/` | Build steps and checks |

## Small files
- A code file has 100 lines at most and one responsibility. `tools/check-size.mjs` lists the exceptions, and that list may only shrink: whoever splits a file removes its entry.
- `docs/call-map.md` says which file uses which. After changing an import, or after merging `main`, run `node tools/call-map.mjs` and commit the map. Files that use each other in a circle fail the check.

## Changes
- One topic per branch and pull request, small commits, `type: what changed` in English. CI must be green.
- Every bug fix brings the test that fails without it. Break the code once on purpose and watch the test fail.
- No new dependency, scope, module or outside connection without discussing it first.
- Numbers in the docs link to the file or command that produces them. What nobody checked is written as not verified.
- Never log rule contents, and never commit tokens, emails or real exports.
