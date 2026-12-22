<div align="center">

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/hero-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/hero-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/hero-light.svg">
  <img src="docs/img/readme/hero-dark.svg" width="100%" alt="ProofStep. Change a Jira rule. Prove nothing broke. The original rule sets an incident to Highest, checks it and emails on-call. The rewrite checks first, stops, and the email is never sent.">
</picture></p>

<a href="https://www.youtube.com/watch?v=c241mUM2kbA"><img src="docs/img/readme/button-video.svg" height="60" alt="Watch the video"></a>
<a href="https://unac-team-challenges.github.io/proofstep/"><img src="docs/img/readme/button-page.svg" height="60" alt="Explore the page"></a>
<a href="JUDGES.md"><img src="docs/img/readme/button-try.svg" height="60" alt="Try it in Jira"></a>

<a href="#what-it-finds-in-a-rule"><img src="docs/img/readme/menu-finds.svg" height="40" alt="Risks"></a>
<a href="#check-jira-automation-rules-in-a-pull-request"><img src="docs/img/readme/menu-pulls.svg" height="40" alt="Pull requests"></a>
<a href="#use-it-from-an-ai-agent"><img src="docs/img/readme/menu-agents.svg" height="40" alt="Agents"></a>
<a href="#what-we-measured"><img src="docs/img/readme/menu-evidence.svg" height="40" alt="Evidence"></a>
<a href="#questions-people-ask"><img src="docs/img/readme/menu-questions.svg" height="40" alt="Questions"></a>
<a href="#authors"><img src="docs/img/readme/menu-authors.svg" height="40" alt="Authors"></a>

