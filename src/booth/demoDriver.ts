import type { BuiltApp, RuleOutcome } from './builtApp';
import type { StructuredRule } from '../rules/types';

/** Checks already run by the bridge on the student's real workspace (live mode). */
export interface RemoteReport {
  rules: RuleOutcome[];
  screenFree: { passed: boolean; controls: number; ghosts: { kind: 'no-name' | 'unreachable'; what: string }[] };
  code: string[];
  change: string;
  /** Set when Kiro tried to edit a locked rule and the bridge reverted it. */
  tamper?: string;
}

export interface BuildResult {
  credits: number;
  /** Demo: the app to mount and check in the browser. */
  app?: BuiltApp;
  /** Live: results the bridge measured on the real files. */
  report?: RemoteReport;
}

/** Hooks the session gives a driver so Kiro can talk and ask during a task. */
export interface DriverEvents {
  /** A short progress line to speak (under 20 words). */
  progress(line: string): void;
  /** Kiro wants to do something risky; the student must answer with 1 (allow) or 9 (deny). */
  ask(question: string, answer: (allow: boolean) => void): void;
}

/**
 * Where the booth gets built apps from. The demo driver replays a scripted Kiro
 * session so judges can try the booth with no login, credits or hardware. The
 * live driver (bridge/) sends the same requests to `kiro-cli acp`.
 */
export interface Driver {
  readonly mode: 'demo' | 'live';
  readonly project: string;
  /** Spoken rule used when no microphone is available (demo only). */
  readonly sampleRule?: string;
  /** Lift: open a fresh session (live: new branch in the student's workspace). */
  begin?(): Promise<void>;
  /** Lock an approved rule (live: writes the locked test file in the workspace). */
  lock?(rule: StructuredRule): Promise<void>;
  /** Ask Kiro for the next version of the app, given the locked rules and the last failure. */
  build(rules: readonly StructuredRule[], feedback: string | null, events?: DriverEvents): Promise<BuildResult>;
  stop(): void;
  /** Hang up: save the work. Returns a short spoken line, e.g. where it was saved. */
  end?(): Promise<string>;
}

const QUESTION = 'What is the capital of India?';
const ANSWER = 'The capital of India is New Delhi.';

const ICON = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20"><path d="M10 3a7 7 0 1 1-6.3 4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2 3v5h5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/** Attempt 1: answers, but the student's key is not wired. */
export const answerBoxV1: BuiltApp = {
  title: 'Answer Box v1',
  html: `<h3>Answer Box</h3><p class="q">${QUESTION}</p><p class="a" aria-live="polite"></p><button type="button" class="ask">Ask</button>`,
  wire(root, speak) {
    const a = root.querySelector('.a')!;
    const ask = () => {
      a.textContent = ANSWER;
      speak(ANSWER);
    };
    root.querySelector('.ask')!.addEventListener('click', ask);
    ask();
  },
  code: [
    'const ask = () => {',
    '  answer.textContent = ANSWER;',
    '  speak(ANSWER);',
    '};',
    'askButton.addEventListener("click", ask);',
  ],
  change: 'Kiro made the Answer Box: one Ask button that speaks the answer.',
};

/** Attempt 2: the student's key repeats, but Kiro added an icon-only repeat button with no name. */
export function answerBoxTry2(key = '2', phrase?: string): BuiltApp {
  const trigger = phrase ? `voice command "${phrase}"` : `key ${key}`;
  return {
    title: 'Answer Box v2',
    html: `<h3>Answer Box</h3><p class="q">${QUESTION}</p><p class="a" aria-live="polite"></p><button type="button" class="ask">Ask</button> <button type="button" class="again">${ICON}</button>`,
    wire(root, speak) {
      const a = root.querySelector('.a')!;
      let last = '';
      const ask = () => {
        last = ANSWER;
        a.textContent = ANSWER;
        speak(ANSWER);
      };
      const again = () => last && speak(last);
      root.querySelector('.ask')!.addEventListener('click', ask);
      root.querySelector('.again')!.addEventListener('click', again);
      root.addEventListener('keydown', (e) => {
        if (!phrase && (e as KeyboardEvent).key === key) again();
      });
      root.addEventListener('voice-command', (e) => {
        if (phrase && String((e as CustomEvent).detail).toLowerCase() === phrase.toLowerCase()) again();
      });
      ask();
    },
    code: [
      'let last = "";',
      'const again = () => last && speak(last);',
      phrase
        ? `root.addEventListener("voice-command", e => { if (e.detail === "${phrase}") again(); });`
        : `root.addEventListener("keydown", e => { if (e.key === "${key}") again(); });`,
      'repeatButton.innerHTML = ICON;',
    ],
    change: `Kiro wired ${trigger} to repeat, and added a repeat button with only an icon.`,
  };
}

/** Attempt 3: the button gets a name. */
export function answerBoxTry3(key = '2', phrase?: string): BuiltApp {
  const v2 = answerBoxTry2(key, phrase);
  return {
    ...v2,
    title: 'Answer Box v3',
    html: v2.html.replace('class="again">', 'class="again" aria-label="Repeat last answer">'),
    code: [...v2.code, 'repeatButton.setAttribute("aria-label", "Repeat last answer");'],
    change: 'Kiro named the repeat button: Repeat last answer.',
  };
}

export const answerBoxV2: BuiltApp = answerBoxTry2('2');
export const answerBoxV3: BuiltApp = answerBoxTry3('2');

/** Illustrative credits per attempt for the demo replay (live mode reads real usage from Kiro). */
const CREDITS = [0.42, 0.31, 0.12];

export function createDemoDriver(): Driver {
  let attempt = 0;
  let stopped = false;
  return {
    mode: 'demo',
    project: 'Answer Box',
    sampleRule: 'When I press 2 the app repeats the last answer',
    async build(rules, _feedback) {
      stopped = false;
      // The scripted Kiro follows the student's own rule: their key (or spoken command).
      const t = rules[0]?.trigger;
      const key = t?.kind === 'key' ? String(t.key) : '2';
      const phrase = t?.kind === 'phrase' ? t.text : undefined;
      const versions = [answerBoxV1, answerBoxTry2(key, phrase), answerBoxTry3(key, phrase)];
      const app = versions[Math.min(attempt, versions.length - 1)];
      const credits = CREDITS[Math.min(attempt, CREDITS.length - 1)];
      attempt++;
      await new Promise((r) => setTimeout(r, 900));
      if (stopped) throw new Error('stopped');
      return { app, credits };
    },
    stop() {
      stopped = true;
    },
  };
}
