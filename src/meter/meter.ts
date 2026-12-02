export interface MeterSnapshot {
  seconds: number;
  credits: number;
}

export interface Meter {
  start(): void;
  stop(): void;
  /** Add Kiro credits spent. Negative or non-finite values are ignored: the meter never runs backwards. */
  addCredits(n: number): void;
  snapshot(): MeterSnapshot;
  /** STD-style display, e.g. "02:05 · 0.37 cr". */
  display(): string;
  /** Short spoken line for key 5. */
  spoken(): string;
  reset(): void;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function createMeter(now: () => number = () => Date.now()): Meter {
  let startedAt: number | null = null;
  let banked = 0; // ms from earlier runs
  let credits = 0;

  const elapsedMs = (): number => banked + (startedAt === null ? 0 : Math.max(0, now() - startedAt));

  return {
    start() {
      if (startedAt === null) startedAt = now();
    },
    stop() {
      if (startedAt !== null) {
        banked = elapsedMs();
        startedAt = null;
      }
    },
    addCredits(n: number) {
      if (Number.isFinite(n) && n > 0) credits += n;
    },
    snapshot() {
      return { seconds: Math.floor(elapsedMs() / 1000), credits: Math.round(credits * 100) / 100 };
    },
    display() {
      const { seconds, credits: c } = this.snapshot();
      return `${formatClock(seconds)} · ${c.toFixed(2)} cr`;
    },
    spoken() {
      const { seconds, credits: c } = this.snapshot();
      const m = Math.floor(seconds / 60);
      const time = m > 0 ? `${m} minute${m === 1 ? '' : 's'}` : `${seconds} seconds`;
      return `${time} on the line. ${c.toFixed(2)} Kiro credits used.`;
    },
    reset() {
      startedAt = null;
      banked = 0;
      credits = 0;
    },
  };
}
