import './style.css';
import { KEY_ORDER, KEYMAP, KEY_WORDS, keyFromEvent, spokenKey, type BoothKey } from './keypad/keymap';
import { createMeter } from './meter/meter';
import { parseSpokenRule } from './rules/normalizeSpeech';
import { renderLockedTest } from './rules/lockedTestWriter';
import type { StructuredRule } from './rules/types';
import { screenFreeCheck } from './screenfree/screenFreeCheck';
import { createListener, LISTEN_HELP, type ListenResult } from './voice/listen';
import { browserSynth, createSpeaker, type SynthLike } from './voice/speaker';
import { withRecordedPrompts } from './voice/prompts';
import { createSounds } from './voice/sounds';
import { checkRule, describeRule, mountApp } from './booth/builtApp';
import { createDemoDriver } from './booth/demoDriver';
import { createLiveDriver } from './booth/liveDriver';
import { createSession, type BoothState } from './booth/session';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const captions = $('captions');
const stateText = $('state');
const meterOut = $('meter');
const receiver = $<HTMLButtonElement>('receiver');
const keypad = $('keypad');
const rulesList = $('rules');
const target = $('target');
const checks = $('checks');
const typedForm = $<HTMLFormElement>('typed');
const typedInput = $<HTMLInputElement>('typed-input');

/** ?quick: instant silent speech and no microphone, for automated keyboard-only tests. */
const quick = new URLSearchParams(location.search).has('quick');
const recorded = new Set<string>();
const boothVoice = quick
  ? { speak: () => new Promise<void>((r) => setTimeout(r, 20)), cancel: () => undefined }
  : withRecordedPrompts(browserSynth(), recorded, (s) => `${import.meta.env.BASE_URL}voice/${s}.mp3`);

/**
 * One voice at a time. Booth voice (default): the booth speaks and the captions are NOT
 * announced, so TalkBack/VoiceOver don't read every line a second time. Screen-reader mode:
 * the booth stays silent, the captions become a live region your screen reader reads, and
 * the booth waits about as long as reading takes before it listens or plays a sound.
 */
let srMode = false;
try {
  srMode = localStorage.getItem('cb-screen-reader') === '1' || new URLSearchParams(location.search).has('sr');
} catch {
  /* storage blocked: default to the booth voice */
}
const readingTime = (text: string, rate: number) => Math.max(700, (text.trim().split(/\s+/).length * 420 + 300) / rate);
const synth: SynthLike = {
  speak: (text, rate) => (srMode && !quick ? new Promise<void>((r) => setTimeout(r, readingTime(text, rate))) : boothVoice.speak(text, rate)),
  cancel: () => boothVoice.cancel(),
};
function applyVoiceMode() {
  captions.setAttribute('aria-live', srMode ? 'polite' : 'off');
  const b = document.getElementById('sr-mode');
  if (b) {
    b.setAttribute('aria-pressed', String(srMode));
    b.textContent = srMode ? 'Screen reader mode: on' : 'Screen reader mode';
  }
}
function toggleVoiceMode() {
  srMode = !srMode;
  boothVoice.cancel();
  try {
    localStorage.setItem('cb-screen-reader', srMode ? '1' : '0');
  } catch {
    /* not saved; still works for this visit */
  }
  applyVoiceMode();
  // Announce the change once, in the voice that is now in charge.
  const line = srMode ? 'Screen reader mode on. The booth is quiet; your screen reader reads each line.' : 'Booth voice on.';
  captions.textContent = line;
  if (!srMode) void boothVoice.speak(line, 1);
}
// Recorded booth lines (ElevenLabs, made once). Missing manifest = browser voice only.
if (!quick) {
  fetch(`${import.meta.env.BASE_URL}voice/manifest.json`)
    .then((r) => (r.ok ? r.json() : { lines: [] }))
    .then((m: { lines?: string[] }) => m.lines?.forEach((l) => recorded.add(l)))
    .catch(() => undefined);
}

/** Timeline events (spoken lines, sounds) for tools such as the video recorder. No effect on the booth. */
const boothEvent = (type: string, detail: string) => window.dispatchEvent(new CustomEvent('booth:event', { detail: { type, detail, t: performance.now() } }));

