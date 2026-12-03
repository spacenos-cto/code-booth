import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createSession, speakCode, type BoothIO, type BoothState } from '../../src/booth/session';
import { checkRule, describeRule, mountApp } from '../../src/booth/builtApp';
import { createDemoDriver } from '../../src/booth/demoDriver';
import { createMeter } from '../../src/meter/meter';
import { parseSpokenRule } from '../../src/rules/normalizeSpeech';
import { screenFreeCheck } from '../../src/screenfree/screenFreeCheck';
import { splitToLines, MAX_WORDS } from '../../src/voice/speaker';
import type { StructuredRule } from '../../src/rules/types';

function fakeIO(heard: (string | null)[]) {
  const said: string[] = [];
  const sounds: string[] = [];
  const states: BoothState[] = [];
  const container = document.createElement('div');
  document.body.appendChild(container);
  const io: BoothIO = {
    say: async (t) => void said.push(t),
    repeat: async () => void said.push(said[said.length - 1] ?? ''),
    slower: () => 0.85,
    stopSpeech: () => undefined,
    sound: async (n) => void sounds.push(n),
    listen: async () => heard.shift() ?? null,
    parse: (t) => parseSpokenRule(t, 'test'),
    describe: (r) => describeRule(r),
    mount: (app) => mountApp(container, app),
    check: (r, app) => checkRule(r, app),
    screenFree: (app) => screenFreeCheck(app.root),
    onState: (s) => void states.push(s),
    onRuleLocked: () => undefined,
    onRuleResult: () => undefined,
    onGhosts: () => undefined,
    saveAndWipe: async () => undefined,
  };
  return { io, said, sounds, states };
}

describe('booth session: speak the rule, the rule decides', () => {
  it('full demo: rule fails, ghost found, then passes without a screen', async () => {
    const f = fakeIO(['When I press 2 the app repeats the last answer']);
    const s = createSession(f.io, createDemoDriver(), createMeter());
    await s.lift();
    expect(f.sounds[0]).toBe('dialTone');
    await s.handle('change');
    expect(s.state()).toBe('confirm-rule');
    await s.handle('yes');
    expect(s.rules()).toHaveLength(1);
    await s.handle('next');
    expect(s.state()).toBe('done');
    // try 1: rule test fails (creak); try 2: ghost (whisper); try 3: chime
    expect(f.sounds).toEqual(expect.arrayContaining(['creak', 'whisper', 'chime']));
    expect(f.sounds.indexOf('creak')).toBeLessThan(f.sounds.indexOf('whisper'));
    expect(f.sounds.indexOf('whisper')).toBeLessThan(f.sounds.indexOf('chime'));
    expect(f.said).toContain('Ghost cleared.');
    expect(f.said).toContain('Rule passed. Works without a screen.');
  }, 15000);

  it.each(['When I press 1, it repeat the previous answer', 'when I press for the app repeats the last answer'])(
    'the demo follows the student key: "%s"',
    async (said) => {
      const f = fakeIO([said]);
      const s = createSession(f.io, createDemoDriver(), createMeter());
      await s.lift();
      await s.handle('change');
      await s.handle('yes');
      await s.handle('next');
      expect(s.state()).toBe('done');
    },
    15000,
  );

  it('never runs Kiro without a locked rule', async () => {
    const f = fakeIO([]);
    const s = createSession(f.io, createDemoDriver(), createMeter());
    await s.lift();
    await s.handle('next');
    expect(s.state()).not.toBe('working');
    expect(f.said).toContain('No rule yet. Press 8 and say what done means.');
  });

  it('cancelling a rule locks nothing', async () => {
    const f = fakeIO(['When I press 2 the app repeats the last answer']);
    const s = createSession(f.io, createDemoDriver(), createMeter());
    await s.lift();
    await s.handle('change');
    await s.handle('stop');
    expect(s.rules()).toHaveLength(0);
    expect(f.said).toContain('Rule cancelled.');
  });

  it('an unclear rule never becomes a test', async () => {
    const f = fakeIO(['make it nice']);
    const s = createSession(f.io, createDemoDriver(), createMeter());
    await s.lift();
    await s.handle('change');
    await s.handle('yes');
    expect(s.rules()).toHaveLength(0);
    expect(f.said).toContain('I did not understand that rule. Press 8 to try again.');
  });

  it('hang up wipes rules and goes on hook', async () => {
    const f = fakeIO(['When I press 2 the app repeats the last answer']);
    const s = createSession(f.io, createDemoDriver(), createMeter());
    await s.lift();
    await s.handle('change');
    await s.handle('yes');
    await s.hangUp();
    expect(s.state()).toBe('on-hook');
    expect(s.rules()).toHaveLength(0);
  });

  it('every line the session speaks fits in 20 words once split', async () => {
    const f = fakeIO(['When I press 2 the app repeats the last answer']);
    const s = createSession(f.io, createDemoDriver(), createMeter());
    await s.lift();
    for (const a of ['help', 'where', 'change', 'yes', 'next', 'changed', 'readCode', 'readCode'] as const) await s.handle(a);
    for (const line of f.said.flatMap((t) => splitToLines(t))) {
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(MAX_WORDS);
    }
  }, 15000);
});

describe('rule check against the real built app', () => {
  const rule: StructuredRule = {
    id: 'STR-t-1',
    raw: 'when I press 2 the app repeats the last answer',
    trigger: { kind: 'key', key: 2 },
    expected: { kind: 'spoken', text: 'repeats the last answer' },
  };

  it('a key that does nothing fails', () => {
    const el = document.createElement('div');
    const app = mountApp(el, { title: 't', html: '<p>x</p>', wire: (_r, speak) => speak('hello'), code: [], change: '' });
    expect(checkRule(rule, app).passed).toBe(false);
  });

  it('a key that repeats passes', () => {
    const el = document.createElement('div');
    const app = mountApp(el, {
      title: 't',
      html: '<p>x</p>',
      wire: (root, speak) => {
        speak('hello');
        root.addEventListener('keydown', (e) => (e as KeyboardEvent).key === '2' && speak('hello'));
      },
      code: [],
      change: '',
    });
    expect(checkRule(rule, app).passed).toBe(true);
  });

  it('a key that says something new is not a repeat', () => {
    const el = document.createElement('div');
    const app = mountApp(el, {
      title: 't',
      html: '<p>x</p>',
      wire: (root, speak) => {
        speak('hello');
        root.addEventListener('keydown', () => speak('goodbye'));
      },
      code: [],
      change: '',
    });
    expect(checkRule(rule, app).passed).toBe(false);
  });
});

describe('speakCode', () => {
  it('names symbols instead of reading them as noise', () => {
    expect(speakCode('a === b;')).toBe('a equals equals equals b semicolon');
    expect(speakCode('f(x) => x')).toContain('arrow');
  });

  it('never leaves a bracket or semicolon unspoken', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), (s) => {
        expect(speakCode(s)).not.toMatch(/[(){};]/);
      }),
    );
  });
});
