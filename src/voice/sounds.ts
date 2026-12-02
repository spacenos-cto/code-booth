/**
 * Booth sounds, all made in code (no audio files, no paid services).
 * Every sound has a spoken meaning; plain mode turns them all off.
 */
export type SoundName = 'dialTone' | 'chime' | 'buzz' | 'tick' | 'crackle' | 'creak' | 'whisper' | 'hangup';

export const SOUND_MEANING: Readonly<Record<SoundName, string>> = {
  dialTone: 'Dial tone: the line is open.',
  chime: 'Rising chime: all rules passed.',
  buzz: 'Low buzz: something failed.',
  tick: 'Tick: key received.',
  crackle: 'Line crackle: Kiro is working.',
  creak: 'Creaking door: a rule test failed.',
  whisper: 'Whisper: a ghost control with no name.',
  hangup: 'Click: line closed.',
};

export interface Sounds {
  play(name: SoundName): Promise<void>;
  setPlain(on: boolean): void;
  isPlain(): boolean;
  lastSound(): SoundName | null;
}

type Ctx = AudioContext;

function tone(ctx: Ctx, freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.15): void {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(start);
  o.stop(start + dur + 0.05);
}

function noise(ctx: Ctx, start: number, dur: number, filterHz: number, gain: number): void {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.5 ? 1 : 0.3);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = filterHz;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(start);
}

const DURATION: Readonly<Record<SoundName, number>> = {
  dialTone: 1.2,
  chime: 0.7,
  buzz: 0.45,
  tick: 0.05,
  crackle: 0.6,
  creak: 0.9,
  whisper: 0.8,
  hangup: 0.15,
};

function render(ctx: Ctx, name: SoundName): void {
  const t = ctx.currentTime + 0.01;
  switch (name) {
    case 'dialTone': // Indian dial tone: 400 Hz, gently pulsed
      for (let i = 0; i < 6; i++) tone(ctx, 400, t + i * 0.2, 0.19, 'sine', 0.12);
      break;
    case 'chime':
      [523, 659, 784].forEach((f, i) => tone(ctx, f, t + i * 0.16, 0.4, 'sine', 0.18));
      break;
    case 'buzz':
      tone(ctx, 140, t, 0.4, 'square', 0.08);
      break;
    case 'tick':
      tone(ctx, 1200, t, 0.03, 'square', 0.05);
      break;
    case 'crackle':
      noise(ctx, t, 0.6, 2500, 0.08);
      break;
    case 'creak': {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(320, t);
      o.frequency.exponentialRampToValueAtTime(70, t + 0.85);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.9);
      break;
    }
    case 'whisper':
      noise(ctx, t, 0.8, 5000, 0.12);
      break;
    case 'hangup':
      tone(ctx, 90, t, 0.1, 'square', 0.1);
      break;
  }
}

/**
 * @param waitForSilence resolves when speech has finished; sounds never play over speech.
 */
export function createSounds(waitForSilence: () => Promise<void>): Sounds {
  let ctx: Ctx | null = null;
  let plain = false;
  let last: SoundName | null = null;

  const getCtx = (): Ctx | null => {
    if (ctx) return ctx;
    const C = typeof window !== 'undefined' ? window.AudioContext : undefined;
    if (!C) return null;
    ctx = new C();
    return ctx;
  };

  return {
    async play(name) {
      if (plain) return;
      await waitForSilence();
      last = name;
      const c = getCtx();
      if (!c) return;
      if (c.state === 'suspended') await c.resume().catch(() => undefined);
      render(c, name);
      await new Promise((r) => setTimeout(r, DURATION[name] * 1000));
    },
    setPlain(on) {
      plain = on;
    },
    isPlain: () => plain,
    lastSound: () => last,
  };
}
