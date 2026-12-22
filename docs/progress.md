# Progress

What is done, what is being built and what nobody has checked yet. "Done" means its checks ran and passed.

| Module | What it is | State |
|---|---|---|
| Engine | Rust checker, cost model and rewrites | Done: 80 tests, reproducible build |
| Boundary | Contracts, export reader, secret masking | Done: tested, including attacks on the masking and on smart values. After the last change, the real export still gives 182 rules read, 129 shortened and 129 proven again |
| Functions | Forge resolvers | Done: answers on Forge with the Wasm engine (113 ms for the first check in the log) |
| Rovo and MCP | Three read-only tools | Done: called locally with good, changed, oversized, cut and multi-rule input; not yet with a real client. A rule of 65 steps, Jira's limit, took up to 1.6 s on a laptop |
| Interface | React app inside Jira | Done: 42 tests, both sample checks and the sample rules work in Jira |
| Evidence | Independent interpreter that tries to contradict the checker | In progress |
| Real Jira | A real export read, shortened and imported back | Done for reading (182 of 182 rules) and importing (1 rule). Pending: turn on a shortened rule and compare its audit log |
