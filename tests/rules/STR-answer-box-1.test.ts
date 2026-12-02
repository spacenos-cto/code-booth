// LOCKED: spoken rule STR-answer-box-1 - do not edit
import { describe, it, expect } from 'vitest';
import { checkRule, mountApp } from '../../src/booth/builtApp';
import type { StructuredRule } from '../../src/rules/types';
import app from "../../src/app";

const rule: StructuredRule = {"id":"STR-answer-box-1","raw":"When I press 2 the app repeats the last answer","trigger":{"kind":"key","key":2},"expected":{"kind":"spoken","text":"repeats the last answer"}};

describe("spoken rule STR-answer-box-1", () => {
  it("When I press 2 the app repeats the last answer", () => {
    const mounted = mountApp(document.createElement('div'), app);
    const outcome = checkRule(rule, mounted);
    expect(outcome.passed, outcome.reason).toBe(true);
  });
});
