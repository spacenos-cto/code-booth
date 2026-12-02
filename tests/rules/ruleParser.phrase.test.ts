// tests/rules/ruleParser.phrase.test.ts
// Property tests for the phrase-trigger path of ruleParser (TASK-STR-03).
// Also re-runs key-trigger regression to confirm no regressions.

import * as fc from 'fast-check';
import { createRuleParser } from '../../src/rules/ruleParser.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

/** Derive the read-back line from a parsed rule (shape readBack will receive). */
function readBackLine(trigger: string, expected: string): string {
  return `Rule: ${trigger} → ${expected}`;
}

// Arbitraries for phrase-trigger sentences.
// We control the prefix and suffix so the parser can always find a trigger.
const PHRASE_PREFIXES = ['when I say', 'if I say'];

const shortWordArb = fc.stringMatching(/^[a-z]{2,8}$/).filter(
  (w) => !['press', 'key', 'when', 'say', 'if'].includes(w),
);

const phraseSentenceArb: fc.Arbitrary<string> = fc.record({
  prefix: fc.constantFrom(...PHRASE_PREFIXES),
  phrase: shortWordArb,
  result: shortWordArb,
}).map(({ prefix, phrase, result }) => `${prefix} ${phrase} the app ${result}`);

// ---------------------------------------------------------------------------
// P1-partial: phrase-trigger sentences always parse with trigger.kind === 'phrase'
// ---------------------------------------------------------------------------

describe('ruleParser — phrase-trigger property tests', () => {
  test('P1-partial: synthesised phrase-trigger sentences always return ok:true with trigger.kind=phrase', () => {
    fc.assert(
      fc.property(phraseSentenceArb, (sentence) => {
        const parser = createRuleParser();
        const result = parser.parse(sentence, '03');
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.rule.trigger.kind).toBe('phrase');
      }),
    );
  });

  test('P1-partial: "when I say" captures a non-empty phrase text', () => {
    const parser = createRuleParser();
    const r = parser.parse('when I say repeat the app reads the last answer', '03');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rule.trigger.kind).toBe('phrase');
    if (r.rule.trigger.kind !== 'phrase') return;
    // The parser captures everything after "when I say" up to end-of-clause.
    expect(r.rule.trigger.text.length).toBeGreaterThan(0);
    expect(r.rule.trigger.text).toContain('repeat');
  });

  test('P1-partial: "if I say" captures a non-empty phrase text', () => {
    const parser = createRuleParser();
    const r = parser.parse('if I say stop the app stops', '03');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rule.trigger.kind).toBe('phrase');
    if (r.rule.trigger.kind !== 'phrase') return;
    expect(r.rule.trigger.text.length).toBeGreaterThan(0);
    expect(r.rule.trigger.text).toContain('stop');
  });

  // ---------------------------------------------------------------------------
  // P5-partial: every read-back line derived from a parsed rule is ≤ 20 words
  // ---------------------------------------------------------------------------

  test('P5-partial: derived read-back line is ≤ 20 words for every parseable phrase rule', () => {
    fc.assert(
      fc.property(phraseSentenceArb, (sentence) => {
        const parser = createRuleParser();
        const result = parser.parse(sentence, '03');
        if (!result.ok) return; // skip unparseable (shouldn't happen with our arb)
        const { trigger, expected } = result.rule;
        const triggerStr =
          trigger.kind === 'key' ? `press ${trigger.key}` : `say ${trigger.text}`;
        const expectedStr =
          expected.kind === 'spoken' ? expected.text : expected.selector;
        const line = readBackLine(triggerStr, expectedStr);
        expect(wordCount(line)).toBeLessThanOrEqual(20);
      }),
    );
  });

  // Also check key-trigger rules satisfy P5
  test('P5-partial: derived read-back line is ≤ 20 words for every parseable key rule', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9 }), (n) => {
        const parser = createRuleParser();
        const sentence = `press ${n} the app shows the score`;
        const result = parser.parse(sentence, '03');
        if (!result.ok) return;
        const { trigger, expected } = result.rule;
        const triggerStr =
          trigger.kind === 'key' ? `press ${trigger.key}` : `say ${trigger.text}`;
        const expectedStr =
          expected.kind === 'spoken' ? expected.text : expected.selector;
        const line = readBackLine(triggerStr, expectedStr);
        expect(wordCount(line)).toBeLessThanOrEqual(20);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // Regression: key-trigger tests still pass after phrase-trigger extension
  // ---------------------------------------------------------------------------

  test('regression P1: key-trigger sentences still parse correctly', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9 }),
        fc.constantFrom(
          (n: number) => `press ${n} the app shows the score`,
          (n: number) => `key ${n} the app does something`,
          (n: number) => `when I press ${n} it repeats the last answer`,
        ),
        (n, template) => {
          const parser = createRuleParser();
          const sentence = template(n);
          const result = parser.parse(sentence, '03');
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          expect(result.rule.trigger.kind).toBe('key');
          if (result.rule.trigger.kind !== 'key') return;
          expect(result.rule.trigger.key).toBe(n);
        },
      ),
    );
  });

  test('regression P2: strings with no trigger still return ok:false', () => {
    const noTriggerArb = fc.string({ minLength: 1 }).filter(
      (s) =>
        !/\b(press|key|when\s+i\s+(press|say)|if\s+i\s+say)\b/i.test(s),
    );
    fc.assert(
      fc.property(noTriggerArb, (s) => {
        const parser = createRuleParser();
        const result = parser.parse(s, '03');
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.reason.length).toBeGreaterThan(0);
      }),
    );
  });
});
