# ProofStep

**Change a Jira rule. Prove nothing broke.**

ProofStep is an Atlassian Forge app for Jira admins who have to change an automation rule that already works. Give it two versions of the rule. It answers one of three things:

- **Same result**: there is no difference between them, over every combination of values the rules can tell apart.
- **Not the same**: here is a concrete case where they differ.
- **We can't tell**: and why.

![Moving a condition up looks like a clean-up, but the email is never sent](docs/img/not-the-same.png)

The answer is a proof against our model of Jira Automation, not against Atlassian's code. It doesn't cover timing, permissions, failed actions, or rules that trigger each other.

ProofStep also suggests shorter versions of your rules, and offers one only when it passes the same check.

## Try it

Follow [JUDGES.md](JUDGES.md). The main result takes about two minutes and needs no data of your own.

## What we measured

On December 22, 2026, with the 182 automation rules that come with an Atlassian demo site:

| | Result |
|---|---|
| Rules read from the real export | 182 of 182 |
| Rules with a shorter version, proven again from the final file | 129 of 182 |
| Time to analyze all of them and prove the final file, on a laptop | 1.6 s |
| Shortened rules imported back into Jira | 1 tried, 1 accepted, not run yet |

Most of the savings are one step: a condition that moves into the trigger. These are Atlassian's sample rules, not a customer's, so don't expect the same share on your site. The export is private, so these numbers can't be reproduced from this repository.

## How it works

| Part | What it does |
|---|---|
| `static/app/` | The page inside Jira: React, Tailwind, Atlassian design tokens |
| `shared/` | Reads the export and hides URLs, tokens and headers in the browser, before anything is sent |
| `src/` | Forge functions, and three read-only tools for Rovo and Atlassian MCP |
| `engine/` | The checker, in Rust. It runs as WebAssembly inside a Forge function |

The idea is called translation validation: don't trust whoever rewrote a program, check each result. No language model decides an answer.

One permission, `read:jira-work`. No external servers. Nothing is stored. See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md).

## Work on it

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the checks. [docs/progress.md](docs/progress.md) says what is done and what nobody has checked yet.

## License

[MIT](LICENSE)
