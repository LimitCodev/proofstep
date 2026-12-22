<div align="center">

<a href="https://devpost.com/software/proofstep-for-jira-change-a-rule-prove-nothing-broke"><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/hero-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/hero-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/hero-light.svg">
  <img src="docs/img/readme/hero-dark.svg" width="100%" alt="ProofStep. Change a Jira rule. Prove nothing broke. The original rule sets an incident to Highest, checks it and emails on-call. The rewrite checks first, stops, and the email is never sent.">
</picture></a>

[![ci](https://github.com/unac-team-challenges/proofstep/actions/workflows/ci.yml/badge.svg)](https://github.com/unac-team-challenges/proofstep/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-206A83)](LICENSE)
[![Atlassian Forge](https://img.shields.io/badge/built_on-Atlassian_Forge-206A83)](https://developer.atlassian.com/platform/forge/)
[![Codegeist 2026](https://img.shields.io/badge/Codegeist-2026-C8431B)](https://devpost.com/software/proofstep-for-jira-change-a-rule-prove-nothing-broke)

**[Watch the 2-minute video](https://www.youtube.com/watch?v=c241mUM2kbA)** · **[Try it](JUDGES.md)** · [Pull requests](#check-jira-automation-rules-in-a-pull-request) · [Agents](#use-it-from-an-ai-agent) · [Evidence](#what-we-measured) · [Questions](#questions-people-ask) · [Authors](#authors)

</div>

# Check a Jira Automation rule before you change it

ProofStep is an Atlassian Forge app for Jira admins who have to change an automation rule that already works. Give it two versions of the rule. It gives one of three answers:

<table>
<tr>
<td align="center" width="33%"><img src="docs/img/readme/same.svg" width="44" alt=""><br><b>Same result</b><br>No difference, over every combination of values the rules can tell apart.</td>
<td align="center" width="33%"><img src="docs/img/readme/different.svg" width="44" alt=""><br><b>Not the same</b><br>Here is a concrete case where they differ.</td>
<td align="center" width="33%"><img src="docs/img/readme/unknown.svg" width="44" alt=""><br><b>We can't tell</b><br>And the part we can't check. Keep your original.</td>
</tr>
</table>

![Moving a condition up looks like a clean-up, but the email is never sent](docs/img/not-the-same.png)

> [!IMPORTANT]
> The answer is a proof against our model of Jira Automation, not against Atlassian's code. It doesn't cover timing, permissions, failed actions, or rules that trigger each other.

## What else it does

- **Suggests shorter rules**, and offers one only when it passes the same check.
- **Reviews rules for production.** Eight fixed checks, with no AI, for problems such as text from other people that reaches an AI agent, secrets written in a rule, possible loops, and failures nobody hears about.
- **Checks pull requests**, for teams that keep their exported rules in Git.
- **Writes the review note.** One button copies the answer as Markdown for a change ticket.

It never changes a rule in Jira. You export, check, and import yourself.

## Check Jira Automation rules in a pull request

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

Or run the same check on your computer. Nothing leaves it:

```bash
npm ci
npm run --silent proofstep -- check before.json after.json --json
```

| Exit code | Meaning |
|---|---|
| 0 | Every rule does the same |
| 1 | Something changed. Add `--allow-different` when you expected it |
| 2 | We can't tell, or a file is not valid |

> [!WARNING]
> Remove secrets before you commit an export.

## Use it from an AI agent

A language model can suggest a rule. It never decides the answer. The ProofStep agent in Rovo has four read-only tools, which the app also declares for Atlassian MCP:

| Tool | What it answers |
|---|---|
| `verify_rule` | Do these two rules do the same thing? If not, in which case? |
| `explain_cost` | How many billed steps does each path use? |
| `optimize_rule` | Is there a shorter rule that is proven the same? |
| `review_rule` | What could go wrong with this rule in production? |

Coding agents can use the command above with `--json`, and the instructions in [skills/proofstep/SKILL.md](skills/proofstep/SKILL.md). We have not tested the tools yet with an MCP client outside Atlassian.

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

```mermaid
flowchart LR
  A[Two versions<br>of a rule] --> B[Secrets hidden<br>in your browser]
  B --> C[Checker in Rust,<br>inside a Forge function]
  C --> D[Same result]
  C --> E[Not the same,<br>with the case]
  C --> F[We can't tell,<br>with the reason]
```

| Part | What it does |
|---|---|
| `static/app/` | The page inside Jira: React, Tailwind, Atlassian design tokens |
| `shared/` | Reads the export and hides URLs, tokens and headers in the browser, before anything is sent |
| `src/` | Forge functions, and four read-only tools for Rovo and Atlassian MCP |
| `cli/`, `action.yml` | The same checker as a command and as a GitHub Action |
| `engine/` | The checker, in Rust. It runs as WebAssembly inside a Forge function |

The idea is called translation validation: don't trust whoever rewrote a program, check each result.

One permission, `read:jira-work`. No external servers. Nothing is stored. See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md).

## Questions people ask

### How do I test a Jira Automation rule before I change it?

Jira Cloud has no test function for automation rules. You can run a copy by hand, one work item at a time. ProofStep compares the old and the new version over every combination of values they can tell apart, and shows a case where they differ.

### Why did my Jira automation stop working after I moved a condition?

A condition reads the work item at that moment. If an earlier action was going to set the value, the condition now runs too soon and the rule stops. The picture at the top is that mistake. Load both versions in **Check a rewrite** to see your own case.

### Why does my Jira Automation rule use so many steps?

Many components count as a billed step when they run, and steps inside a branch count for each item. ProofStep counts them for each path and looks for a shorter rule that does the same. Often a condition can move into the trigger, which saves one step.

### How do I export and import Jira Automation rules as JSON?

A Jira admin opens **System > Automation flows > More actions (…) > Export flows**. **Import flows** is in the same menu. Imported rules arrive turned off. Turn off the original before you turn on the new one.

### How do I review changes to Jira Automation rules in Git or CI?

Commit the export and add the [GitHub Action](#check-jira-automation-rules-in-a-pull-request). A normal JSON diff shows which text changed. ProofStep says whether the behavior changed.

### Can I trust a Jira rule written by Rovo, Claude or ChatGPT?

Check it like any other change. Ask for the rewrite, then compare it with the original here. The checker is a program, not a language model, so a confident explanation can't change the answer.

### Can a Jira Automation rule cause prompt injection?

Yes, if it hands text from other people, such as `{{issue.description}}`, to an AI agent. That text can contain instructions. The production review points at those rules, and at agents that may act on their own.

### Does ProofStep change my rules or store my data?

No. It reads the file you give it, has no external servers and stores nothing. On the ProofStep page, URLs, tokens and headers are hidden in your browser before a rule is checked. Text that you paste into a chat with an agent is not hidden.

### ¿Cómo sé si un cambio rompe una regla de automatización de Jira?

Exporta la regla, carga la versión original y la nueva en ProofStep y pulsa **Check**. Responde si hacen lo mismo, muestra un caso concreto en el que se comportan distinto, o avisa de que no puede saberlo.

## Terms

| Term | Meaning |
|---|---|
| Automation rule, or flow | A trigger, conditions and actions that Jira runs for you |
| Step | The unit Atlassian bills when a rule runs |
| Smart value | A placeholder such as `{{issue.summary}}` that Jira fills in when the rule runs |
| Counterexample | Starting values for which two rules do different things |
| Translation validation | Checking each rewritten program against its original, instead of trusting the tool that rewrote it |
| Prompt injection | Text that gives an AI agent instructions its owner didn't write |

## Work on it

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the checks. [docs/progress.md](docs/progress.md) says what is done and what nobody has checked yet.

## Authors

<table>
<tr>
<td align="center" width="25%"><a href="https://github.com/LimitCodev"><img src="https://github.com/LimitCodev.png?size=160" width="88" height="88" alt=""><br><b>Alex Ynocencio</b></a><br>@LimitCodev</td>
<td align="center" width="25%"><a href="https://github.com/Itsfavi0"><img src="https://github.com/Itsfavi0.png?size=160" width="88" height="88" alt=""><br><b>faviobranez</b></a><br>@Itsfavi0</td>
<td align="center" width="25%"><a href="https://github.com/leandro291"><img src="https://github.com/leandro291.png?size=160" width="88" height="88" alt=""><br><b>Leandro Rojas</b></a><br>@leandro291</td>
<td align="center" width="25%"><a href="https://github.com/CoreCodev"><img src="https://github.com/CoreCodev.png?size=160" width="88" height="88" alt=""><br><b>Sebastian Rabanal</b></a><br>@CoreCodev</td>
</tr>
</table>

Made for [Codegeist 2026](https://devpost.com/software/proofstep-for-jira-change-a-rule-prove-nothing-broke). [MIT license](LICENSE).

<sub>Jira, Rovo and Forge are trademarks of Atlassian. ProofStep is not an Atlassian product.</sub>
