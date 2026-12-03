import type { SynthLike } from './speaker';

/**
 * The booth's fixed lines (the "ghost operator"). Recorded once as audio files in
 * public/voice/<slug>.mp3 and listed in public/voice/manifest.json. Any line without a
 * recording — and everything Kiro says — uses the browser voice, so the booth never depends on them.
 */
export const PROMPT_LINES: readonly string[] = [
  'Code Booth.',
  'Project Answer Box.',
  'Demo line.',
  'Press 8 and say what done means.',
  'Say which key, and what the app should do.',
  'For example: when I press 2, the app repeats the last answer.',
  'A rule needs a key and what happens.',
  'Speak your rule after the tick.',
  'Speak your rule after the tone.',
  'Press 1 to lock it.',
  '8 to change.',
  '9 to cancel.',
  'Rule locked as test 1.',
  'Rule locked as test 2.',
  'Kiro cannot edit it.',
  'Press 3 and Kiro starts work.',
  'No rule yet.',
  'Kiro is working.',
  'Kiro is reading your code.',
  'Kiro is changing your app.',
  'Kiro is still working.',
  'Sent back to Kiro.',
  'Rule failed.',
  "Kiro's own done counts for nothing.",
  'Rule passed.',
  'Now the screen-free check.',
  'Ghost cleared.',
  'Works without a screen.',
  'Rule cancelled.',
  'Nothing to approve.',
  'I did not hear a rule.',
  'I did not understand that rule.',
  'Press 8 to try again.',
  'Press 1 to allow.',
  '9 to deny.',
  'Allowed.',
  'Denied.',
  'Stopping Kiro.',
  'Stopped.',
  'Kiro stopped.',
  'Nothing was changed.',
  'Normal speed.',
  'Slower.',
  'Nothing changed yet.',
  'No code yet.',
  'Hang up to save.',
  'Booth wiped.',
  'Demo line closed.',
  'Live booths save to your GitHub branch.',
  'Press a key.',
  '0 for help.',
  '1 yes.',
  '2 repeat.',
  '3 next task.',
  '4 slower.',
  '5 where am I.',
  '6 what changed.',
  '7 read code.',
  '8 speak.',
  '9 stop.',
];

/** File name for a line: "Rule passed." → "rule-passed". */
export function slug(line: string): string {
  return line
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Wrap a synth so recorded lines play from audio files and everything else is spoken live.
 * `available` is the set of slugs that have a recording.
 */
export function withRecordedPrompts(base: SynthLike, available: ReadonlySet<string>, urlFor: (slug: string) => string): SynthLike {
  let current: HTMLAudioElement | null = null;
  return {
    speak(text, rate) {
      const s = slug(text);
      if (!available.has(s) || typeof Audio === 'undefined') return base.speak(text, rate);
      return new Promise((resolve) => {
        const a = new Audio(urlFor(s));
        current = a;
        a.playbackRate = rate;
        const done = () => {
          if (current === a) current = null;
          resolve();
        };
        a.onended = done;
        a.onerror = () => {
          // A missing or blocked file falls back to the live voice.
          current = null;
          void base.speak(text, rate).then(resolve);
        };
        a.play().catch(() => a.onerror?.(new Event('error')));
      });
    },
    cancel() {
      current?.pause();
      current = null;
      base.cancel();
    },
  };
}
