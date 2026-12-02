/**
 * Screen-free check: walks a built app the way a blind user would — keyboard and
 * accessible names only — and reports every "ghost": a control that a screen
 * reader cannot name, or that the keyboard cannot reach.
 */
export type GhostKind = 'no-name' | 'unreachable';

export interface Ghost {
  kind: GhostKind;
  /** Short description for speech, e.g. "button with no name". */
  what: string;
  /** The element, when checked in the browser; null when the bridge checked it remotely. */
  element: Element | null;
}

export interface ScreenFreeResult {
  passed: boolean;
  controls: number;
  ghosts: Ghost[];
}

const INTERACTIVE = 'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="tab"], [tabindex]:not([tabindex^="-"])';
/** Elements that look clickable to a sighted user but may be invisible to the keyboard. */
const CLICKY = '[onclick], [data-action]';

/** Search the element's own tree (works for detached test fragments too). */
function byId(scope: ParentNode, id: string): Element | undefined {
  return Array.from(scope.querySelectorAll('[id]')).find((e) => e.id === id);
}

function labelFor(el: Element): string {
  const root = el.getRootNode() as ParentNode;
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = by
      .split(/\s+/)
      .map((id) => byId(root, id)?.textContent?.trim() ?? '')
      .join(' ')
      .trim();
    if (t) return t;
  }
  if (el.id) {
    const lab = Array.from(root.querySelectorAll('label')).find((l) => l.htmlFor === el.id);
    if (lab?.textContent?.trim()) return lab.textContent.trim();
  }
  const wrap = el.closest('label');
  if (wrap?.textContent?.trim()) return wrap.textContent.trim();
  if (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'button') && el.value.trim()) {
    return el.value.trim();
  }
  const title = el.getAttribute('title')?.trim();
  if (title) return title;
  const imgAlt = Array.from(el.querySelectorAll('img[alt]'))
    .map((i) => i.getAttribute('alt')?.trim() ?? '')
    .join(' ')
    .trim();
  const text = (el.textContent ?? '').trim();
  return text || imgAlt;
}

/** The name a screen reader would announce for this element ("" when it has none). */
export function accessibleName(el: Element): string {
  return labelFor(el);
}

function isHidden(el: Element): boolean {
  return el.closest('[hidden], [aria-hidden="true"]') !== null;
}

function isKeyboardReachable(el: Element): boolean {
  const ti = el.getAttribute('tabindex');
  if (ti !== null && Number(ti) < 0) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.matches('button, a[href], input, select, textarea')) return true;
  return ti !== null && Number(ti) >= 0;
}

function describe(el: Element): string {
  const role = el.getAttribute('role') ?? el.tagName.toLowerCase();
  return role === 'a' ? 'link' : role === 'div' || role === 'span' ? 'clickable area' : role;
}

export function screenFreeCheck(root: ParentNode): ScreenFreeResult {
  const ghosts: Ghost[] = [];
  const seen = new Set<Element>();
  const controls = Array.from(root.querySelectorAll(`${INTERACTIVE}, ${CLICKY}`)).filter((el) => !isHidden(el));
  for (const el of controls) {
    if (seen.has(el)) continue;
    seen.add(el);
    if (!isKeyboardReachable(el)) {
      ghosts.push({ kind: 'unreachable', what: `${describe(el)} the keyboard cannot reach`, element: el });
      continue;
    }
    if (!accessibleName(el)) {
      ghosts.push({ kind: 'no-name', what: `${describe(el)} with no name`, element: el });
    }
  }
  return { passed: ghosts.length === 0, controls: seen.size, ghosts };
}
