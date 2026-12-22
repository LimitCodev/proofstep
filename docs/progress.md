# Progress

What is done, what is being built and what nobody has checked yet. "Done" means its checks ran and passed.

| Module | What it is | State |
|---|---|---|
| Engine | Rust checker, cost model and rewrites | Done: 85 tests, reproducible build |
| Boundary | Contracts, export reader, secret masking | Done: tested, including attacks on the masking and on smart values. After the last change, the real export still gives 182 rules read, 129 shortened and 129 proven again |
| Functions | Forge resolvers | Done: answers on Forge with the Wasm engine (113 ms for the first check in the log) |
| Rovo and MCP | Four read-only tools | Done: called locally with good, changed, oversized, cut and multi-rule input; not yet with a real client. A rule of 65 steps, Jira's limit, took up to 1.6 s on a laptop |
| Interface | React app inside Jira | Done: 45 tests, both sample checks and the sample rules work in Jira |
| Production review | Eight fixed checks, in the page and as a tool | Done: tested; found something in 77 of the 182 rules of the real export. It doesn't read conditions, so a loop is only "may" |
| Command and GitHub Action | Compares two export files | Done: tested, and the Action runs in this repository's CI |
| Evidence | Independent interpreter that tries to contradict the checker | Done: no contradiction in 7,500 random pairs, repeated on the final engine. Limits in [evidence.md](evidence.md) |
| Real Jira | A real export read, shortened and imported back | Done for reading (182 of 182 rules) and importing (1 rule). Pending: turn on a shortened rule and compare its audit log |
