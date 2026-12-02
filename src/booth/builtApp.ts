import type { StructuredRule } from '../rules/types';

/** One version of the app the student is building (what Kiro produced on one attempt). */
export interface BuiltApp {
  title: string;
  html: string;
  /** Wires behaviour. `speak` is the app's own voice output, which the rule check listens to. */
  wire(root: HTMLElement, speak: (line: string) => void): void;
  /** The code Kiro wrote, for key 7. */
  code: string[];
  /** One-line summary of what changed, for key 6. */
  change: string;
}

export interface MountedApp {
  root: HTMLElement;
  spoken: string[];
  press(key: string): void;
  voice(command: string): void;
  unmount(): void;
}

export function mountApp(container: HTMLElement, app: BuiltApp): MountedApp {
  container.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'built-app';
  root.tabIndex = -1;
  root.innerHTML = app.html;
  container.appendChild(root);
  const spoken: string[] = [];
  app.wire(root, (line) => {
    spoken.push(line);
    root.dispatchEvent(new CustomEvent('app-spoke', { detail: line, bubbles: true }));
  });
  return {
    root,
    spoken,
    press(key) {
      // Not bubbling: the test press must reach the built app only, never the booth's own keypad.
      root.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: false }));
    },
    voice(command) {
      root.dispatchEvent(new CustomEvent('voice-command', { detail: command }));
    },
    unmount() {
      root.remove();
    },
  };
}

export interface RuleOutcome {
  ruleId: string;
  passed: boolean;
  /** Under 20 words, spoken to the student. */
  reason: string;
}

const STOP = new Set(['the', 'a', 'an', 'it', 'app', 'should', 'will', 'my', 'me', 'i', 'to', 'and', 'of', 'then']);

const triggerWords = (rule: StructuredRule): string =>
  rule.trigger.kind === 'key' ? `pressing ${rule.trigger.key}` : `saying "${rule.trigger.text}"`;

/**
 * Runs one locked rule against the real, mounted app. This is the browser twin of
 * the locked Vitest file: same trigger, same expectation, checked on live DOM.
 */
export function checkRule(rule: StructuredRule, app: MountedApp): RuleOutcome {
  const before = app.spoken.slice();
  if (rule.trigger.kind === 'key') app.press(String(rule.trigger.key));
  else app.voice(rule.trigger.text);
  const fresh = app.spoken.slice(before.length);
  const t = triggerWords(rule);

  if (rule.expected.kind === 'visible') {
    const el = app.root.querySelector(rule.expected.selector);
    const ok = el !== null && !el.closest('[hidden]');
    return { ruleId: rule.id, passed: ok, reason: ok ? `${t} shows it.` : `${t} did not show it.` };
  }

  if (fresh.length === 0) return { ruleId: rule.id, passed: false, reason: `${t} did nothing.` };
  const said = fresh[fresh.length - 1];
  const expected = rule.expected.text.toLowerCase();

  if (/\brepeat/.test(expected)) {
    const prev = before[before.length - 1];
    const ok = prev !== undefined && said === prev;
    return { ruleId: rule.id, passed: ok, reason: ok ? `${t} repeats the last answer.` : `${t} said something new, not a repeat.` };
  }

  const keys = expected.split(/\W+/).filter((w) => w.length > 2 && !STOP.has(w));
  const hits = keys.filter((w) => said.toLowerCase().includes(w)).length;
  const ok = keys.length === 0 || hits * 2 >= keys.length;
  return { ruleId: rule.id, passed: ok, reason: ok ? `${t} works.` : `${t} said the wrong thing.` };
}

/** Plain words for a rule, for read-back. Always under 20 words for normal rules. */
export function describeRule(rule: StructuredRule): string {
  const when = rule.trigger.kind === 'key' ? `When you press ${rule.trigger.key}` : `When you say ${rule.trigger.text}`;
  const then = rule.expected.kind === 'spoken' ? `it ${rule.expected.text}` : `it shows ${rule.expected.selector}`;
  return `${when}, ${then.replace(/^it it /, 'it ')}.`;
}
