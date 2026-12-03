/** Speech input through the browser's Web Speech API. */
export type ListenError = 'unsupported' | 'blocked' | 'no-mic' | 'network' | 'no-speech' | 'aborted' | 'other';

export interface ListenResult {
  text: string | null;
  error?: ListenError;
}

export interface Listener {
  available(): boolean;
  /** Ask for the microphone up front (shows the browser's permission prompt). */
  warmUp(): Promise<ListenError | null>;
  listen(timeoutMs?: number, onStart?: () => void): Promise<ListenResult>;
  cancel(): void;
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onaudiostart: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionCtor = new () => RecognitionLike;

/** Map Web Speech / getUserMedia errors to the booth's few spoken reasons. */
export function mapError(code: string): ListenError {
  if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'NotAllowedError' || code === 'SecurityError') return 'blocked';
  if (code === 'audio-capture' || code === 'NotFoundError' || code === 'NotReadableError') return 'no-mic';
  if (code === 'network') return 'network';
  if (code === 'no-speech') return 'no-speech';
  if (code === 'aborted') return 'aborted';
  return 'other';
}

/** One short spoken line per reason (under 20 words). */
export const LISTEN_HELP: Readonly<Record<ListenError, string>> = {
  unsupported: 'This browser cannot hear speech. Open the booth in Chrome, or type your rule.',
  blocked: 'The microphone is blocked. Allow it in the address bar, or type your rule.',
  'no-mic': 'No microphone found. Plug one in, or type your rule.',
  network: 'The speech service is unreachable. Check the internet, or type your rule.',
  'no-speech': 'I did not hear anything. Press 8 and speak after the tick.',
  aborted: 'Listening stopped.',
  other: 'Listening failed. Press 8 to try again, or type your rule.',
};

export function createListener(lang = 'en-IN'): Listener {
  const w = (typeof window !== 'undefined' ? window : {}) as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  let current: RecognitionLike | null = null;

  return {
    available: () => Boolean(Ctor),

    async warmUp() {
      if (!Ctor) return 'unsupported';
      const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
      if (!md?.getUserMedia) return null;
      try {
        const stream = await md.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        return null;
      } catch (e) {
        return mapError((e as DOMException).name ?? 'other');
      }
    },

    listen(timeoutMs = 9000, onStart) {
      if (!Ctor) return Promise.resolve({ text: null, error: 'unsupported' as const });
      return new Promise((resolve) => {
        const rec = new Ctor();
        current = rec;
        rec.lang = lang;
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        let heard: string | null = null;
        let error: ListenError | undefined;
        const timer = setTimeout(() => rec.abort(), timeoutMs);
        rec.onaudiostart = () => onStart?.();
        rec.onresult = (e) => {
          heard = e.results[0]?.[0]?.transcript?.trim() || null;
        };
        rec.onerror = (e) => {
          error = mapError(e.error);
        };
        rec.onend = () => {
          clearTimeout(timer);
          current = null;
          resolve(heard ? { text: heard } : { text: null, error: error ?? 'no-speech' });
        };
        try {
          rec.start();
        } catch {
          clearTimeout(timer);
          resolve({ text: null, error: 'other' });
        }
      });
    },

    cancel() {
      current?.abort();
    },
  };
}
