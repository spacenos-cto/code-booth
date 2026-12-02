import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { screenFreeCheck } from '../../src/screenfree/screenFreeCheck';
import { KEY_ORDER, KEYMAP, KEY_WORDS, spokenKey } from '../../src/keypad/keymap';

/** The booth must pass its own screen-free check. */
describe('booth page accessibility', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
  const doc = new DOMParser().parseFromString(html, 'text/html');

  it('every static control is named and keyboard reachable', () => {
    const r = screenFreeCheck(doc.body);
    expect(r.ghosts.map((g) => g.what)).toEqual([]);
    expect(r.controls).toBeGreaterThan(4);
  });

  it('every keypad key gets a spoken name', () => {
    for (const k of KEY_ORDER) {
      const label = `${spokenKey(k)}, ${KEY_WORDS[KEYMAP[k]]}`;
      expect(label.trim().length).toBeGreaterThan(3);
    }
  });

  it('has a polite live region for captions and a skip link', () => {
    expect(doc.getElementById('captions')?.getAttribute('aria-live')).toBe('polite');
    expect(doc.querySelector('a.skip')?.getAttribute('href')).toBe('#keypad');
  });

  it('page language is set', () => {
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
  });
});
