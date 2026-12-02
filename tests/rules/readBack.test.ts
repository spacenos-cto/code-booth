// tests/rules/readBack.test.ts
// Property tests for src/voice/readBack.ts (TASK-STR-04).

import * as fc from 'fast-check';
import { createReadBack } from '../../src/voice/readBack.js';
import { LineTooLongError } from '../../src/rules/types.js';

// ---------------------------------------------------------------------------
// Stub adapters
// ---------------------------------------------------------------------------

interface SpySynth {
  speak: ReturnType<typeof vi.fn>;
  callCount: () => number;
  lastArg: () => string | undefined;
}

function makeSynth(): SpySynth {
  const calls: string[] = [];
  const speak = vi.fn((text: string) => {
    calls.push(text);
    return Promise.resolve();
  });
  return {
    speak,
    callCount: () => calls.length,
    lastArg: () => calls[calls.length - 1],
  };
}

/**
 * A KeypadAdapter stub that fires the queued key on the next `onNextKey`
 * registration. `pressKey` queues the next key; each `onNextKey` drains one
 * entry.
 */
function makeKeypad() {
  const queue: string[] = [];
  const handlers: Array<(key: string) => void> = [];

  function flush() {
    while (queue.length > 0 && handlers.length > 0) {
      const key = queue.shift()!;
      const handler = handlers.shift()!;
      handler(key);
    }
  }

  return {
    onNextKey(handler: (key: string) => void) {
      handlers.push(handler);
      flush();
    },
    pressKey(key: string) {
      queue.push(key);
      flush();
    },
  };
}

// ---------------------------------------------------------------------------
// P5: lines of ≤ 20 words resolve without throwing; synth.speak called once
// ---------------------------------------------------------------------------

describe('readBack — property tests', () => {
  test('P5: lines of 1–20 words resolve without throwing; synth.speak called once', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.stringMatching(/^[a-z]{1,8}$/), { minLength: 1, maxLength: 20 }),
        async (words) => {
          const synth = makeSynth();
          const keypad = makeKeypad();
          const rb = createReadBack(synth, keypad);

          // Press key 1 asynchronously after present() is called.
          const presentPromise = rb.present(words.join(' '));
          keypad.pressKey('1');
          const key = await presentPromise;

          expect(synth.speak).toHaveBeenCalledOnce();
          expect(synth.speak).toHaveBeenCalledWith(words.join(' '));
          expect(key).toBe(1);
        },
      ),
    );
  });

  // ---------------------------------------------------------------------------
  // P5-guard: lines of 21+ words throw LineTooLongError before synth.speak
  // ---------------------------------------------------------------------------

  test('P5-guard: 21+ word strings throw LineTooLongError; synth.speak never called', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.stringMatching(/^[a-z]{1,8}$/), { minLength: 21, maxLength: 40 }),
        async (words) => {
          const synth = makeSynth();
          const keypad = makeKeypad();
          const rb = createReadBack(synth, keypad);

          await expect(rb.present(words.join(' '))).rejects.toBeInstanceOf(LineTooLongError);
          expect(synth.speak).not.toHaveBeenCalled();
        },
      ),
    );
  });

  // ---------------------------------------------------------------------------
  // P2-partial: key 1, 8, 9 each resolve the promise with that key value
  // ---------------------------------------------------------------------------

  test('P2-partial: pressing key 1 resolves with 1', async () => {
    const synth = makeSynth();
    const keypad = makeKeypad();
    const rb = createReadBack(synth, keypad);
    const p = rb.present('the app shows the score');
    keypad.pressKey('1');
    expect(await p).toBe(1);
  });

  test('P2-partial: pressing key 8 resolves with 8', async () => {
    const synth = makeSynth();
    const keypad = makeKeypad();
    const rb = createReadBack(synth, keypad);
    const p = rb.present('the app shows the score');
    keypad.pressKey('8');
    expect(await p).toBe(8);
  });

  test('P2-partial: pressing key 9 resolves with 9', async () => {
    const synth = makeSynth();
    const keypad = makeKeypad();
    const rb = createReadBack(synth, keypad);
    const p = rb.present('the app shows the score');
    keypad.pressKey('9');
    expect(await p).toBe(9);
  });

  // ---------------------------------------------------------------------------
  // Ignored keys do not resolve early
  // ---------------------------------------------------------------------------

  test('ignored keys (0, 2–7, *, #) do not resolve the promise early; next confirm key does', async () => {
    const IGNORED = ['0', '2', '3', '4', '5', '6', '7', '*', '#'];
    for (const ignored of IGNORED) {
      const synth = makeSynth();
      const keypad = makeKeypad();
      const rb = createReadBack(synth, keypad);

      let resolved = false;
      const p = rb.present('the app shows the score').then((v) => {
        resolved = true;
        return v;
      });

      // Press ignored key — should not resolve yet.
      keypad.pressKey(ignored);
      // Microtask flush.
      await Promise.resolve();
      expect(resolved).toBe(false);

      // Now press a valid key to let it resolve.
      keypad.pressKey('1');
      const result = await p;
      expect(result).toBe(1);
    }
  });
});
