# Call map

Which file uses which file, and the names it takes from it. Written by `node tools/call-map.mjs`: do not edit.

## static/app/src

- **App.tsx**
  - `fixtures/sample-export.json`: (default)
  - `shared/envelope.ts`: Vault
  - `Check.tsx`: Check, Sides, emptySide
  - `Results.tsx`: Results
  - `Start.tsx`: Start
  - `copy/start.ts`: start
  - `read.ts`: Source, readText
- **Check.tsx**
  - `fixtures/tempting-rewrite.json`: (default)
  - `shared/contracts.ts`: Cost, Logic, Node, Proof
  - `shared/envelope.ts`: RuleJson, Vault, toLogic
  - `api.ts`: CallFailed, call
  - `copy/check.ts`: check
  - `copy/files.ts`: FILE_ERROR
  - `copy/proof.ts`: VERDICT
  - `flow.ts`: Checked, checkPair
  - `read.ts`: FileError, Read, Source, pretty, readFile, readText, sameName
  - `ui.tsx`: Assumptions, Button, Counterexample, FileButton, Notice, Status, StatusMark, Steps, Technical, Title, useSteps
  - `words.ts`: cost, steps, why
- **Results.tsx**
  - `shared/contracts.ts`: Outcome, RuleResult
  - `shared/envelope.ts`: Vault
  - `App.tsx`: File_
  - `Rule.tsx`: Rule
  - `api.ts`: CallFailed
  - `copy/check.ts`: check
  - `copy/results.ts`: OUTCOME, results
  - `copy/rule.ts`: rule
  - `flow.ts`: FinalFile, analyzeAll, buildFinal
  - `ui.tsx`: Button, Notice, Status, StatusMark, Technical, Title
  - `words.ts`: cost
- **Rule.tsx**
  - `shared/contracts.ts`: RuleResult
  - `shared/envelope.ts`: RuleJson, Vault, fromLogic, toLogic
  - `Results.tsx`: OUTCOME_MARK
  - `copy/results.ts`: OUTCOME
  - `copy/rule.ts`: rule
  - `read.ts`: pretty
  - `ui.tsx`: Assumptions, Button, Counterexample, StatusMark, Steps, Title, useSteps
  - `words.ts`: cost, why
- **Start.tsx**
  - `copy/files.ts`: FILE_ERROR
  - `copy/start.ts`: start
  - `read.ts`: FileError, Source, readFile
  - `ui.tsx`: Button, FileButton, Notice, Title
- **api.ts**
  - `shared/contracts.ts`: ErrorCode, Reply, Resolvers
  - `dev/adapter.ts`: (loaded when needed)
- **copy/check.ts**
  - `copy/count.ts`: n
- **copy/count.ts** uses no other file
- **copy/files.ts**
  - `read.ts`: FileError
- **copy/proof.ts**
  - `shared/contracts.ts`: AssumptionId, Proof, UnknownReason
  - `copy/count.ts`: n
- **copy/results.ts**
  - `shared/contracts.ts`: Outcome
  - `copy/count.ts`: n, rules
- **copy/rule.ts**
  - `shared/contracts.ts`: RewriteId, Warning
  - `copy/count.ts`: n
- **copy/start.ts** uses no other file
- **copy/words.ts**
  - `copy/count.ts`: n
- **dev/adapter.ts** uses no other file
- **flow.ts**
  - `shared/contracts.ts`: LIMITS, Logic, Proof, RuleResult
  - `shared/envelope.ts`: Parsed, RuleJson, Vault, batch, fromLogic, pair, toLogic, wrap
  - `api.ts`: CallFailed, call
  - `read.ts`: HIDDEN, readText
- **main.tsx**
  - `App.tsx`: App
  - `api.ts`: followTheme
  - `styles.css`: (whole file)
- **read.ts**
  - `shared/contracts.ts`: LIMITS
  - `shared/envelope.ts`: Parsed, RuleJson, isRule, parseExport
