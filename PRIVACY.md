# Privacy

ProofStep compares two versions of a Jira Automation rule. This page says what leaves your browser and what is kept.

- ProofStep stores nothing: no database, no cookies, no browser storage. Results disappear when you close or reload the page.
- It makes no calls to servers outside Atlassian and has no analytics or advertising.
- It cannot read or change automation rules in Jira. You choose the file, and you import the result yourself.

## When you use the page

You open an automation export in your browser. Only part of it is sent to ProofStep's function, which runs on Atlassian's Forge platform.

| Data in your file | Sent to the function? | Kept? |
|---|---|---|
| Rule name, author, rule ID, labels, project scope, actor | No | No |
| URLs, tokens, passwords and non-standard request headers that ProofStep recognizes | No. Each is replaced by a mark. The path of a smart value inside them, such as `{{issue.key}}`, stays visible; its arguments don't | No |
| Triggers, conditions, actions and branches | Yes, while the check runs | No |
| Text inside those steps: comments, emails, request bodies | Yes, while the check runs | No |
| Account IDs, email addresses and connection IDs written inside a step | Yes, while the check runs | No |

**Known limit:** a secret typed inside a sentence may not be recognized. Remove it from the file first.

## When you use Rovo or another AI client

The rule text you paste is processed by that product before ProofStep receives it, and it is not masked on that path. Remove secrets first. ProofStep uses the text to answer that one request and does not keep it.

## Questions

Open an issue at <https://github.com/unac-team-challenges/proofstep/issues>. Changes to this page are visible in the repository history.
