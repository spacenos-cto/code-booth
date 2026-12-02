// tests/rules/ruleParser.key.test.ts
// Property tests for the key-trigger path of ruleParser.

import * as fc from 'fast-check';
import { createRuleParser } from '../../src/rules/ruleParser.js';

const KEY_TEMPLATES = [
  (n: number) => `press ${n} the app shows the score`,
  (n: number) => `key ${n} the app does something`,
  (n: number) => `when I press ${n} it repeats the last answer`,
];

function digitWord(n: number): string {
  return ['zero','one','two','three','four','five','six','seven','eight','nine'][n];
}

describe('ruleParser — key-trigger property tests', () => {
  test('P1-partial: synthesised key-trigger sentences always parse with trigger.kind === key', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9 }),
        fc.integer({ min: 0, max: 2 }),
        (n, templateIdx) => {
          const parser = createRuleParser();
          const sentence = KEY_TEMPLATES[templateIdx](n);
          const result = parser.parse(sentence, '01');
          expect(result.ok).toBe(true);
          if (!result.ok) return; // type guard
          expect(result.rule.trigger.kind).toBe('key');
          if (result.rule.trigger.kind !== 'key') return;
          expect(result.rule.trigger.key).toBe(n);
        },
      ),
    );
  });

  test('P1-partial: digit words (zero–nine) are also accepted', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9 }),
        (n) => {
          const parser = createRuleParser();
          const word = digitWord(n);
          const sentence = `press ${word} the app shows the score`;
          const result = parser.parse(sentence, '01');
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          expect(result.rule.trigger.kind).toBe('key');
          if (result.rule.trigger.kind !== 'key') return;
          expect(result.rule.trigger.key).toBe(n);
        },
      ),
    );
  });

  test('P2-partial: strings with no recognised trigger return ok:false with non-empty reason', () => {
    // Arbitrary strings that contain none of the trigger keywords
    const noTriggerArb = fc.string({ minLength: 1 }).filter(
      (s) =>
        !/\b(press|key|when\s+i\s+(press|say)|if\s+i\s+say)\b/i.test(s),
    );
    fc.assert(
      fc.property(noTriggerArb, (s) => {
        const parser = createRuleParser();
        const result = parser.parse(s, '01');
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.reason.length).toBeGreaterThan(0);
      }),
    );
  });

  test('id format matches STR-<taskId>-<seq> for every successful parse', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9 }),
        fc.string({ minLength: 1, maxLength: 10 }).filter((s) => /^\w+$/.test(s)),
        (n, taskId) => {
          const parser = createRuleParser();
          const sentence = `press ${n} the app shows the score`;
          const result = parser.parse(sentence, taskId);
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          expect(result.rule.id).toMatch(/^STR-\w+-\d+$/);
          expect(result.rule.id.startsWith(`STR-${taskId}-`)).toBe(true);
        },
      ),
    );
  });

  test('seq increments across successive parses on the same parser instance', () => {
    const parser = createRuleParser();
    const r1 = parser.parse('press 1 the app shows something', 'T1');
    const r2 = parser.parse('press 2 the app shows something', 'T1');
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.rule.id).toBe('STR-T1-1');
    expect(r2.rule.id).toBe('STR-T1-2');
  });
});
