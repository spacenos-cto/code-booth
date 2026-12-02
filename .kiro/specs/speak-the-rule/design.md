# Speak-the-Rule — Design

## Overview

Four modules carry the full speak-the-rule pipeline. Each exports a single named factory function (per project convention). No module holds mutable state outside the object it returns.

```
spoken text
    │
    ▼
ruleParser        → StructuredRule | ParseFailure
    │
    ├── ParseFailure → readBack ("I did not understand that rule")
    │
    └── StructuredRule
            │
            ▼
        readBack      ← presents rule text to student; awaits key 1 / 8 / 9
            │
            ├── key 8 → discard, re-prompt
            ├── key 9 → cancel, announce, done (no file)
            │
            └── key 1 → approve
                    │
                    ▼
            lockedTestWriter  → writes tests/rules/<id>.test.ts
                    │
                    ▼
            ruleGate          → blocks task-done unless all locked tests pass
```

---

## Module: `src/rules/ruleParser.ts`

### Responsibility
Convert raw spoken text into a `StructuredRule`, or return a `ParseFailure` when the text cannot be mapped.

### Exported factory
```ts
export function createRuleParser(): RuleParser
```

### Types
```ts
type Trigger =
  | { kind: 'key'; key: number }          // e.g. "press 2"
  | { kind: 'phrase'; text: string };     // e.g. "say repeat"

type ExpectedResult =
  | { kind: 'spoken'; text: string }      // e.g. "repeats the last answer"
  | { kind: 'visible'; selector: string } // e.g. "shows the score"

type StructuredRule = {
  id: string;           // generated: "STR-<taskId>-<seq>"
  raw: string;          // original spoken text, verbatim
  trigger: Trigger;
  expected: ExpectedResult;
};

type ParseFailure = { ok: false; reason: string };
type ParseResult  = { ok: true; rule: StructuredRule } | ParseFailure;
```

### Parsing contract
1. Scan for key trigger patterns: "press N", "key N", "when I press N".
2. Scan for phrase trigger patterns: "when I say …", "if I say …".
3. Extract expected result after "the app …", "it …", or "should …".
4. If neither a trigger nor an expected result can be extracted, return `ParseFailure`.
5. `id` is assigned by the parser using an injected counter (testable without side effects).

### Error speech
On `ParseFailure` the caller receives the failure; `readBack` speaks: "I did not understand that rule." (5 words — well under the 20-word cap.)

---

## Module: `src/rules/lockedTestWriter.ts`

### Responsibility
Accept an approved `StructuredRule` and write exactly one Vitest test file. Never called on a cancelled or changed rule.

### Exported factory
```ts
export function createLockedTestWriter(fs: FileSystem): LockedTestWriter
```
(`FileSystem` is an injected interface over `node:fs/promises`, making the writer fully testable without touching disk.)

### Output contract
- Path: `tests/rules/<rule.id>.test.ts`
- First line: `// LOCKED: spoken rule <rule.id> - do not edit`
- One `it()` block whose description is `rule.raw` (the verbatim spoken text).
- The test body asserts the expected result against the trigger; body is generated from `rule.trigger` and `rule.expected`.
- File is written atomically (write to a `.tmp` path, then rename).

### Example output
```ts
// LOCKED: spoken rule STR-01-1 - do not edit
import { describe, it, expect } from 'vitest';

describe('spoken rule STR-01-1', () => {
  it('when I press 2 the app repeats the last answer', async () => {
    // trigger: key 2
    // expected spoken: "repeats the last answer"
    // assertion scaffold — filled in by task implementation
    expect(true).toBe(true); // placeholder; replace body, never the header
  });
});
```

### No-overwrite invariant
Before writing, check whether the target path exists. If it does, throw `LockedFileExistsError` rather than overwriting. This is the runtime complement to the hook-based protection.

---

## Module: `src/rules/ruleGate.ts`

### Responsibility
Decide whether a task is complete. Reports `done` only when all locked tests for that task pass. Kiro's own done signal is advisory only; this gate is the authority.

### Exported factory
```ts
export function createRuleGate(runner: TestRunner): RuleGate
```
(`TestRunner` is an injected interface over Vitest's programmatic API.)

### Interface
```ts
type GateResult =
  | { done: true }
  | { done: false; failingTests: string[] };

interface RuleGate {
  check(taskId: string): Promise<GateResult>;
}
```

### Logic
1. Collect all files matching `tests/rules/<taskId>-*.test.ts`.
2. Run them via the injected runner.
3. If any test fails or the set is empty (no locked tests exist), return `done: false` with the list of failing or missing test ids.
4. Return `done: true` only when the set is non-empty and all pass.

---

## Module: `src/voice/readBack.ts`

### Responsibility
Speak a line to the student and return which confirmation key was pressed (1, 8, or 9). Enforces the 20-word cap on every utterance.

### Exported factory
```ts
export function createReadBack(synth: SpeechSynthesisAdapter, keypad: KeypadAdapter): ReadBack
```

### Interface
```ts
type ConfirmKey = 1 | 8 | 9;

interface ReadBack {
  present(line: string): Promise<ConfirmKey>;
}
```

### Behaviour
1. Count words in `line`; throw `LineTooLongError` if count > 20 (never speaks an over-length line).
2. Speak the line via `synth.speak()`.
3. Wait for the next keypad event; accept only 1, 8, or 9; ignore all others.
4. Return the pressed key.

### Audio discipline
Calls `synth.speak()` only when the queue is silent (per voice.md: sounds never overlap speech).

---

## Correctness properties for fast-check

### P1 — One file per approved rule
```
∀ rule ∈ validRules:
  approve(rule) produces exactly one file at tests/rules/<rule.id>.test.ts
```
*Strategy:* generate arbitrary `StructuredRule` values; run `lockedTestWriter.write(rule)`; assert the mock `FileSystem` received exactly one write call with the correct path.

### P2 — No file on reject or cancel
```
∀ rule ∈ validRules, action ∈ { change, cancel }:
  action(rule) produces zero files
```
*Strategy:* simulate key 8 and key 9 presses after `readBack.present()`; assert the mock `FileSystem` received zero write calls.

### P3 — Locked file immutable after creation
```
∀ locked file f, ∀ task t after f was written:
  contents(f) after t === contents(f) before t
```
*Strategy:* write a file, run an arbitrary sequence of `lockedTestWriter.write()` calls with different rule ids, assert the first file's mock content is unchanged; also assert `LockedFileExistsError` is thrown on a collision.

### P4 — Gate never done while a test fails
```
∀ state where any locked test for taskId fails:
  ruleGate.check(taskId).done === false
```
*Strategy:* generate arbitrary sets of test outcomes (some failing); assert `check()` returns `done: false` whenever the failing set is non-empty; assert `failingTests` lists exactly the failing ids.

### P5 — Every read-back line ≤ 20 words
```
∀ line ∈ readBackLines:
  wordCount(line) ≤ 20
```
*Strategy:* generate arbitrary `StructuredRule` values; derive the read-back string from the rule; assert `wordCount ≤ 20`. Separately assert that `readBack.present()` throws `LineTooLongError` when given a string of 21+ words, so the guard is reachable.

---

## Cross-cutting constraints

| Constraint | Enforced by |
|---|---|
| No `any` in TypeScript | `strict: true` in tsconfig |
| Single factory export per module | Lint rule / code review |
| Locked header on first line | `lockedTestWriter` asserts position 0 |
| No overwrite of locked file | `LockedFileExistsError` + pre-commit hook |
| 20-word cap | `readBack` word-count guard |
| Audio never overlaps speech | `synth` adapter queues all calls |