const speaker = createSpeaker(synth, (line) => {
  boothEvent('say', line);
  captions.textContent = line;
  // Each new line "prints" on the receipt.
  captions.classList.remove('print');
  void captions.offsetWidth;
  captions.classList.add('print');
});
const rawSounds = createSounds(() => speaker.idle());
const sounds: typeof rawSounds = {
  ...rawSounds,
  play: async (name) => {
    await speaker.idle();
    boothEvent('sound', name);
    return rawSounds.play(name);
  },
};
const listener = createListener('en-IN', { sttBase: import.meta.env.DEV ? import.meta.env.BASE_URL : undefined });
const meter = createMeter();
const params = new URLSearchParams(location.search);
/** ?live connects to the local bridge (bridge/server.mjs) and real Kiro; default is the demo line. */
const driver = params.has('live') ? createLiveDriver(params.get('bridge') ?? undefined) : createDemoDriver();

$('mode').textContent =
  driver.mode === 'demo'
    ? 'Demo line: a scripted Kiro session. No login needed.'
    : 'Live line: real Kiro, through the local bridge.';

// ---- typed or spoken input --------------------------------------------------
let typedWaiter: ((text: string) => void) | null = null;
let typedQueue: string | null = null;

const micStatus = $('mic');
function showMic(text: string, bad = false) {
  micStatus.textContent = `Microphone: ${text}`;
  micStatus.classList.toggle('bad', bad);
}


/** On lift, ask for the microphone so the browser's permission prompt appears right away. */
let micWarmed = false;
async function warmUpMic() {
  if (quick) return;
  showMic('getting ready…');
  const err = await listener.warmUp();
  if (err) showMic(LISTEN_HELP[err], true);
  else showMic(`ready${listener.onDevice() ? ' · works offline' : ''}`);
}

async function listen(): Promise<string | null> {
  if (typedQueue) {
    const t = typedQueue;
    typedQueue = null;
    captions.textContent = `You typed: ${t}`;
    return t;
  }
  if (quick) {
    await new Promise((r) => setTimeout(r, 300));
    return driver.mode === 'demo' ? (driver.sampleRule ?? null) : null;
  }
  const typed = new Promise<ListenResult>((r) => (typedWaiter = (text) => r({ text })));
  document.body.dataset.listening = 'starting';
  const spoken = listener.listen(9000, () => {
    document.body.dataset.listening = 'on';
    showMic('listening — speak now');
  });
  const res = await Promise.race([typed, spoken]);
  typedWaiter = null;
  listener.cancel();
  delete document.body.dataset.listening;
  if (res.text) {
    showMic('ready.');
    captions.textContent = `You said: ${res.text}`;
    return res.text;
  }
  // Say exactly why nothing was heard; never fail silently.
  const reason = res.error ?? 'no-speech';
  showMic(LISTEN_HELP[reason], reason !== 'no-speech');
  if (reason !== 'aborted') await speaker.say(LISTEN_HELP[reason]);
  const micUnusable = reason === 'blocked' || reason === 'unsupported' || reason === 'no-mic' || reason === 'network';
  if (micUnusable && driver.mode === 'demo' && driver.sampleRule) {
    await speaker.say('Demo line: using the sample rule.');
    captions.textContent = `Sample rule: ${driver.sampleRule}`;
    return driver.sampleRule;
  }
  return null;
}

typedForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = typedInput.value.trim();
  if (!text) return;
  typedInput.value = '';
  if (typedWaiter) {
    typedWaiter(text);
    return;
  }
  typedQueue = text;
  void (async () => {
    if (session.state() === 'on-hook') await session.lift();
    await session.handle('change');
  })();
});

// ---- workbench rendering ---------------------------------------------------
let attempt = 0;

function renderRule(rule: StructuredRule, n: number) {
  rulesList.querySelector('.empty')?.remove();
  const li = document.createElement('li');
  li.innerHTML = `<span></span><span class="lock"></span>`;
  li.children[0].textContent = describeRule(rule);
  li.children[1].textContent = `Locked as test ${n}. Kiro can't edit it.`;
  const details = document.createElement('details');
  details.innerHTML = '<summary>View test</summary><pre class="locked-code"></pre>';
  details.querySelector('pre')!.textContent = renderLockedTest(rule);
  li.appendChild(details);
  rulesList.appendChild(li);
}

function addCheck(cls: 'pass' | 'fail' | 'ghost', text: string) {
  const li = document.createElement('li');
  li.className = cls;
  li.textContent = text;
  checks.appendChild(li);
}

function resetBench() {
  rulesList.innerHTML = '<li class="empty">Press 8 and say what “done” means.</li>';
  target.innerHTML = '<p class="empty">Nothing built yet.</p>';
  checks.innerHTML = '';
  attempt = 0;
}

