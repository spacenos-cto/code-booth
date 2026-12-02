/**
 * Lock a spoken rule from the command line, through the same speak-the-rule flow:
 *   npx vite-node scripts/lock-rule.ts "When I press 2 the app repeats the last answer"
 * Parses the rule, writes tests/rules/<id>.test.ts with Kiro's lockedTestWriter. Refuses to overwrite.
 */
import { promises as fsp, existsSync } from 'node:fs';
import { createRuleParser } from '../src/rules/ruleParser';
import { createLockedTestWriter } from '../src/rules/lockedTestWriter';

const text = process.argv.slice(2).join(' ').trim();
const parsed = createRuleParser().parse(text, 'answer-box');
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
console.log(`Locked: tests/rules/${parsed.rule.id}.test.ts`);
