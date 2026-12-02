/** Speech input through the browser's Web Speech API. Returns null when unavailable or nothing was heard. */
export interface Listener {
  available(): boolean;
  listen(timeoutMs?: number): Promise<string | null>;
  cancel(): void;
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionCtor = new () => RecognitionLike;

export function createListener(lang = 'en-IN'): Listener {
  const w = (typeof window !== 'undefined' ? window : {}) as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  let current: RecognitionLike | null = null;

  return {
    available: () => Boolean(Ctor),
    listen(timeoutMs = 8000) {
      if (!Ctor) return Promise.resolve(null);
      return new Promise((resolve) => {
        const rec = new Ctor();
        current = rec;
        rec.lang = lang;
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        let heard: string | null = null;
        const timer = setTimeout(() => rec.abort(), timeoutMs);
        rec.onresult = (e) => {
          heard = e.results[0]?.[0]?.transcript?.trim() || null;
        };
        rec.onerror = () => undefined;
        rec.onend = () => {
          clearTimeout(timer);
          current = null;
          resolve(heard);
        };
        rec.start();
      });
    },
    cancel() {
      current?.abort();
    },
  };
}
