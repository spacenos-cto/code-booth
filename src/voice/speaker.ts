export const MAX_WORDS = 20;

/** Anything that can say one line out loud. The browser adapter is below; tests use a fake. */
export interface SynthLike {
  speak(text: string, rate: number): Promise<void>;
  cancel(): void;
}

export interface Speaker {
  /** Say text. Long text is split into lines of at most 20 words, spoken one after another. */
  say(text: string): Promise<void>;
  /** Say the last line again, word for word (key 2). */
  repeat(): Promise<void>;
  /** Step down to the next slower rate; wraps back to normal after the slowest (key 4). */
  slower(): number;
  stop(): void;
  isSpeaking(): boolean;
  /** Resolves when nothing is being spoken. */
  idle(): Promise<void>;
  lastLine(): string;
}

export const RATES = [1, 0.85, 0.7] as const;

const wordsOf = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean);

/** Split text into spoken lines: sentence by sentence, then hard-wrapped at MAX_WORDS. */
export function splitToLines(text: string, max = MAX_WORDS): string[] {
  const sentences = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);
  const out: string[] = [];
  for (const s of sentences) {
    const w = wordsOf(s);
    for (let i = 0; i < w.length; i += max) out.push(w.slice(i, i + max).join(' '));
  }
  return out;
}

export function createSpeaker(synth: SynthLike, onCaption: (line: string) => void = () => {}): Speaker {
  let rateIndex = 0;
  let last = '';
  let speaking = 0;
  let generation = 0;
  let chain: Promise<void> = Promise.resolve();
  const waiters: Array<() => void> = [];

  const settle = () => {
    if (speaking === 0) while (waiters.length) waiters.shift()!();
  };

  const speakLines = (lines: string[]): Promise<void> => {
    const gen = generation;
    speaking++;
    chain = chain.then(async () => {
      try {
        for (const line of lines) {
          if (gen !== generation) return;
          last = line;
          onCaption(line);
          await synth.speak(line, RATES[rateIndex]);
        }
      } finally {
        speaking--;
        settle();
      }
    });
    return chain;
  };

  return {
    say(text) {
      const lines = splitToLines(text);
      return lines.length ? speakLines(lines) : Promise.resolve();
    },
    repeat() {
      return last ? speakLines([last]) : speakLines(['Nothing to repeat yet.']);
    },
    slower() {
      rateIndex = (rateIndex + 1) % RATES.length;
      return RATES[rateIndex];
    },
    stop() {
      generation++;
      synth.cancel();
    },
    isSpeaking: () => speaking > 0,
    idle() {
      return speaking === 0 ? Promise.resolve() : new Promise((r) => waiters.push(r));
    },
    lastLine: () => last,
  };
}

/** Browser speech output. Falls back to a timed silence when speech synthesis is missing (tests, old browsers). */
export function browserSynth(lang = 'en-IN'): SynthLike {
  const ss: SpeechSynthesis | undefined = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  return {
    speak(text, rate) {
      const fallbackMs = Math.max(600, (wordsOf(text).length * 380) / rate);
      if (!ss || typeof SpeechSynthesisUtterance === 'undefined') {
        return new Promise((r) => setTimeout(r, fallbackMs));
      }
      return new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang;
        u.rate = rate;
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        u.onend = finish;
        u.onerror = finish;
        // Chrome sometimes never fires onend; never hang the booth.
        setTimeout(finish, fallbackMs * 2 + 2000);
        ss.speak(u);
      });
    },
    cancel() {
      ss?.cancel();
    },
  };
}
