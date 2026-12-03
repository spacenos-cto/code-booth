import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { KEY_ORDER, KEYMAP, helpLines, keyFromEvent } from '../../src/keypad/keymap';
import { createMeter, formatClock } from '../../src/meter/meter';
import { MAX_WORDS, createSpeaker, splitToLines, type SynthLike } from '../../src/voice/speaker';
import { screenFreeCheck } from '../../src/screenfree/screenFreeCheck';

describe('keypad', () => {
  it('has exactly 12 keys, each with a distinct action', () => {
    expect(KEY_ORDER).toHaveLength(12);
    expect(new Set(KEY_ORDER.map((k) => KEYMAP[k])).size).toBe(12);
  });

  it('maps number row, numpad, and USB numpad stand-ins', () => {
    expect(keyFromEvent({ key: '2', code: 'Digit2' })).toBe('2');
    expect(keyFromEvent({ key: 'End', code: 'Numpad1' })).toBe('1');
    expect(keyFromEvent({ key: 'Enter', code: 'NumpadEnter' })).toBe('#');
    expect(keyFromEvent({ key: '*', code: 'NumpadMultiply' })).toBe('*');
    expect(keyFromEvent({ key: 'a', code: 'KeyA' })).toBeNull();
  });

  it('help lines are short', () => {
    for (const l of helpLines()) expect(l.split(/\s+/).length).toBeLessThanOrEqual(MAX_WORDS);
  });
});

describe('STD meter', () => {
  it('formats like an STD meter', () => {
    expect(formatClock(125)).toBe('02:05');
  });

  it('property: credits never go down, whatever is added', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.double(), fc.integer({ min: -5, max: 5 }))), (adds) => {
        const m = createMeter(() => 0);
        let prev = 0;
        for (const a of adds) {
          m.addCredits(a);
          const c = m.snapshot().credits;
          expect(c).toBeGreaterThanOrEqual(prev);
          prev = c;
        }
      }),
    );
  });

  it('property: time never goes backwards across start/stop', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 10_000 }), { maxLength: 30 }), (steps) => {
        let t = 0;
        const m = createMeter(() => t);
        let prev = 0;
        steps.forEach((s, i) => {
          t += s;
          if (i % 3 === 0) m.start();
          if (i % 3 === 2) m.stop();
          const now = m.snapshot().seconds;
          expect(now).toBeGreaterThanOrEqual(prev);
          prev = now;
        });
      }),
    );
  });
});

describe('voice', () => {
  it('property: no spoken line is ever longer than 20 words', () => {
    fc.assert(
      fc.property(fc.array(fc.stringMatching(/^[a-z]{1,8}[.!?]?$/), { maxLength: 120 }), (words) => {
        for (const line of splitToLines(words.join(' '))) {
          expect(line.split(/\s+/).length).toBeLessThanOrEqual(MAX_WORDS);
        }
      }),
    );
  });

  it('property: splitting never loses or adds a word', () => {
    fc.assert(
      fc.property(fc.array(fc.stringMatching(/^[a-z]{1,8}[.]?$/), { maxLength: 80 }), (words) => {
        const text = words.join(' ');
        const back = splitToLines(text).join(' ').split(/\s+/).filter(Boolean);
        expect(back).toEqual(text.split(/\s+/).filter(Boolean));
      }),
    );
  });

  it('key 2 repeats the last line word for word', async () => {
    const spoken: string[] = [];
    const synth: SynthLike = { speak: async (t) => void spoken.push(t), cancel: () => undefined };
    const sp = createSpeaker(synth);
    await sp.say('Rule passed. Works without a screen.');
    await sp.repeat();
    expect(spoken).toEqual(['Rule passed.', 'Works without a screen.', 'Works without a screen.']);
  });

  it('stop drops queued lines', async () => {
    const spoken: string[] = [];
    let release: () => void = () => undefined;
    const synth: SynthLike = {
      speak: (t) => {
        spoken.push(t);
        return new Promise((r) => (release = r));
      },
      cancel: () => release(),
    };
    const sp = createSpeaker(synth);
    const p = sp.say('One. Two. Three.');
    await Promise.resolve();
    sp.stop();
    await p;
    expect(spoken).toEqual(['One.']);
  });
});

describe('screen-free check', () => {
  const run = (html: string) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    return screenFreeCheck(d);
  };

  it('icon-only button is a ghost', () => {
    const r = run('<button><svg aria-hidden="true"></svg></button>');
    expect(r.passed).toBe(false);
    expect(r.ghosts[0].kind).toBe('no-name');
  });

  it('clickable div is unreachable', () => {
    const r = run('<div data-action="go">Go</div>');
    expect(r.ghosts[0].kind).toBe('unreachable');
  });

  it('named, reachable controls pass', () => {
    const r = run('<button aria-label="Repeat">⟲</button><label for="n">Name</label><input id="n">');
    expect(r).toMatchObject({ passed: true, controls: 2 });
  });

  it('property: a button passes exactly when it has a non-blank name', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 12 }), (name) => {
        const d = document.createElement('div');
        const b = document.createElement('button');
        if (name) b.setAttribute('aria-label', name);
        d.appendChild(b);
        expect(screenFreeCheck(d).passed).toBe(name.trim().length > 0);
      }),
    );
  });
});

describe('listening errors are named, never silent', async () => {
  const { mapError, LISTEN_HELP } = await import('../../src/voice/listen');
  it('maps browser errors to a spoken reason under 20 words', () => {
    expect(mapError('not-allowed')).toBe('blocked');
    expect(mapError('NotAllowedError')).toBe('blocked');
    expect(mapError('audio-capture')).toBe('no-mic');
    expect(mapError('network')).toBe('network');
    for (const line of Object.values(LISTEN_HELP)) expect(line.split(/\s+/).length).toBeLessThanOrEqual(20);
  });
});

describe('spoken rules survive speech-engine spelling', async () => {
  const { parseSpokenRule, normalizeSpokenRule } = await import('../../src/rules/normalizeSpeech');
  it.each([
    'When I press 2 the app repeats the last answer',
    'when I press to the app repeats the last answer',
    'when I press too it repeats the last answer',
    'pressing 2 repeats the last answer',
    'when I press the 2 button the app repeats the last answer',
    'press 2 to repeat the last answer',
    'when I press 2 repeat the last answer',
  ])('"%s" → key 2, repeat', (said) => {
    const r = parseSpokenRule(said, 't');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rule.trigger).toEqual({ kind: 'key', key: 2 });
      expect(r.rule.expected.kind === 'spoken' && /repeat/.test(r.rule.expected.text)).toBe(true);
    }
  });
  it('a word that is not a rule stays rejected', () => {
    expect(parseSpokenRule('deploy', 't').ok).toBe(false);
  });
  it('"to" after the result is not turned into a digit', () => {
    expect(normalizeSpokenRule('when I press 2 the app repeats the last answer to me')).toMatch(/answer to me$/);
  });
});
