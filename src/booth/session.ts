import type { Action } from '../keypad/keymap';
import type { Meter } from '../meter/meter';
import type { ParseResult, StructuredRule } from '../rules/types';
import type { ScreenFreeResult } from '../screenfree/screenFreeCheck';
import type { SoundName } from '../voice/sounds';
import type { BuiltApp, MountedApp, RuleOutcome } from './builtApp';
import type { BuildResult, Driver, DriverEvents } from './demoDriver';

/** Everything the session needs from the outside world. The browser wires real ones; tests wire fakes. */
export interface BoothIO {
  say(text: string): Promise<void>;
  repeat(): Promise<void>;
  slower(): number;
  stopSpeech(): void;
  sound(name: SoundName): Promise<void>;
  /** Speech (or typed) input; null when nothing was heard. */
  listen(): Promise<string | null>;
  parse(text: string): ParseResult;
  describe(rule: StructuredRule): string;
  mount(app: BuiltApp): MountedApp;
  check(rule: StructuredRule, app: MountedApp): RuleOutcome;
  screenFree(app: MountedApp): ScreenFreeResult;
  onState(state: BoothState): void;
  /** A new Kiro try starts (1, 2, 3). */
  onAttempt?(n: number): void;
  onRuleLocked(rule: StructuredRule): void;
  onRuleResult(outcome: RuleOutcome): void;
  onGhosts(result: ScreenFreeResult): void;
  /** Hang up: save work (live: student's GitHub branch) and wipe the booth. */
  saveAndWipe(saved?: string): Promise<void>;
}

export type BoothState = 'on-hook' | 'listening' | 'confirm-rule' | 'ready' | 'working' | 'done';

export const MAX_ATTEMPTS = 3;

export interface Session {
  state(): BoothState;
  rules(): readonly StructuredRule[];
  lift(): Promise<void>;
  hangUp(): Promise<void>;
  handle(action: Action): Promise<void>;
}

