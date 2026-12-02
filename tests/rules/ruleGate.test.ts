// tests/rules/ruleGate.test.ts
// Property tests for src/rules/ruleGate.ts (TASK-STR-06).

import * as fc from 'fast-check';
import { createRuleGate, type TestOutcome, type TestRunner } from '../../src/rules/ruleGate.js';

// ---------------------------------------------------------------------------
// Stub TestRunner
// ---------------------------------------------------------------------------

function makeRunner(outcomes: TestOutcome[]): TestRunner {
  return {
    async run(_taskId: string) {
      return outcomes;
    },
  };
}

/** Runner that records every taskId it was called with. */
function makeSpyRunner(outcomes: TestOutcome[]) {
  const calls: string[] = [];
  const runner: TestRunner = {
    async run(taskId: string) {
      calls.push(taskId);
      return outcomes;
    },
  };
  return { runner, calls };
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const outcomeArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 20 }),
  passed: fc.boolean(),
});

const nonEmptyOutcomesArb = fc.array(outcomeArb, { minLength: 1 });

const taskIdArb = fc
  .string({ minLength: 1, maxLength: 10 })
  .filter((s) => /^[A-Za-z0-9_-]+$/.test(s));

// ---------------------------------------------------------------------------
// P4: when any test fails, check() returns done:false with failing ids
// ---------------------------------------------------------------------------

describe('ruleGate — property tests', () => {
  test('P4: any failing outcome → done:false with exactly the failing ids in failingTests', async () => {
    // Outcomes where at least one is failing.
    const withFailureArb = nonEmptyOutcomesArb.filter((os) =>
      os.some((o) => !o.passed),
    );

    await fc.assert(
      fc.asyncProperty(withFailureArb, taskIdArb, async (outcomes, taskId) => {
        const gate = createRuleGate(makeRunner(outcomes));
        const result = await gate.check(taskId);

        expect(result.done).toBe(false);
        if (result.done) return;

        const expectedFailingIds = outcomes
          .filter((o) => !o.passed)
          .map((o) => o.id);

        expect(result.failingTests).toEqual(expect.arrayContaining(expectedFailingIds));
        expect(expectedFailingIds).toEqual(expect.arrayContaining(result.failingTests));
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P4-empty: empty test set → done:false
  // ---------------------------------------------------------------------------

  test('P4-empty: empty locked-test set returns done:false', async () => {
    const gate = createRuleGate(makeRunner([]));
    const result = await gate.check('T1');
    expect(result.done).toBe(false);
    if (!result.done) {
      expect(result.failingTests).toEqual([]);
    }
  });

  // ---------------------------------------------------------------------------
  // P4-all-pass: all pass and set is non-empty → done:true; failingTests is []
  // ---------------------------------------------------------------------------

  test('P4-all-pass: all tests pass → done:true with empty failingTests', async () => {
    const allPassArb = fc.array(
      fc.record({ id: fc.string({ minLength: 1 }), passed: fc.constant(true) }),
      { minLength: 1 },
    );

    await fc.assert(
      fc.asyncProperty(allPassArb, taskIdArb, async (outcomes, taskId) => {
        const gate = createRuleGate(makeRunner(outcomes));
        const result = await gate.check(taskId);

        expect(result.done).toBe(true);
        // failingTests must be empty (not absent) when done:true
        expect(result.failingTests).toEqual([]);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // runner is called exactly once per check() invocation
  // ---------------------------------------------------------------------------

  test('runner is called exactly once per check() call', async () => {
    await fc.assert(
      fc.asyncProperty(nonEmptyOutcomesArb, taskIdArb, async (outcomes, taskId) => {
        const { runner, calls } = makeSpyRunner(outcomes);
        const gate = createRuleGate(runner);

        await gate.check(taskId);

        expect(calls).toHaveLength(1);
        expect(calls[0]).toBe(taskId);
      }),
    );
  });
});
