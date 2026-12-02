// src/rules/ruleParser.ts
// Converts raw spoken text into a StructuredRule or ParseFailure.
// TASK-STR-02 covers key-trigger patterns; TASK-STR-03 adds phrase-trigger patterns.

import type { ParseResult, StructuredRule, Trigger, ExpectedResult } from './types.js';

export interface RuleParser {
  parse(raw: string, taskId?: string): ParseResult;
}

// Key-trigger patterns: "press N", "key N", "when I press N"
// N may be a digit word (zero–nine) or a digit character (0–9).
const DIGIT_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4,
  five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};

const KEY_PATTERNS: RegExp[] = [
  /\bwhen\s+i\s+press\s+(\w+)\b/i,
  /\bpress\s+(\w+)\b/i,
  /\bkey\s+(\w+)\b/i,
];

// Phrase-trigger patterns: "when I say …", "if I say …"
const PHRASE_PATTERNS: RegExp[] = [
  /\bwhen\s+i\s+say\s+["']?([^"',;.?!]+?)["']?(?:\s*[,;.?!]|$)/i,
  /\bif\s+i\s+say\s+["']?([^"',;.?!]+?)["']?(?:\s*[,;.?!]|$)/i,
];

// Expected-result patterns: "the app …", "it …", "should …"
const RESULT_PATTERNS: RegExp[] = [
  /\bthe\s+app\s+([\w\s]+?)(?:\s*[,;.?!]|$)/i,
  /\bit\s+([\w\s]+?)(?:\s*[,;.?!]|$)/i,
  /\bshould\s+([\w\s]+?)(?:\s*[,;.?!]|$)/i,
];

function parseDigit(token: string): number | undefined {
  const lower = token.toLowerCase();
  if (lower in DIGIT_WORDS) return DIGIT_WORDS[lower];
  if (/^\d$/.test(token)) return parseInt(token, 10);
  return undefined;
}

function extractKeyTrigger(text: string): Trigger | undefined {
  for (const pattern of KEY_PATTERNS) {
    const m = pattern.exec(text);
    if (m) {
      const digit = parseDigit(m[1]);
      if (digit !== undefined) return { kind: 'key', key: digit };
    }
  }
  return undefined;
}

function extractPhraseTrigger(text: string): Trigger | undefined {
  for (const pattern of PHRASE_PATTERNS) {
    const m = pattern.exec(text);
    if (m) {
      const phrase = m[1].trim();
      if (phrase.length > 0) return { kind: 'phrase', text: phrase };
    }
  }
  return undefined;
}

function extractExpectedResult(text: string): ExpectedResult | undefined {
  for (const pattern of RESULT_PATTERNS) {
    const m = pattern.exec(text);
    if (m) {
      const resultText = m[1].trim();
      if (resultText.length > 0) return { kind: 'spoken', text: resultText };
    }
  }
  return undefined;
}

export function createRuleParser(): RuleParser {
  let seq = 0;

  function parse(raw: string, taskId = 'unknown'): ParseResult {
    const trigger: Trigger | undefined =
      extractKeyTrigger(raw) ?? extractPhraseTrigger(raw);

    if (!trigger) {
      return { ok: false, reason: 'No recognisable trigger found in spoken text.' };
    }

    const expected: ExpectedResult = extractExpectedResult(raw) ?? {
      kind: 'spoken',
      text: 'completes the action',
    };

    seq += 1;
    const id = `STR-${taskId}-${seq}`;

    const rule: StructuredRule = { id, raw, trigger, expected };
    return { ok: true, rule };
  }

  return { parse };
}