export function createSession(io: BoothIO, driver: Driver, meter: Meter): Session {
  let state: BoothState = 'on-hook';
  let pending: StructuredRule | null = null;
  const locked: StructuredRule[] = [];
  let lastApp: BuiltApp | null = null;
  let codeCursor = 0;
  let abort = false;
  /** A risky step Kiro is waiting on: 1 allows, 9 denies. Never answered for the student. */
  let asking: ((allow: boolean) => void) | null = null;

  const events: DriverEvents = {
    progress: (line) => void io.say(line),
    ask: (question, answer) => {
      asking = (allow) => {
        asking = null;
        answer(allow);
      };
      void io.say(question).then(() => io.say('Press 1 to allow. 9 to deny.'));
    },
  };

  const set = (s: BoothState) => {
    state = s;
    io.onState(s);
  };

  const prompt = async () => {
    if (locked.length === 0) await io.say('Press 8 and say what done means.');
    else await io.say(`${locked.length} rule${locked.length === 1 ? '' : 's'} locked. Press 3 and Kiro starts work.`);
  };

  async function speakRule() {
    set('listening');
    await io.say('Say which key, and what the app should do.');
    await io.say('For example: when I press 2, the app repeats the last answer.');
    await io.say('Speak your rule after the tick.');
    await io.sound('tick');
    const heard = await io.listen();
    if (!heard) {
      set(locked.length ? 'ready' : 'ready');
      await io.say('I did not hear a rule. Press 8 to try again.');
      return;
    }
    const parsed = io.parse(heard);
    if (!parsed.ok) {
      set('ready');
      await io.say(`I heard: ${heard.split(/\s+/).slice(0, 8).join(' ')}.`);
      await io.say('I did not understand that rule. Press 8 to try again.');
      await io.say('A rule needs a key and what happens.');
      return;
    }
    pending = parsed.rule;
    set('confirm-rule');
    await io.say(io.describe(parsed.rule));
    await io.say('Press 1 to lock it. 8 to change. 9 to cancel.');
  }

  async function lockPending() {
    if (!pending) return;
    const rule = pending;
    pending = null;
    if (driver.lock) {
      try {
        await driver.lock(rule);
      } catch {
        set('ready');
        await io.say('Could not lock the rule. Press 8 to try again.');
        return;
      }
    }
    locked.push(rule);
    io.onRuleLocked(rule);
    set('ready');
    await io.say(`Rule locked as test ${locked.length}. Kiro cannot edit it.`);
    await io.say('Press 3 and Kiro starts work.');
  }

  async function runTask() {
    if (locked.length === 0) {
      await io.say('No rule yet. Press 8 and say what done means.');
      return;
    }
    set('working');
    abort = false;
    let feedback: string | null = null;
    let hadGhost = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      io.onAttempt?.(attempt);
      await io.say(attempt === 1 ? 'Kiro is working.' : 'Sent back to Kiro.');
      await io.sound('crackle');
      let built: BuildResult;
      try {
        built = await driver.build(locked, feedback, events);
      } catch {
        asking = null;
        set('ready');
        await io.say('Kiro stopped. Nothing was changed.');
        return;
      }
      asking = null;
      if (abort) break;
      meter.addCredits(built.credits);
      codeCursor = 0;

      let outcomes: RuleOutcome[];
      let sf: ScreenFreeResult;
      if (built.report) {
        const rep = built.report;
        lastApp = { title: driver.project, html: '', wire: () => undefined, code: rep.code, change: rep.change };
        if (rep.tamper) {
          await io.sound('creak');
          await io.say(rep.tamper);
        }
        outcomes = rep.rules;
        sf = { passed: rep.screenFree.passed, controls: rep.screenFree.controls, ghosts: rep.screenFree.ghosts.map((g) => ({ ...g, element: null })) };
      } else if (built.app) {
        lastApp = built.app;
        const mounted = io.mount(built.app);
        outcomes = locked.map((r) => io.check(r, mounted));
        sf = io.screenFree(mounted);
      } else {
        continue;
      }
      outcomes.forEach((o) => io.onRuleResult(o));
      const failed = outcomes.find((o) => !o.passed);
      if (failed) {
        await io.sound('creak');
        await io.say(`Rule failed. ${failed.reason}`);
        await io.say("Kiro's own done counts for nothing.");
        feedback = `Locked rule ${failed.ruleId} failed: ${failed.reason}`;
        continue;
      }

      await io.say('Rule passed. Now the screen-free check.');
      io.onGhosts(sf);
      if (!sf.passed) {
        hadGhost = true;
        await io.sound('whisper');
        const n = sf.ghosts.length;
        await io.say(`${n} ghost${n === 1 ? '' : 's'}: ${sf.ghosts[0].what}.`);
        feedback = `Screen-free check failed: ${sf.ghosts.map((g) => g.what).join('; ')}`;
        continue;
      }

      await io.sound('chime');
      if (hadGhost) await io.say('Ghost cleared.');
      await io.say('Rule passed. Works without a screen.');
      set('done');
      return;
    }
    set('ready');
    await io.sound('buzz');
    await io.say(abort ? 'Stopped.' : `Not done after ${MAX_ATTEMPTS} tries. Press 6 to hear what changed.`);
  }

  async function readCode() {
    if (!lastApp) return io.say('No code yet.');
    if (codeCursor >= lastApp.code.length) {
      codeCursor = 0;
      return io.say('End of code. Press 7 to start again.');
    }
    const line = lastApp.code[codeCursor];
    codeCursor++;
    await io.say(`Line ${codeCursor}. ${speakCode(line)}`);
  }

  async function help() {
    await io.say('1 yes. 2 repeat. 3 next task. 4 slower. 5 where am I. 6 what changed.');
    await io.say('7 read code. 8 speak. 9 stop. Star back. Hash confirm. Hang up to save.');
  }

  return {
    state: () => state,
    rules: () => locked.slice(),

    async lift() {
      if (state !== 'on-hook') return;
      meter.reset();
      meter.start();
      set('ready');
      if (driver.begin) {
        try {
          await driver.begin();
        } catch {
          await io.say('Kiro line is down. Ask the booth keeper.');
        }
      }
      await io.sound('dialTone');
      await io.say(`Code Booth. Project ${driver.project}. ${driver.mode === 'demo' ? 'Demo line.' : ''}`);
      await prompt();
    },

    async hangUp() {
      if (state === 'on-hook') return;
      abort = true;
      driver.stop();
      io.stopSpeech();
      meter.stop();
      await io.sound('hangup');
      let saved: string | undefined;
      try {
        saved = await driver.end?.();
      } catch {
        saved = 'Could not save. Tell the booth keeper.';
      }
      await io.saveAndWipe(saved);
      pending = null;
      locked.length = 0;
      lastApp = null;
      set('on-hook');
    },

    async handle(action) {
      if (state === 'on-hook') return this.lift();
      if (state === 'working' && asking) {
        if (action === 'yes' || action === 'confirm') {
          asking(true);
          return io.say('Allowed.');
        }
        if (action === 'stop') {
          asking(false);
          return io.say('Denied.');
        }
      }
      if (state === 'working' && !['stop', 'repeat', 'where', 'slower'].includes(action)) {
        return io.say('Kiro is working. Press 9 to stop.');
      }
      switch (action) {
        case 'yes':
        case 'confirm':
          if (pending) return lockPending();
          return io.say('Nothing to approve.');
        case 'change':
          pending = null;
          return speakRule();
        case 'stop':
          if (pending) {
            pending = null;
            set('ready');
            return io.say('Rule cancelled.');
          }
          if (state === 'working') {
            abort = true;
            driver.stop();
            io.stopSpeech();
            return io.say('Stopping Kiro.');
          }
          io.stopSpeech();
          return;
        case 'next':
          if (state === 'done') return io.say('Task done. Hang up to save, or press 8 for a new rule.');
          return runTask();
        case 'repeat':
          return io.repeat();
        case 'slower': {
          const r = io.slower();
          return io.say(r === 1 ? 'Normal speed.' : 'Slower.');
        }
        case 'where':
          return io.say(`Project ${driver.project}. ${locked.length} rules locked. ${meter.spoken()}`);
        case 'changed':
          return io.say(lastApp ? lastApp.change : 'Nothing changed yet.');
        case 'readCode':
          return readCode();
        case 'help':
          return help();
        case 'back':
          io.stopSpeech();
          return prompt();
      }
    },
  };
}

/** Make a code line speakable: symbols by name, one item at a time. */
export function speakCode(line: string): string {
  const names: Record<string, string> = {
    '=>': ' arrow ',
    '===': ' equals equals equals ',
    '&&': ' and ',
    '(': ' open paren ',
    ')': ' close paren ',
    '{': ' open brace ',
    '}': ' close brace ',
    ';': ' semicolon ',
    '"': ' quote ',
    '=': ' equals ',
    '.': ' dot ',
    ',': ' comma ',
  };
  let out = line.trim();
  for (const sym of ['=>', '===', '&&', '(', ')', '{', '}', ';', '"', '=', '.', ',']) {
    out = out.split(sym).join(names[sym]);
  }
  return out.replace(/\s+/g, ' ').trim();
}
