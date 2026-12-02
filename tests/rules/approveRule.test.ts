// tests/rules/approveRule.test.ts
// Integration property tests for src/rules/approveRule.ts (TASK-STR-07).
// All I/O goes through stub adapters — no real filesystem or speech access.

import * as fc from 'fast-check';
import { approveRule, type ApproveRuleDeps, type RequirementsAppender } from '../../src/rules/approveRule.js';
import type { FileSystem } from '../../src/rules/lockedTestWriter.js';
import { LockedFileExistsError } from '../../src/rules/types.js';

// ---------------------------------------------------------------------------
// Stub factories
// ---------------------------------------------------------------------------

interface SpySynth {
  speak: ReturnType<typeof vi.fn>;
  lastSaid: () => string | undefined;
}

function makeSynth(): SpySynth {
  const lines: string[] = [];
  const speak = vi.fn((text: string) => {
    lines.push(text);
    return Promise.resolve();
  });
  return { speak, lastSaid: () => lines[lines.length - 1] };
}

function makeKeypad(keysToPress: string[]) {
  const queue = [...keysToPress];
  return {
    onNextKey(handler: (key: string) => void) {
      // Defer to next microtask so present() can call speak() first.
      Promise.resolve().then(() => {
        const key = queue.shift();
        if (key !== undefined) handler(key);
      });
    },
    remainingKeys: () => [...queue],
  };
}

interface MockFs extends FileSystem {
  store: Map<string, string>;
  writeCalls: Array<{ path: string; content: string }>;
}

function makeMockFs(): MockFs {
  const store = new Map<string, string>();
  const writeCalls: Array<{ path: string; content: string }> = [];
  return {
    store,
    writeCalls,
    async exists(path: string) {
      return store.has(path);
    },
    async writeFile(path: string, content: string) {
      writeCalls.push({ path, content });
      store.set(path, content);
    },
    async rename(from: string, to: string) {
      const content = store.get(from) ?? '';
      store.delete(from);
      store.set(to, content);
    },
  };
}

interface SpyRequirements extends RequirementsAppender {
  calls: Array<{ path: string; line: string }>;
}

function makeRequirements(): SpyRequirements {
  const calls: Array<{ path: string; line: string }> = [];
  return {
    calls,
    async append(path: string, line: string) {
      calls.push({ path, line });
    },
  };
}

function makeDeps(keysToPress: string[], overrides?: Partial<ApproveRuleDeps>): {
  synth: SpySynth;
  fs: MockFs;
  requirements: SpyRequirements;
  deps: ApproveRuleDeps;
} {
  const synth = makeSynth();
  const keypad = makeKeypad(keysToPress);
  const fs = makeMockFs();
  const requirements = makeRequirements();
  const deps: ApproveRuleDeps = {
    synth,
    keypad,
    fs,
    requirements,
    taskId: 'T07',
    ...overrides,
  };
  return { synth, fs, requirements, deps };
}

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

// Parseable key-trigger sentences.
const parseableSentenceArb = fc
  .integer({ min: 0, max: 9 })
  .map((n) => `press ${n} the app shows the score`);

// Sentences that contain no recognisable trigger (unparseable).
const unparseableArb = fc.string({ minLength: 1 }).filter(
  (s) => !/\b(press|key|when\s+i\s+(press|say)|if\s+i\s+say)\b/i.test(s),
);

// ---------------------------------------------------------------------------
// P1-integration: parseable rule + key 1 → one locked file + one EARS line
// ---------------------------------------------------------------------------

describe('approveRule — integration property tests', () => {
  test('P1-integration: key 1 → exactly one locked file written + one EARS line appended', async () => {
    await fc.assert(
      fc.asyncProperty(parseableSentenceArb, async (sentence) => {
        const { fs, requirements, deps } = makeDeps(['1']);

        const result = await approveRule(sentence, deps);

        expect(result.status).toBe('approved');

        // Exactly one locked test file should be in the store (not the .tmp).
        const lockedFiles = [...fs.store.keys()].filter(
          (k) => k.startsWith('tests/rules/') && k.endsWith('.test.ts'),
        );
        expect(lockedFiles).toHaveLength(1);

        // Exactly one EARS line appended to requirements.md.
        expect(requirements.calls).toHaveLength(1);
        expect(requirements.calls[0].path).toBe('requirements.md');
        expect(requirements.calls[0].line.length).toBeGreaterThan(0);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P2-integration: parseable rule + key 8 → zero files, requirements unchanged
  // ---------------------------------------------------------------------------

  test('P2-integration: key 8 → zero locked files written, requirements unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(parseableSentenceArb, async (sentence) => {
        const { fs, requirements, deps } = makeDeps(['8']);

        const result = await approveRule(sentence, deps);

        expect(result.status).toBe('discarded');

        const lockedFiles = [...fs.store.keys()].filter(
          (k) => k.startsWith('tests/rules/') && k.endsWith('.test.ts'),
        );
        expect(lockedFiles).toHaveLength(0);
        expect(requirements.calls).toHaveLength(0);
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P2-integration: parseable rule + key 9 → zero files, requirements unchanged,
  //                 synth last said "Rule cancelled"
  // ---------------------------------------------------------------------------

  test('P2-integration: key 9 → zero locked files, requirements unchanged, announces cancellation', async () => {
    await fc.assert(
      fc.asyncProperty(parseableSentenceArb, async (sentence) => {
        const { synth, fs, requirements, deps } = makeDeps(['9']);

        const result = await approveRule(sentence, deps);

        expect(result.status).toBe('cancelled');

        const lockedFiles = [...fs.store.keys()].filter(
          (k) => k.startsWith('tests/rules/') && k.endsWith('.test.ts'),
        );
        expect(lockedFiles).toHaveLength(0);
        expect(requirements.calls).toHaveLength(0);
        expect(synth.lastSaid()).toBe('Rule cancelled');
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // P6 (REQ-STR-06): unparseable rule → zero files, synth said error message
  // ---------------------------------------------------------------------------

  test('P6: unparseable rule → zero locked files, synth.speak called with error message', async () => {
    await fc.assert(
      fc.asyncProperty(unparseableArb, async (sentence) => {
        // No key press needed — parse failure returns before readBack.
        const { synth, fs, requirements, deps } = makeDeps([]);

        const result = await approveRule(sentence, deps);

        expect(result.status).toBe('parse-failed');

        const lockedFiles = [...fs.store.keys()].filter(
          (k) => k.startsWith('tests/rules/') && k.endsWith('.test.ts'),
        );
        expect(lockedFiles).toHaveLength(0);
        expect(requirements.calls).toHaveLength(0);

        expect(synth.speak).toHaveBeenCalledWith('I did not understand that rule');
      }),
    );
  });

  // ---------------------------------------------------------------------------
  // LockedFileExistsError propagates when same rule is approved twice
  // ---------------------------------------------------------------------------

  test('approving the same parseable sentence twice throws LockedFileExistsError on second call', async () => {
    const sentence = 'press 3 the app shows the score';
    const synth = makeSynth();
    const fs = makeMockFs();
    const requirements = makeRequirements();

    // First approval.
    const keypad1 = makeKeypad(['1']);
    await approveRule(sentence, { synth, keypad: keypad1, fs, requirements, taskId: 'T07' });

    // Second approval — same sentence → same id → LockedFileExistsError.
    const keypad2 = makeKeypad(['1']);
    await expect(
      approveRule(sentence, { synth, keypad: keypad2, fs, requirements, taskId: 'T07' }),
    ).rejects.toBeInstanceOf(LockedFileExistsError);
  });
});
