/**
 * Lock a spoken rule from the command line, through the same speak-the-rule flow:
 *   npx vite-node scripts/lock-rule.ts "When I press 2 the app repeats the last answer"
 * Parses the rule, writes tests/rules/<id>.test.ts with Kiro's lockedTestWriter. Refuses to overwrite.
 */
import { promises as fsp, existsSync } from 'node:fs';
import { createRuleParser } from '../src/rules/ruleParser';
import { normalizeSpokenRule } from '../src/rules/normalizeSpeech';
import { createLockedTestWriter } from '../src/rules/lockedTestWriter';

const args = process.argv.slice(2);
const dryFlag = args.indexOf('--dry');
const dry = dryFlag >= 0;
if (dry) args.splice(dryFlag, 1);
const taskFlag = args.indexOf('--task');
const taskId = taskFlag >= 0 ? args.splice(taskFlag, 2)[1] : 'answer-box';
const text = args.join(' ').trim();
// Rule ids are sequential per task: skip ids already locked so nothing is ever overwritten.
const parser = createRuleParser();
// Speech engines write "press to" for "press two": parse the cleaned words when the raw ones are vague.
const first = parser.parse(text, taskId);
const vague = !first.ok || (first.rule.expected.kind === 'spoken' && first.rule.expected.text === 'completes the action');
const ruleText = vague ? normalizeSpokenRule(text) : text;
let parsed = vague ? parser.parse(ruleText, taskId) : first;
if (!parsed.ok && first.ok) parsed = first;
while (parsed.ok && existsSync(`tests/rules/${parsed.rule.id}.test.ts`)) parsed = parser.parse(ruleText, taskId);
if (dry) {
  // Read-back only (phone line): parse, never write.
  console.log(JSON.stringify(parsed));
  process.exit(0);
}
if (!parsed.ok) {
  console.error(`I did not understand that rule: ${parsed.reason}`);
  process.exit(1);
}
const writer = createLockedTestWriter({
  exists: async (p) => existsSync(p),
  writeFile: (p, c) => fsp.writeFile(p, c, 'utf8'),
  rename: (a, b) => fsp.rename(a, b),
});
await writer.write(parsed.rule);
console.log(JSON.stringify({ locked: `tests/rules/${parsed.rule.id}.test.ts`, rule: parsed.rule }));
