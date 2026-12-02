// src/voice/readBack.ts
// Speaks a line to the student and returns the confirmation key pressed (1, 8, or 9).
// Enforces the 20-word cap; throws LineTooLongError before speaking if violated.

import { LineTooLongError } from '../rules/types.js';

export type ConfirmKey = 1 | 8 | 9;

export interface SpeechSynthesisAdapter {
  speak(text: string): Promise<void>;
}

export interface KeypadAdapter {
  /**
   * Register a one-shot key listener. Calls `handler` with the pressed key
   * value when any key is pressed, then automatically unregisters itself.
   */
  onNextKey(handler: (key: string) => void): void;
}

export interface ReadBack {
  present(line: string): Promise<ConfirmKey>;
}

const MAX_WORDS = 20;
const CONFIRM_KEYS = new Set<ConfirmKey>([1, 8, 9]);

function countWords(line: string): number {
  return line.trim().split(/\s+/).filter(Boolean).length;
}

export function createReadBack(
  synth: SpeechSynthesisAdapter,
  keypad: KeypadAdapter,
): ReadBack {
  async function present(line: string): Promise<ConfirmKey> {
    const count = countWords(line);
    if (count > MAX_WORDS) {
      throw new LineTooLongError(count);
    }

    await synth.speak(line);

    // Wait for a confirm key (1, 8, or 9); ignore anything else.
    return new Promise<ConfirmKey>((resolve) => {
      const listen = () => {
        keypad.onNextKey((key: string) => {
          const numeric = parseInt(key, 10) as ConfirmKey;
          if (CONFIRM_KEYS.has(numeric)) {
            resolve(numeric);
          } else {
            // Ignored key — re-arm the listener for the next key event.
            listen();
          }
        });
      };
      listen();
    });
  }

  return { present };
}
