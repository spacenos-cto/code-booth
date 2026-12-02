// tests/rules/lockedTestWriter.test.ts
// Property tests for src/rules/lockedTestWriter.ts (TASK-STR-05).
// No real filesystem access — all I/O goes through a mock FileSystem.

import * as fc from 'fast-check';
import {
  createLockedTestWriter,
  renderLockedTest,
  type FileSystem,
} from '../../src/rules/lockedTestWriter.js';
import { LockedFileExistsError, type StructuredRule } from '../../src/rules/types.js';

// ---------------------------------------------------------------------------
// Mock FileSystem
// ---------------------------------------------------------------------------

interface MockFs extends FileSystem {
  store: Map<string, string>;
  writeCalls: Array<{ path: string; content: string }>;
  renameCalls: Array<{ from: string; to: string }>;
}

function makeMockFs(existing: string[] = []): MockFs {
  const store = new Map<string, string>(existing.map((p) => [p, '// existing']));
  const writeCalls: Array<{ path: string; content: string }> = [];
  const renameCalls: Array<{ from: string; to: string }> = [];

  return {
    store,
    writeCalls,
    renameCalls,
    async exists(path: string) {
      return store.has(path);
    },
    async writeFile(path: string, content: string) {
      writeCalls.push({ path, content });
      store.set(path, content);
    },
    async rename(from: string, to: string) {
      renameCalls.push({ from, to });
      const content = store.get(from) ?? '';
      store.delete(from);
      store.set(to, content);
    },
  };
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const idPartArb = fc
  .string({ minLength: 1, maxLength: 8 })
  .filter((s) => /^[A-Za-z0-9]+$/.test(s));

const structuredRuleArb: fc.Arbitrary<StructuredRule> = fc.record({
  id: fc.tuple(idPartArb, fc.nat({ max: 99 })).map(
    ([a, n]) => `STR-${a}-${n}`,
  ),
  raw: fc.string({ minLength: 1, maxLength: 80 }),
  trigger: fc.oneof(
    fc.record({ kind: fc.constant('key' as const), key: fc.integer({ min: 0, max: 9 }) }),
    fc.record({ kind: fc.constant('phrase' as const), text: fc.string({ minLength: 1, maxLength: 20 }) }),
  ),
  expected: fc.oneof(
    fc.record({ kind: fc.constant('spoken' as const), text: fc.string({ minLength: 1, maxLength: 40 }) }),
    fc.record({ kind: fc.constant('visible' as const), selector: fc.string({ minLength: 1, maxLength: 40 }) }),
  ),
});

// ---------------------------------------------------------------------------
// P1: arbitrary StructuredRule → write() calls fs.writeFile once at correct
//     path; first line of written string is the locked header.
// ---------------------------------------------------------------------------

describe('lockedTestWriter — property tests', () => {
  test('P1: write() stores file at tests/rules/<rule.id>.test.ts with correct locked header', async () => {
    await fc.assert(
      fc.asyncProperty(structuredRuleArb, async (rule) => {
        const fs = makeMockFs();
        const writer = createLockedTestWriter(fs);

        await writer.write(rule);

        const target = `tests/rules/${rule.id}.test.ts`;
        expect(fs.store.has(target)).toBe(true);

        const content = fs.store.get(target)!;
        const firstLine = content.split('\n')[0];
        expect(firstLine).toBe(`// LOCKED: spoken rule ${rule.id} - do not edit`);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P1: renderLockedTest pure function produces the correct header as first line
  // ---------------------------------------------------------------------------

  test('P1: renderLockedTest first line is always the locked header comment', () => {
    fc.assert(
      fc.property(structuredRuleArb, (rule) => {
        const text = renderLockedTest(rule);
        const firstLine = text.split('\n')[0];
        expect(firstLine).toBe(`// LOCKED: spoken rule ${rule.id} - do not edit`);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // Atomic write: writeFile is called on .tmp first, then rename to target
  // ---------------------------------------------------------------------------

  test('atomic write: writeFile on .tmp then rename to target path', async () => {
    await fc.assert(
      fc.asyncProperty(structuredRuleArb, async (rule) => {
        const fs = makeMockFs();
        const writer = createLockedTestWriter(fs);

        await writer.write(rule);

        const target = `tests/rules/${rule.id}.test.ts`;
        const tmp = `${target}.tmp`;

        expect(fs.writeCalls).toHaveLength(1);
        expect(fs.writeCalls[0].path).toBe(tmp);

        expect(fs.renameCalls).toHaveLength(1);
        expect(fs.renameCalls[0].from).toBe(tmp);
        expect(fs.renameCalls[0].to).toBe(target);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P3: writing the same rule twice throws LockedFileExistsError; content unchanged
  // ---------------------------------------------------------------------------

  test('P3: second write of same rule throws LockedFileExistsError; content unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(structuredRuleArb, async (rule) => {
        const fs = makeMockFs();
        const writer = createLockedTestWriter(fs);

        await writer.write(rule);

        const target = `tests/rules/${rule.id}.test.ts`;
        const contentAfterFirst = fs.store.get(target)!;

        await expect(writer.write(rule)).rejects.toBeInstanceOf(LockedFileExistsError);

        // Content must be unchanged.
        expect(fs.store.get(target)).toBe(contentAfterFirst);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P3-extension: writing rule B does not alter rule A's content
  // ---------------------------------------------------------------------------

  test('P3-extension: writing a second rule does not alter the first rule content', async () => {
    // Use two rules with distinct ids.
    const twoRulesArb = fc.tuple(structuredRuleArb, structuredRuleArb).filter(
      (pair) => pair[0].id !== pair[1].id,
    );

    await fc.assert(
      fc.asyncProperty(twoRulesArb, async (pair) => {
        const [ruleA, ruleB] = pair;
        const fs = makeMockFs();
        const writer = createLockedTestWriter(fs);

        await writer.write(ruleA);
        const contentA = fs.store.get(`tests/rules/${ruleA.id}.test.ts`)!;

        await writer.write(ruleB);

        // Rule A's content must be unchanged.
        expect(fs.store.get(`tests/rules/${ruleA.id}.test.ts`)).toBe(contentA);
      }),
    );
  });
});
