// src/rules/ruleGate.ts
// Decides whether a task is complete: done only when all locked tests for that
// task pass and the locked-test set is non-empty.

import type { GateResult } from './types.js';

// ---------------------------------------------------------------------------
// TestRunner interface (injected; wraps Vitest's programmatic API in tests)
// ---------------------------------------------------------------------------

export interface TestOutcome {
  id: string;
  passed: boolean;
}

export interface TestRunner {
  /**
   * Run locked test files matching `tests/rules/<taskId>-*.test.ts`.
   * Returns one outcome per file. An empty array means no locked tests exist.
   */
  run(taskId: string): Promise<TestOutcome[]>;
}

// ---------------------------------------------------------------------------
// RuleGate interface
// ---------------------------------------------------------------------------

export interface RuleGate {
  check(taskId: string): Promise<GateResult>;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createRuleGate(runner: TestRunner): RuleGate {
  async function check(taskId: string): Promise<GateResult> {
    const outcomes = await runner.run(taskId);

    // No locked tests → never done.
    if (outcomes.length === 0) {
      return { done: false, failingTests: [] };
    }

    const failingTests = outcomes
      .filter((o) => !o.passed)
      .map((o) => o.id);

    if (failingTests.length > 0) {
      return { done: false, failingTests };
    }

    return { done: true, failingTests: [] };
  }

  return { check };
}
