import { describe, expect, it } from 'vitest';
import { PROMPT_LINES, slug, withRecordedPrompts } from '../../src/voice/prompts';
import { splitToLines } from '../../src/voice/speaker';

describe('recorded booth prompts', () => {
  it('every fixed line is one speakable line and has a unique file name', () => {
    for (const l of PROMPT_LINES) expect(splitToLines(l)).toEqual([l]);
    expect(new Set(PROMPT_LINES.map(slug)).size).toBe(PROMPT_LINES.length);
  });

  it('total text stays small (what one ElevenLabs run would cost in characters)', () => {
    const chars = PROMPT_LINES.join('').length;
    expect(chars).toBeLessThan(1500);
  });

  it('lines without a recording use the live voice', async () => {
    const live: string[] = [];
    const s = withRecordedPrompts({ speak: async (t) => void live.push(t), cancel: () => undefined }, new Set(), (x) => x);
    await s.speak('Rule passed.', 1);
    expect(live).toEqual(['Rule passed.']);
  });
});
