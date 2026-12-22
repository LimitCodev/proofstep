# ProofStep

**Change a Jira rule. Prove nothing broke.**

ProofStep is an Atlassian Forge app for Jira. It compares two versions of an Automation rule and answers one of three things:

- **Same result**: no case was found where they differ, over every combination of values the rule can tell apart.
- **Not the same**: here is a concrete case where they differ.
- **We can't tell**: and why.

The answer is a proof against our model of Jira Automation, not against Atlassian's code.

> Status: under construction. Nothing here has run on a real Jira site yet. See [docs/progress.md](docs/progress.md).

## License

[MIT](LICENSE)
