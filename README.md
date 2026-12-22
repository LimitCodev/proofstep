# ProofStep

**Change a Jira rule. Prove nothing broke.**

ProofStep is an Atlassian Forge app for Jira admins who have to change an automation rule that already works. Give it two versions of the rule. It answers one of three things:

- **Same result**: there is no difference between them, over every combination of values the rules can tell apart.
- **Not the same**: here is a concrete case where they differ.
- **We can't tell**: and why.

![Moving a condition up looks like a clean-up, but the email is never sent](docs/img/not-the-same.png)

The answer is a proof against our model of Jira Automation, not against Atlassian's code. It doesn't cover timing, permissions, failed actions, or rules that trigger each other.

ProofStep also:

- **Suggests shorter versions** of your rules, and offers one only when it passes the same check.
- **Reviews rules for production**: text from other people that reaches an AI agent, secrets written in a rule, possible loops, failures nobody hears about, and data that leaves Jira. These are fixed checks, not AI.
- **Checks pull requests**, for teams that keep their exported rules in Git.
- **Works for agents** through four read-only tools in Rovo and Atlassian MCP, and a command that answers in JSON.

## Check rules in a pull request

Keep your export in the repository and add this workflow. It fails when a rule stops doing the same thing, and writes the failing case in the summary of the run.

```yaml
on: { pull_request: { paths: [jira/rules.json] } }
permissions: { contents: read }
jobs:
  rules:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: unac-team-challenges/proofstep@main
        with: { file: jira/rules.json }
```

Or run it yourself, or let a coding agent run it. Nothing leaves the computer:

```bash
npm ci
npm run --silent proofstep -- check before.json after.json --json
```

It ends with 0 when every rule does the same, 1 when something changed, and 2 when we can't tell. Add `--allow-different` when you expected the change. **Remove secrets before you commit an export.**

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

The production review, run on the same 182 rules, found something to look at in 77. In 71 of them, nobody is told when the rule fails.

We also try to catch the checker in a lie. A second, independent interpreter compared its answers on 7,500 random pairs of rules and found no contradiction: 2,672 of the 2,950 "same result" answers could be run, and none was wrong. [docs/evidence.md](docs/evidence.md) has the method, the limits and the commands to repeat it.

Most of the savings are one step: a condition that moves into the trigger. These are Atlassian's sample rules, not a customer's, so don't expect the same share on your site. The export is private, so these numbers can't be reproduced from this repository.

## How it works

| Part | What it does |
|---|---|
| `static/app/` | The page inside Jira: React, Tailwind, Atlassian design tokens |
| `shared/` | Reads the export and hides URLs, tokens and headers in the browser, before anything is sent |
| `src/` | Forge functions, and four read-only tools for Rovo and Atlassian MCP |
| `cli/`, `action.yml` | The same checker as a command and as a GitHub Action |
| `engine/` | The checker, in Rust. It runs as WebAssembly inside a Forge function |

The idea is called translation validation: don't trust whoever rewrote a program, check each result. No language model decides an answer.

One permission, `read:jira-work`. No external servers. Nothing is stored. See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md).

## Work on it

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the checks. [docs/progress.md](docs/progress.md) says what is done and what nobody has checked yet.

## License

[MIT](LICENSE)
