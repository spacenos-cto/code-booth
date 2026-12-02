export type Action =
  | 'yes'
  | 'repeat'
  | 'next'
  | 'slower'
  | 'where'
  | 'changed'
  | 'readCode'
  | 'change'
  | 'stop'
  | 'help'
  | 'back'
  | 'confirm';

export type BoothKey = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '0' | '*' | '#';

export const KEY_ORDER: readonly BoothKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

export const KEYMAP: Readonly<Record<BoothKey, Action>> = {
  '1': 'yes',
  '2': 'repeat',
  '3': 'next',
  '4': 'slower',
  '5': 'where',
  '6': 'changed',
  '7': 'readCode',
  '8': 'change',
  '9': 'stop',
  '0': 'help',
  '*': 'back',
  '#': 'confirm',
};

/** Short word printed under each key and spoken by key 0. */
export const KEY_WORDS: Readonly<Record<Action, string>> = {
  yes: 'yes',
  repeat: 'repeat',
  next: 'next task',
  slower: 'slower',
  where: 'where am I',
  changed: 'what changed',
  readCode: 'read code',
  change: 'speak',
  stop: 'stop',
  help: 'help',
  back: 'back',
  confirm: 'confirm',
};

/** Spoken names for keys that a speech engine would otherwise mangle. */
export function spokenKey(key: BoothKey): string {
  if (key === '*') return 'star';
  if (key === '#') return 'hash';
  return key;
}

/**
 * Map a keyboard event to a booth key. Works with the number row, the numpad
 * and a cheap USB numpad (which has no # key: Enter and + stand in for it).
 */
export function keyFromEvent(e: { key: string; code?: string }): BoothKey | null {
  const code = e.code ?? '';
  if (code === 'NumpadEnter' || code === 'NumpadAdd') return '#';
  if (code === 'NumpadMultiply' || code === 'NumpadDivide') return '*';
  if (code.startsWith('Numpad') && /^Numpad[0-9]$/.test(code)) return code.slice(6) as BoothKey;
  if (/^[0-9]$/.test(e.key)) return e.key as BoothKey;
  if (e.key === '*' || e.key === '#') return e.key;
  return null;
}

/** Spoken help: one key per line, each line well under 20 words. */
export function helpLines(): string[] {
  return KEY_ORDER.map((k) => `${spokenKey(k)}: ${KEY_WORDS[KEYMAP[k]]}.`);
}
