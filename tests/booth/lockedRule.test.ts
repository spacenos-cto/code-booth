import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { renderLockedTest } from '../../src/rules/lockedTestWriter';
import { createRuleParser } from '../../src/rules/ruleParser';
import { checkRule, mountApp } from '../../src/booth/builtApp';
import { answerBoxV1, answerBoxV2, answerBoxV3 } from '../../src/booth/demoDriver';
import type { StructuredRule } from '../../src/rules/types';

const rule = (() => {
  const r = createRuleParser().parse('When I press 2 the app repeats the last answer', 'answer-box');
  if (!r.ok) throw new Error(r.reason);
  return r.rule;
})();

describe('a locked rule is a real check, never a placeholder', () => {
  it('the rendered test runs checkRule, with no always-true assertion', () => {
    const text = renderLockedTest(rule);
    expect(text.split('\n')[0]).toBe(`// LOCKED: spoken rule ${rule.id} - do not edit`);
    expect(text).toContain('checkRule(rule, mounted)');
    expect(text).not.toMatch(/expect\(true\)/);
  });

  it('the same rule fails Kiro try 1 and passes try 2 and 3', () => {
    const run = (app: typeof answerBoxV1) => checkRule(rule, mountApp(document.createElement('div'), app)).passed;
    expect(run(answerBoxV1)).toBe(false);
    expect(run(answerBoxV2)).toBe(true);
    expect(run(answerBoxV3)).toBe(true);
  });

  it('property: any spoken text is embedded safely (the rule survives a round trip)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (raw) => {
        const r: StructuredRule = { ...rule, raw };
        const text = renderLockedTest(r);
        const line = text.split('\n').find((l) => l.startsWith('const rule: StructuredRule = '))!;
        expect(JSON.parse(line.slice('const rule: StructuredRule = '.length, -1))).toEqual(r);
      }),
    );
  });
});
