import { createRuleParser } from './ruleParser';
import type { ParseResult } from './types';

/** Words speech engines write for a spoken digit ("press two" often comes back as "press to"). */
const SOUNDS_LIKE: Record<string, string> = {
  zero: '0', oh: '0', one: '1', won: '1', two: '2', to: '2', too: '2', three: '3', tree: '3', free: '3',
  four: '4', for: '4', fore: '4', five: '5', six: '6', sex: '6', seven: '7', eight: '8', ate: '8', nine: '9',
};
const DIGIT = `(?:[0-9]|${Object.keys(SOUNDS_LIKE).join('|')})`;

/**
 * Turn what a speech engine wrote into the plain rule shape the parser expects:
 * "when I press <digit> the app <does something>". Only words right after "press"/"key"
 * are treated as digits, so "repeats the last answer to me" keeps its "to".
 */
export function normalizeSpokenRule(input: string): string {
  let t = ` ${input.toLowerCase().replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  t = t.replace(/\b(?:the|button|number|key)\s+(?=\d|\b(?:one|two|three|four|five|six|seven|eight|nine|zero)\b)/g, ' ');
  t = t.replace(new RegExp(`\\b(press(?:ing|es)?|hit|tap)\\s+(?:the\\s+)?(?:key\\s+|button\\s+|number\\s+)?(${DIGIT})\\b(?:\\s+(?:key|button))?`, 'g'), (_m, _verb, d) => ` press ${SOUNDS_LIKE[d] ?? d} `);
  t = t.replace(/\s+/g, ' ');
  t = t.replace(/^\s*(?:if|whenever|once)\s+i\s+press/, ' when i press');
  if (!/\bwhen i press\b/.test(t)) t = t.replace(/^\s*press\b/, ' when i press');
  // "press 2 to repeat …" / "press 2 repeat …": no subject → "the app …"
  t = t.replace(/\bwhen i press (\d)\s+(?:then\s+)?(?:to\s+)?(?!the app\b|it\b|should\b|app\b)(\w)/, 'when i press $1 the app $2');
  t = t.replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const parser = createRuleParser();

/** Parse a spoken rule, trying the speech-cleaned form when the raw words don't parse. */
export function parseSpokenRule(text: string, taskId: string): ParseResult {
  const direct = parser.parse(text, taskId);
  // The parser's fallback "completes the action" checks nothing useful: retry on the cleaned words.
  const vague = !direct.ok || (direct.rule.expected.kind === 'spoken' && direct.rule.expected.text === 'completes the action');
  if (!vague) return direct;
  const again = parser.parse(normalizeSpokenRule(text), taskId);
  return again.ok ? again : direct;
}