[![ci](https://github.com/unac-team-challenges/proofstep/actions/workflows/ci.yml/badge.svg)](https://github.com/unac-team-challenges/proofstep/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-206A83?style=flat-square&labelColor=0A1D24)](LICENSE)
[![Atlassian Forge](https://img.shields.io/badge/built_on-Atlassian_Forge-206A83?style=flat-square&labelColor=0A1D24)](https://developer.atlassian.com/platform/forge/)
[![Codegeist 2026](https://img.shields.io/badge/Codegeist-2026-C8431B?style=flat-square&labelColor=0A1D24)](https://devpost.com/software/proofstep-for-jira-change-a-rule-prove-nothing-broke)

</div>

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-verdicts-light.svg"><img src="docs/img/readme/title-verdicts-dark.svg" width="100%" alt=""></picture><br>Check a Jira Automation rule before you change it</h2>

<p align="center"><i>Two versions go in. One of three answers comes out.</i></p>

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/verdicts-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/verdicts-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/verdicts-light.svg">
  <img src="docs/img/readme/verdicts-dark.svg" width="100%" alt="Same result: no difference, over every value the rules can tell apart. Not the same: the exact case where the new rule fails. We can't tell: which part we can't check.">
</picture></p>

ProofStep is an Atlassian Forge app for Jira admins who have to change an automation rule that already works. It compares the old rule with the new one before you import it. It can also **suggest a shorter rule**, and offers one only when it passes the same check.

It never changes a rule in Jira. You export, check, and import yourself.

<details>
<summary><b>See the answer inside Jira</b></summary>
<br>

![Moving a condition up looks like a clean-up, but the email is never sent](docs/img/not-the-same.png)

</details>

> [!IMPORTANT]
> The answer is a proof against our model of Jira Automation, not against Atlassian's code. It doesn't cover timing, permissions, failed actions, or rules that trigger each other.

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-finds-light.svg"><img src="docs/img/readme/title-finds-dark.svg" width="100%" alt=""></picture><br>What it finds in a rule</h2>

<p align="center"><i>Eight fixed checks before you turn a rule on. No AI.</i></p>

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/finds-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/finds-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/finds-light.svg">
  <img src="docs/img/readme/finds-dark.svg" width="100%" alt="High: a password or token written in the rule, text from others reaches an AI agent. Medium: an AI agent may act on its own, the rule may start itself again, nobody is told when it fails, the rule deletes something. Low: the rule sends a web request, a web request can start the rule.">
</picture></p>

Each one says why it matters and how to fix it. No findings does not mean that a rule is safe. One button copies the answer as a **review note** for your change ticket.

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-pulls-light.svg"><img src="docs/img/readme/title-pulls-dark.svg" width="100%" alt=""></picture><br>Check Jira Automation rules in a pull request</h2>

<p align="center"><i>A JSON diff shows the text that changed. This shows the behavior that changed.</i></p>

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/pulls-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/pulls-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/pulls-light.svg">
  <img src="docs/img/readme/pulls-dark.svg" width="100%" alt="The command finds that the rewritten rule never sends the email. Exit code 1: the pull request fails.">
</picture></p>

Keep your export in the repository and add this workflow. The failing case appears in the summary of the run.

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

It ends with `0` when every rule does the same, `1` when something changed, and `2` when we can't tell or a file is not valid. Add `--allow-different` when you expected the change.

> [!WARNING]
> Remove secrets before you commit an export.

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-agents-light.svg"><img src="docs/img/readme/title-agents-dark.svg" width="100%" alt=""></picture><br>Use it from an AI agent</h2>

<p align="center"><i>A language model can suggest a rule. It never decides the answer.</i></p>

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/agents-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/agents-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/agents-light.svg">
  <img src="docs/img/readme/agents-dark.svg" width="100%" alt="The ProofStep agent answers: is this rule safe to turn on? It has four read-only tools: verify_rule, explain_cost, optimize_rule and review_rule.">
</picture></p>

The ProofStep agent in Rovo has these four read-only tools, and the app also declares them for Atlassian MCP. Coding agents can use the command above with `--json`, and the instructions in [skills/proofstep/SKILL.md](skills/proofstep/SKILL.md). We have not tested the tools yet with an MCP client outside Atlassian.

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-evidence-light.svg"><img src="docs/img/readme/title-evidence-dark.svg" width="100%" alt=""></picture><br>What we measured</h2>

<p align="center"><i>With the 182 rules of an Atlassian demo site, on December 22, 2026.</i></p>

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/evidence-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/evidence-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/evidence-light.svg">
  <img src="docs/img/readme/evidence-dark.svg" width="100%" alt="182 of 182 rules read from a real export. 129 of 182 have a shorter version, proven. 77 of 182 have a risk to look at. 7,500 random pairs of rules, no contradiction.">
</picture></p>

<details>
<summary><b>The method and its limits</b></summary>
<br>

It took 1.6 s on a laptop to analyze all of them and prove the final file. We imported one shortened rule back into Jira. It was accepted, and has not run yet.

The production review, run on the same 182 rules, found something to look at in 77. In 71 of them, nobody is told when the rule fails.

We also try to catch the checker in a lie. A second, independent interpreter compared its answers on 7,500 random pairs of rules and found no contradiction: 2,672 of the 2,950 "same result" answers could be run, and none was wrong. [docs/evidence.md](docs/evidence.md) has the method, the limits and the commands to repeat it.

Most of the savings are one step: a condition that moves into the trigger. These are Atlassian's sample rules, not a customer's, so don't expect the same share on your site. The export is private, so these numbers can't be reproduced from this repository.

</details>

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-how-light.svg"><img src="docs/img/readme/title-how-dark.svg" width="100%" alt=""></picture><br>How it works</h2>

<p align="center"><i>Don't trust whoever rewrote a program. Check each result.</i></p>

<p><picture>
  <source media="(max-width: 700px) and (prefers-color-scheme: light)" srcset="docs/img/readme/how-narrow-light.svg">
  <source media="(max-width: 700px)" srcset="docs/img/readme/how-narrow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/img/readme/how-light.svg">
  <img src="docs/img/readme/how-dark.svg" width="100%" alt="Two versions of one rule. Secrets are hidden in your browser. A checker in Rust runs in Forge, with no AI. It answers same result, not the same, or we can't tell.">
</picture></p>

The idea is called translation validation. ProofStep asks for one permission, `read:jira-work`. It has no external servers and stores nothing. See [SECURITY.md](SECURITY.md) and [PRIVACY.md](PRIVACY.md).

<details>
<summary><b>Where each part is</b></summary>
<br>

| Part | What it does |
|---|---|
| `static/app/` | The page inside Jira: React, Tailwind, Atlassian design tokens |
| `shared/` | Reads the export and hides URLs, tokens and headers in the browser, before anything is sent |
| `src/` | Forge functions, and four read-only tools for Rovo and Atlassian MCP |
| `cli/`, `action.yml` | The same checker as a command and as a GitHub Action |
| `engine/` | The checker, in Rust. It runs as WebAssembly inside a Forge function |

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup and the checks. [docs/progress.md](docs/progress.md) says what is done and what nobody has checked yet.

</details>

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-questions-light.svg"><img src="docs/img/readme/title-questions-dark.svg" width="100%" alt=""></picture><br>Questions people ask</h2>

<p align="center"><i>Select one to read the answer.</i></p>

<details>
<summary><h3>How do I test a Jira Automation rule before I change it?</h3></summary>

Jira Cloud has no test function for automation rules. You can run a copy by hand, one work item at a time. ProofStep compares the old and the new version over every combination of values they can tell apart, and shows a case where they differ.

</details>
<details>
<summary><h3>Why did my Jira automation stop working after I moved a condition?</h3></summary>

A condition reads the work item at that moment. If an earlier action was going to set the value, the condition now runs too soon and the rule stops. The picture at the top is that mistake. Load both versions in **Check a rewrite** to see your own case.

</details>
<details>
<summary><h3>Why does my Jira Automation rule use so many steps?</h3></summary>

Many components count as a billed step when they run, and steps inside a branch count for each item. ProofStep counts them for each path and looks for a shorter rule that does the same. Often a condition can move into the trigger, which saves one step.

</details>
<details>
<summary><h3>How do I export and import Jira Automation rules as JSON?</h3></summary>

A Jira admin opens **System > Automation flows > More actions (…) > Export flows**. **Import flows** is in the same menu. Imported rules arrive turned off. Turn off the original before you turn on the new one.

</details>
<details>
<summary><h3>How do I review changes to Jira Automation rules in Git or CI?</h3></summary>

Commit the export and add the [GitHub Action](#check-jira-automation-rules-in-a-pull-request). A normal JSON diff shows which text changed. ProofStep says whether the behavior changed.

</details>
<details>
<summary><h3>Can I trust a Jira rule written by Rovo, Claude or ChatGPT?</h3></summary>

Check it like any other change. Ask for the rewrite, then compare it with the original here. The checker is a program, not a language model, so a confident explanation can't change the answer.

</details>
<details>
<summary><h3>Can a Jira Automation rule cause prompt injection?</h3></summary>

Yes, if it hands text from other people, such as `{{issue.description}}`, to an AI agent. That text can contain instructions. The production review points at those rules, and at agents that may act on their own.

</details>
<details>
<summary><h3>Does ProofStep change my rules or store my data?</h3></summary>

No. It reads the file you give it, has no external servers and stores nothing. On the ProofStep page, URLs, tokens and headers are hidden in your browser before a rule is checked. Text that you paste into a chat with an agent is not hidden.

</details>
<details>
<summary><h3>How do I know if a change breaks a Jira Automation rule?</h3></summary>

Export the rule, load the original and the new version in ProofStep, and select **Check**. It says if they do the same, shows a concrete case where they differ, or tells you that it can't tell.

</details>

<details>
<summary><h3>What do these terms mean?</h3></summary>

| Term | Meaning |
|---|---|
| Automation rule, or flow | A trigger, conditions and actions that Jira runs for you |
| Step | The unit Atlassian bills when a rule runs |
| Smart value | A placeholder such as `{{issue.summary}}` that Jira fills in when the rule runs |
| Counterexample | Starting values for which two rules do different things |
| Translation validation | Checking each rewritten program against its original, instead of trusting the tool that rewrote it |
| Prompt injection | Text that gives an AI agent instructions its owner didn't write |

</details>

<h2 align="center"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/title-authors-light.svg"><img src="docs/img/readme/title-authors-dark.svg" width="100%" alt=""></picture><br>Authors</h2>

<p align="center"><i>Four people, one rule that must not break.</i></p>

<p align="center">
<a href="https://github.com/LimitCodev"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/author-LimitCodev-light.svg"><img src="docs/img/readme/author-LimitCodev-dark.svg" width="24%" alt="Alex Ynocencio, @LimitCodev"></picture></a>
<a href="https://github.com/Itsfavi0"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/author-Itsfavi0-light.svg"><img src="docs/img/readme/author-Itsfavi0-dark.svg" width="24%" alt="faviobranez, @Itsfavi0"></picture></a>
<a href="https://github.com/leandro291"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/author-leandro291-light.svg"><img src="docs/img/readme/author-leandro291-dark.svg" width="24%" alt="Leandro Rojas, @leandro291"></picture></a>
<a href="https://github.com/CoreCodev"><picture><source media="(prefers-color-scheme: light)" srcset="docs/img/readme/author-CoreCodev-light.svg"><img src="docs/img/readme/author-CoreCodev-dark.svg" width="24%" alt="Sebastian Rabanal, @CoreCodev"></picture></a>
</p>

<p align="center">Made for <a href="https://devpost.com/software/proofstep-for-jira-change-a-rule-prove-nothing-broke">Codegeist 2026</a> · <a href="LICENSE">MIT license</a><br>
<sub>Jira, Rovo and Forge are trademarks of Atlassian. ProofStep is not an Atlassian product.</sub></p>