- **styles.css** uses no other file
- **ui.tsx**
  - `shared/contracts.ts`: Logic, Proof, Witness
  - `copy/check.ts`: check
  - `copy/proof.ts`: MODEL_LIMIT, lanes, proof
  - `copy/words.ts`: words
  - `words.ts`: Effect, Mark, Step, compareSteps, steps, story
- **words.ts**
  - `shared/contracts.ts`: Cost, Logic, Node, PathCost, Proof, Witness
  - `copy/proof.ts`: reason
  - `copy/words.ts`: words

## src

- **actions.ts**
  - `shared/contracts.ts`: ActionError, Cost, ErrorCode, ExplainCostOut, Explained, LIMITS, Node, OptimizeRuleOut, PathCost, Proof, VerifyRuleOut, Witness
  - `shared/envelope.ts`: Parsed, RuleJson, Vault, fromLogic, isRule, pair, parseExport, sameEnvelope, toLogic, wrap
  - `adapt.ts`: analyzeOne, explain, verify, version
  - `resolvers.ts`: ANALYZE_BUDGET, ROUNDED, VERIFY_BUDGET
  - `validate.ts`: codeOf, guard, hasRoundedNumber, repeatsKey
- **adapt.ts**
  - `shared/contracts.ts`: EngineIn, EngineOut, EngineResult, Explained, Logic, Proof, RuleResult
  - `engine/index.ts`: EngineCrash, engine
- **engine/index.ts**
  - `engine/asm.js`: (loaded when needed)
  - `engine/wasm-bytes.js`: (default)
- **index.ts**
  - `actions.ts`: explainCost, optimizeRule, verifyRule
  - `resolvers.ts`: handlers
- **resolvers.ts**
  - `shared/contracts.ts`: Logic, Proof, Reply, Resolvers, RuleResult
  - `adapt.ts`: analyzeOne, explain, verify, version
  - `engine/index.ts`: EngineUnavailable, backend
  - `validate.ts`: Bad, analyzeInput, codeOf, explainInput, hasRoundedNumber, healthInput, verifyInput
- **validate.ts**
  - `shared/contracts.ts`: ErrorCode, LIMITS, Logic
  - `adapt.ts`: NotARule
  - `engine/index.ts`: EngineCrash, EngineUnavailable

## shared

- **contracts.ts** uses no other file
- **envelope.ts**
  - `contracts.ts`: Logic, Node, Unknown

## engine/src

- **api.rs**
  - `exec.rs`: Ctx, PRICING_MODEL, Reason, Stop, action_steps
  - `ir.rs`: (everything)
  - `rewrite.rs`: Profile, Report, optimize_in
  - `verify.rs`: FUEL, PathCost, Verdict, cost_within, verify_within
- **bin/measure.rs**
  - `exec.rs`: Ctx
  - `ir.rs`: (everything)
  - `mutate.rs`: (the module)
  - `rewrite.rs`: (everything)
  - `verify.rs`: (everything)
- **exec.rs**
  - `ir.rs`: (everything)
  - `jql.rs`: (the module), Jql
  - `rewrite.rs`: lifts
- **ir.rs** uses no other file
- **jql.rs** uses no other file
- **lib.rs** uses no other file
- **mutate.rs**
  - `exec.rs`: action_steps
  - `ir.rs`: (everything)
  - `rewrite.rs`: sequences
- **rewrite.rs**
  - `exec.rs`: (the module)
  - `ir.rs`: (everything)
  - `jql.rs`: (the module)
  - `verify.rs`: BRANCH_ITEMS, EDITS_OK, FRESH_INDEX, FUEL, NO_EDIT, PathCost, TRIGGER_DATA, Verdict, leaves, verify, verify_within
- **verify.rs**
  - `exec.rs`: (everything)
  - `ir.rs`: (everything)

Generated code is not read: `src/engine/asm.js` and `src/engine/wasm-bytes.js`.
