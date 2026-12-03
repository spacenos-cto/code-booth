/** Speech input through the browser's Web Speech API. */
export type ListenError = 'unsupported' | 'blocked' | 'no-mic' | 'network' | 'no-speech' | 'aborted' | 'other';

export interface ListenResult {
  text: string | null;
  error?: ListenError;
}

export interface Listener {
  available(): boolean;
  /** True when speech is recognised on this device (no network needed). */
  onDevice(): boolean;
  /** Ask for the microphone up front (shows the browser's permission prompt). */
  warmUp(): Promise<ListenError | null>;
  listen(timeoutMs?: number, onStart?: () => void): Promise<ListenResult>;
  cancel(): void;
}

interface RecognitionLike {
  lang: string;
  /** Chrome 139+: recognise on this device, no network. */
  processLocally?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onaudiostart: (() => void) | null;
  onspeechend?: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';
type RecognitionCtor = (new () => RecognitionLike) & {
  available?: (o: { langs: string[]; processLocally: boolean }) => Promise<Availability>;
  install?: (o: { langs: string[]; processLocally: boolean }) => Promise<boolean>;
};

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

/** sttBase: where the local speech service lives (the dev server root), if any. */
export function createListener(lang = 'en-IN', opts: { sttBase?: string } = {}): Listener {
  const w = (typeof window !== 'undefined' ? window : {}) as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  let current: RecognitionLike | null = null;
  /** On-device recognition, when this Chrome has (or can download) the model. Needs no internet. */
  let local = false;
  let localLang = lang;

  async function prepareOnDevice(): Promise<void> {
    if (!Ctor?.available || !('processLocally' in Ctor.prototype)) return;
    for (const l of [lang, 'en-US']) {
      try {
        let a = await Ctor.available({ langs: [l], processLocally: true });
        if ((a === 'downloadable' || a === 'downloading') && Ctor.install) {
          const ok = await Ctor.install({ langs: [l], processLocally: true });
          a = ok ? 'available' : a;
        }
        if (a === 'available') {
          local = true;
          localLang = l;
          return;
        }
      } catch {
        /* try the next language */
      }
    }
  }

  /** Local Whisper service (tools/stt on the dev server): most reliable, works with no internet. */
  let sttUrl: string | null = null;

  async function findStt(): Promise<void> {
    if (!opts.sttBase || typeof fetch === 'undefined') return;
    try {
      const r = await fetch(`${opts.sttBase}stt/health`);
      if (r.ok && (await r.text()) === 'ok') sttUrl = `${opts.sttBase}stt`;
    } catch {
      /* no local service: use the browser's recogniser */
    }
  }

  /** Record until the speaker goes quiet, then transcribe on this machine. */
  function recordAndTranscribe(timeoutMs: number, onStart?: () => void): Promise<ListenResult> {
    return new Promise((resolve) => {
      void (async () => {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        } catch (e) {
          return resolve({ text: null, error: mapError((e as DOMException).name ?? 'other') });
        }
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        const rec = new MediaRecorder(stream);
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        let spoke = false;
        let floor = Number.POSITIVE_INFINITY;
        let quietSince = performance.now();
        const started = performance.now();
        const finish = () => {
          clearInterval(tick);
          if (rec.state !== 'inactive') rec.stop();
        };
        recorderStop = finish;
        const tick = setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let rms = 0;
          for (const v of buf) rms += v * v;
          rms = Math.sqrt(rms / buf.length);
          const now = performance.now();
          // First 300 ms: learn the room's quietest level (a student who starts talking at once must not
          // be mistaken for background noise). Speech = clearly above that floor, or simply loud.
          if (now - started < 300) floor = Math.min(floor, rms);
          const threshold = Math.min(0.03, Math.max(0.006, floor * 2.5));
          if (rms > threshold) {
            spoke = true;
            quietSince = now;
          }
          if ((spoke && now - quietSince > 1300) || now - started > timeoutMs || (!spoke && now - started > 7000)) finish();
        }, 100);
        rec.onstop = async () => {
          recorderStop = null;
          stream.getTracks().forEach((t) => t.stop());
          void ctx.close();
          if (!spoke) return resolve({ text: null, error: 'no-speech' });
          try {
            const r = await fetch(sttUrl!, { method: 'POST', body: new Blob(chunks, { type: rec.mimeType }) });
            const j = (await r.json()) as { text?: string; error?: string };
            resolve(j.text ? { text: j.text } : { text: null, error: j.error ? 'other' : 'no-speech' });
          } catch {
            resolve({ text: null, error: 'other' });
          }
        };
        rec.start();
        onStart?.();
      })();
    });
  }
  let recorderStop: (() => void) | null = null;

  return {
    available: () => Boolean(Ctor) || sttUrl !== null,
    onDevice: () => local || sttUrl !== null,

    async warmUp() {
      await findStt();
      if (!Ctor && !sttUrl) return 'unsupported';
      if (!sttUrl) await prepareOnDevice();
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
      if (sttUrl) return recordAndTranscribe(timeoutMs, onStart);
      if (!Ctor) return Promise.resolve({ text: null, error: 'unsupported' as const });
      return new Promise((resolve) => {
        const rec = new Ctor();
        current = rec;
        rec.lang = local ? localLang : lang;
        if (local) rec.processLocally = true;
        // Keep partial words too: on-device recognition can take a moment to finalise.
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        let heard: string | null = null;
        let error: ListenError | undefined;
        // stop() (not abort()) so words still being recognised are kept, not thrown away.
        const timer = setTimeout(() => rec.stop(), timeoutMs);
        rec.onaudiostart = () => onStart?.();
        rec.onspeechend = () => setTimeout(() => rec.stop(), 1500);
        rec.onresult = (e) => {
          const parts: string[] = [];
          for (let i = 0; i < e.results.length; i++) parts.push(e.results[i]?.[0]?.transcript ?? '');
          heard = parts.join(' ').replace(/\s+/g, ' ').trim() || heard;
        };
        rec.onerror = (e) => {
          // "aborted" after we already have words is just the end of listening, not a failure.
          if (!(heard && e.error === 'aborted')) error = mapError(e.error);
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
      recorderStop?.();
      current?.abort();
    },
  };
}