const STATE_TEXT: Record<BoothState, string> = {
  'on-hook': 'Lift the receiver to vibe-code by voice.',
  listening: 'Listening…',
  'confirm-rule': 'Press 1 to lock it · 8 to change · 9 to cancel',
  ready: 'On the line.',
  working: 'Kiro is working · 9 to stop',
  done: 'Done. Works without a screen.',
};

// ---- session ----------------------------------------------------------------
const session = createSession(
  {
    say: (t) => speaker.say(t),
    repeat: () => speaker.repeat(),
    slower: () => speaker.slower(),
    stopSpeech: () => speaker.stop(),
    sound: (n) => sounds.play(n),
    listen,
    parse: (text) => parseSpokenRule(text, 'answer-box'),
    describe: (rule) => `You said: ${describeRule(rule)}`,
    mount: (app) => mountApp(target, app),
    onAttempt: (n) => {
      attempt = n;
    },
    check: (rule, app) => checkRule(rule, app),
    screenFree: (app) => screenFreeCheck(app.root),
    onState: (s) => {
      stateText.textContent = STATE_TEXT[s];
      const off = s === 'on-hook';
      receiver.querySelector('.receiver-label')!.textContent = off ? 'Lift receiver' : 'Hang up';
      receiver.setAttribute('aria-pressed', String(!off));
      document.body.classList.toggle('offhook', !off);
      document.body.dataset.state = s;
      if (!off && !micWarmed) {
        micWarmed = true;
        void warmUpMic();
      }
    },
    onRuleLocked: (rule) => renderRule(rule, session.rules().length),
    onRuleResult: (o) => addCheck(o.passed ? 'pass' : 'fail', `Try ${attempt} · ${o.reason}`),
    onGhosts: (r) => {
      if (r.passed) addCheck('pass', `Try ${attempt} · screen-free: ${r.controls ? `${r.controls} controls, all` : 'all controls'} named and reachable.`);
      r.ghosts.forEach((g) => {
        g.element?.classList.add('ghost-mark');
        addCheck('ghost', `Try ${attempt} · screen-free: ${g.what}.`);
      });
    },
    saveAndWipe: async (saved) => {
      await speaker.say(
        saved ?? (driver.mode === 'demo' ? 'Demo line closed. Live booths save to your GitHub branch. Booth wiped.' : 'Saved. Booth wiped.'),
      );
      resetBench();
    },
  },
  driver,
  meter,
);

// ---- keypad -----------------------------------------------------------------
for (const k of KEY_ORDER) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'key';
  b.dataset.key = k;
  b.setAttribute('aria-label', `${spokenKey(k)}, ${KEY_WORDS[KEYMAP[k]]}`);
  b.innerHTML = `<span class="digit" aria-hidden="true"></span><span class="word" aria-hidden="true"></span>`;
  b.children[0].textContent = k;
  b.children[1].textContent = KEY_WORDS[KEYMAP[k]];
  b.addEventListener('click', () => press(k));
  keypad.appendChild(b);
}

function press(k: BoothKey) {
  const b = keypad.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(k)}"]`);
  b?.classList.add('pressed');
  setTimeout(() => b?.classList.remove('pressed'), 120);
  if (session.state() === 'on-hook') {
    void session.lift();
    return;
  }
  if (!sounds.isPlain() && session.state() !== 'working') void sounds.play('tick');
  void session.handle(KEYMAP[k]);
}

document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  if (e.key === 's' || e.key === 'S') {
    e.preventDefault();
    toggleVoiceMode();
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    void session.hangUp();
    return;
  }
  const k = keyFromEvent(e);
  if (k) {
    e.preventDefault();
    press(k);
  }
});

receiver.addEventListener('click', () => {
  void (session.state() === 'on-hook' ? session.lift() : session.hangUp());
});

$('plain').addEventListener('click', (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on));
  sounds.setPlain(on);
});

$('contrast').addEventListener('click', (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on));
  document.documentElement.classList.toggle('contrast', on);
});

setInterval(() => {
  meterOut.textContent = meter.display();
}, 500);

document.getElementById('sr-mode')?.addEventListener('click', toggleVoiceMode);
applyVoiceMode();

// Torchlight: on a real mouse (not touch), the dark street lights up where you point.
if (matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.body.classList.add('torch-on');
  let frame = 0;
  let px = 0;
  let py = 0;
  addEventListener('pointermove', (e) => {
    px = e.clientX;
    py = e.clientY;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      document.documentElement.style.setProperty('--tx', `${px}px`);
      document.documentElement.style.setProperty('--ty', `${py}px`);
    });
  });
}
