# Security

## Report a vulnerability

Use [private vulnerability reporting](https://github.com/unac-team-challenges/proofstep/security/advisories/new) on this repository. Please do not open a public issue. Include steps to reproduce and test only on a site you own, with made-up rules.

**A wrong "Same result" is a security issue for us.** If two rules behave differently and ProofStep says they do the same thing, report it.

## How the app is built

| Topic | What we do | Where to check |
|---|---|---|
| Access | One scope, `read:jira-work`. This version makes no Jira API call with it | `manifest.yml`; `tools/verify.sh`, checks B1 and B8 |
| Writes | None. ProofStep cannot create, change or import rules. A person imports the file | `manifest.yml`: the three actions are `GET` |
| Server | The function receives rule logic, runs the checker and answers. It does not call Jira or any other server | `tools/verify.sh`, check B1 |
| Storage | None on the server and none in the browser | checks B2 and B5 |
| Network | No external domains, remotes or web triggers | `manifest.yml` |
| Content security policy | Forge defaults, no `unsafe-*` | `manifest.yml` |
| Secrets in exports | Replaced in the browser before anything is sent | `shared/vault.ts`, `shared/tokens.ts`, `tests/envelope*.test.ts` |
| Verdicts | Computed by the Rust engine, never by a language model | `engine/` |
| Compiled engine | CI rebuilds it in a fixed container and compares every byte with the committed files | `npm run engine:verify` |
| Dependencies | Exact versions, lockfiles committed, install scripts disabled | `.npmrc` |

## Threats we test

- **A rule that pretends to be a secret.** Hidden values are replaced by marks. A URL written to look like a mark once passed for the real one and gave a false "Same result". Marks are now random, and only an exact mark given in the same session counts as one. `tests/envelope.attack.test.ts` keeps it that way.
- **A smart value the checker can't see.** A URL is hidden, but a `{{now}}` inside it still changes the result. The part that hides and the engine read `{{` and `}}` the same way, also when they are nested or never closed.
- **Two versions with different scope or actor.** They are compared before the engine runs. If they differ, the answer is "We can't tell".
- **A changed secret.** Both versions share one vault, so a different URL or token is always a difference.

## Known limits

- **A proof has assumptions.** "Same result" means the engine found no difference inside its model of Jira Automation. Timing, permissions, service limits and actions that fail are not compared.
- **Secrets in plain sentences.** Tokens with a known shape are hidden. A password that is a number, or one written in the middle of a sentence, is not recognized and is sent to the function.
- **Rovo and MCP clients.** Rule text pasted there is processed by that product first, without masking. A model can also misquote the answer: trust the verdict in the tool output.
- **Prompt injection.** Text inside a rule can try to influence an AI agent. It cannot change a verdict computed by the engine, and the tools cannot change Jira.
- **Very long decimals.** Numbers with more digits than JavaScript keeps are rounded when the file is read. Large whole numbers are caught and answered with "We can't tell"; decimals of 17 digits or more are not.
- No independent security review has been done.
