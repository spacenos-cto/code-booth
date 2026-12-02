# Speak-the-Rule — Tasks

Each task is independently implementable and ends with a runnable Vitest suite. A task is done only when every locked rule test for that task passes (REQ-STR-08 / ruleGate).

---

## TASK-STR-01 · Define shared types

**Scope:** `src/rules/types.ts`

Create the TypeScript types shared across all rule modules: `Trigger`, `ExpectedResult`, `StructuredRule`, `ParseFailure`, `ParseResult`, `GateResult`, `LockedFileExistsError`, `LineTooLongError`.
No runtime logic — types and error classes only.

**Adds property tests:**
- None (types only). Compile-time check: `tsc --noEmit` must pass with `strict: true`.

**Acceptance:** `tsc --noEmit` exits 0; every other task can import from `types.ts` without a type error.

---

## TASK-STR-02 · Implement `ruleParser` — key-trigger path

**Scope:** `src/rules/ruleParser.ts`

Implement `createRuleParser()`. Handle only key-trigger patterns ("press N", "key N", "when I press N") in this task. Phrase triggers come in TASK-STR-03. Return `ParseFailure` for anything unrecognised.

**Adds property tests** (`tests/rules/ruleParser.key.test.ts`):
- P1-partial: `fc.integer({ min: 0, max: 9 })` → synthesise a key-trigger sentence → `parse()` returns `ok: true` with `trigger.kind === 'key'` and `trigger.key === N`.
- P2-partial: arbitrary strings containing no recognised trigger pattern → `parse()` returns `ok: false`.
- Assert `id` format matches `STR-<taskId>-<seq>` for every successful parse.

**Acceptance:** all property tests pass; `ParseFailure.reason` is non-empty on every failure.

---

## TASK-STR-03 · Implement `ruleParser` — phrase-trigger path

**Scope:** `src/rules/ruleParser.ts` (extend)

Add phrase-trigger extraction ("when I say …", "if I say …") and expected-result extraction ("the app …", "it …", "should …").

**Adds property tests** (`tests/rules/ruleParser.phrase.test.ts`):
- P1-partial: generate phrase-trigger sentences → `parse()` returns `ok: true` with `trigger.kind === 'phrase'`.
- P5-partial: for every successfully parsed rule, derive the read-back line (`"Rule: <trigger> → <expected>"`) and assert `wordCount ≤ 20`. Covers the shape of text `readBack` will receive.
- Regression: re-run all key-trigger property tests to confirm no regression.

**Acceptance:** both test files pass; no `any` in the module.

---

## TASK-STR-04 · Implement `readBack`

**Scope:** `src/voice/readBack.ts`

Implement `createReadBack(synth, keypad)`. Inject stub adapters. Enforce the 20-word cap; throw `LineTooLongError` on violation. Wait for key 1, 8, or 9; ignore others.

**Adds property tests** (`tests/voice/readBack.test.ts`):
- P5: `fc.array(fc.word(), { minLength: 1, maxLength: 20 })` joined as a string → `present()` resolves without throwing; assert `synth.speak` was called once with that string.
- P5-guard: strings of 21+ words → `present()` throws `LineTooLongError` before calling `synth.speak`.
- P2-partial: simulate key 8 press → returned value is `8`; simulate key 9 → returned value is `9`; simulate key 1 → returned value is `1`.
- Assert ignored keys (0, 2–7, `*`, `#`) do not resolve the promise early.

**Acceptance:** all property tests pass; `synth.speak` is never called with an over-length line.

---

## TASK-STR-05 · Implement `lockedTestWriter`

**Scope:** `src/rules/lockedTestWriter.ts`

Implement `createLockedTestWriter(fs)` with an injected `FileSystem` interface. Write atomically (tmp → rename). Throw `LockedFileExistsError` on collision. First line of output must be the header comment.

**Adds property tests** (`tests/rules/lockedTestWriter.test.ts`):
- P1: arbitrary `StructuredRule` → `write(rule)` calls `fs.writeFile` exactly once at `tests/rules/<rule.id>.test.ts`; the written string starts with `// LOCKED: spoken rule <rule.id> - do not edit`.
- P3: write rule A, then attempt to write rule A again → second call throws `LockedFileExistsError`; mock `fs` content for A is unchanged.
- P3-extension: write rule A, write rule B (different id) → rule A's content is unchanged.
- Assert atomic write pattern: `fs.writeFile` is called on a `.tmp` path first, then `fs.rename` is called.

**Acceptance:** all property tests pass; no test writes to the real filesystem.

---

## TASK-STR-06 · Implement `ruleGate`

**Scope:** `src/rules/ruleGate.ts`

Implement `createRuleGate(runner)` with an injected `TestRunner` interface. Collect locked files by `taskId` glob, run them, return `GateResult`.

**Adds property tests** (`tests/rules/ruleGate.test.ts`):
- P4: `fc.array(fc.record({ id: fc.string(), passed: fc.boolean() }), { minLength: 1 })` → when any `passed === false`, `check()` returns `done: false` and `failingTests` contains exactly the failing ids.
- P4-empty: when the locked-test set is empty, `check()` returns `done: false` (no tests → never done).
- P4-all-pass: when all tests pass and set is non-empty, `check()` returns `done: true`.
- Assert `failingTests` is empty (not absent) when `done: true`.

**Acceptance:** all property tests pass; injected `runner` is called once per `check()` invocation.

---

## TASK-STR-07 · Wire the approval flow

**Scope:** `src/rules/approveRule.ts` (new integration module)

Create `approveRule(taskId, spokenText, deps)` that chains `ruleParser → readBack → lockedTestWriter` (on key 1) or returns early on key 8/9. Appends the EARS requirement line to the feature's `requirements.md` on approval.

**Adds property tests** (`tests/rules/approveRule.test.ts`):
- P1-integration: parseable rule + simulated key 1 → exactly one file written, requirements.md receives one new EARS line.
- P2-integration: parseable rule + simulated key 8 → zero files written, requirements.md unchanged.
- P2-integration: parseable rule + simulated key 9 → zero files written, requirements.md unchanged, `synth.speak` last said "Rule cancelled".
- P6 (REQ-STR-06): unparseable rule → zero files written, `synth.speak` was called with "I did not understand that rule".

**Acceptance:** all integration property tests pass using only stub adapters; no real I/O.

---

## TASK-STR-08 · Add the locked-file protection hook

**Scope:** `scripts/checkLockedFiles.ts`, `.husky/pre-commit` (or equivalent hook entry)

Write a Node script that reads `tests/rules/` and asserts the first line of each file matches the locked header. Exit non-zero if any file is missing the header or the header has been altered. Register as a pre-commit hook.

**Adds property tests** (`tests/scripts/checkLockedFiles.test.ts`):
- P3-hook: generate a valid locked file → script exits 0.
- P3-hook-tampered: same file with first line altered → script exits non-zero.
- P3-hook-deleted-header: first line removed → script exits non-zero.
- Assert the script reads only files matching `*.test.ts` under `tests/rules/`; other files are ignored.

**Acceptance:** hook test suite passes; `git commit` with a tampered locked file is rejected in a local test repo (manual smoke test documented in task PR description).

---

## TASK-STR-09 · Playwright screen-free check for rule flow

**Scope:** `tests/e2e/speakTheRule.spec.ts`

Write a Playwright spec (keyboard-only mode) covering the full happy path: student activates speak-rule, speaks a rule, hears read-back, presses 1, test file appears, `ruleGate.check()` returns done only after the test passes.

**Adds property tests:**
- Not property-based; this is a Playwright e2e spec exercising REQ-STR-01 through REQ-STR-05 and REQ-STR-07 through REQ-STR-08 end-to-end.
- Assert every interactive control touched during the flow has an accessible label (screen-free check requirement).
- Assert no control is reachable only by mouse.

**Acceptance:** Playwright spec passes in headed and headless mode; zero unlabelled controls reported.

---

## TASK-STR-10 · Fast-check regression bundle

**Scope:** `tests/rules/properties.bundle.test.ts`

Collect all five correctness properties (P1–P5) into one file that runs the full property suite with `fc.assert` and a fixed seed for determinism in CI. Each property is imported from its originating test file and re-exported as a named suite.

**Adds property tests:**
- Runs P1–P5 in one pass. No new logic; only bundling.
- Assert total property count is exactly 5 (guards against silent omission).

**Acceptance:** `vitest run tests/rules/properties.bundle.test.ts` exits 0; CI step added to run this file on every push.

---

## Task ordering

```
STR-01 (types)
  └── STR-02 (parser key)
        └── STR-03 (parser phrase)
              ├── STR-04 (readBack)        ← independent after STR-01
              ├── STR-05 (testWriter)      ← independent after STR-01
              └── STR-06 (ruleGate)        ← independent after STR-01
                    └── STR-07 (wire flow) ← needs STR-02–06
                          ├── STR-08 (hook)
                          └── STR-09 (e2e)
                                └── STR-10 (bundle)
```

STR-04, STR-05, and STR-06 may be developed in parallel after STR-01 is merged.
