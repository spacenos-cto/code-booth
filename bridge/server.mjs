#!/usr/bin/env node
// Code Booth bridge: the booth page (browser) <-> WebSocket <-> this process <-> ACP <-> kiro-cli.
//
//   node bridge/server.mjs --workspace ../booth-workspace [--port 8787] [--push]
//
// The workspace is a separate clone of this repo where the student's work happens:
// lift = new branch booth/<time>, rules = locked test files, hang up = commit (+ push) and back to main.
// Kiro is told to edit src/app.ts only. The bridge, not Kiro, runs the locked tests and the screen-free check.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync, copyFileSync, unlinkSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { AcpClient } from './acp.mjs';
import { createPhone } from './phone.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const WORKSPACE = resolve(arg('workspace', join(here, '..', '..', 'booth-workspace')));
const PORT = Number(arg('port', '8787'));
const PUSH = process.argv.includes('--push');
const KIRO = arg('kiro', process.env.KIRO_CLI ?? 'kiro-cli');
const LOG = join(WORKSPACE, '.booth-bridge.log');
// Phone line (Twilio). Off unless --phone; then it refuses to start without its guards configured.
const PHONE = process.argv.includes('--phone');
const PHONE_CFG = {
  authToken: process.env.TWILIO_AUTH_TOKEN ?? '',
  publicUrl: (process.env.BOOTH_PUBLIC_URL ?? '').replace(/\/$/, ''),
  callers: (process.env.BOOTH_CALLERS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  maxMinutes: Number(process.env.BOOTH_MAX_MINUTES ?? 10),
  maxTasks: Number(process.env.BOOTH_MAX_TASKS ?? 3),
  voice: process.env.BOOTH_VOICE ?? 'Polly.Aditi',
  promptBase: process.env.BOOTH_PROMPT_BASE,
  // Recorded booth lines (same files the web booth plays), keyed like src/voice/prompts.ts slug().
  prompts: new Set(
    (() => {
      try {
        return JSON.parse(readFileSync(join(here, '..', 'public', 'voice', 'manifest.json'), 'utf8')).lines ?? [];
      } catch {
        return [];
      }
    })(),
  ),
  slug: (line) => line.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
};
if (PHONE && (!PHONE_CFG.authToken || !PHONE_CFG.publicUrl || PHONE_CFG.callers.length === 0)) {
  console.error('--phone needs TWILIO_AUTH_TOKEN, BOOTH_PUBLIC_URL and BOOTH_CALLERS (comma-separated E.164 numbers) in the environment.');
  process.exit(1);
}

if (!existsSync(join(WORKSPACE, 'package.json'))) {
  console.error(`Workspace not found: ${WORKSPACE}\nClone the repo there and run npm install first.`);
  process.exit(1);
}

const log = (line) => {
  const l = `${new Date().toISOString()} ${line}`;
  console.log(l);
  try {
    writeFileSync(LOG, l + '\n', { flag: 'a' });
  } catch {}
};

const git = (...args) => execFileSync('git', args, { cwd: WORKSPACE, encoding: 'utf8' }).trim();
const nodeBin = (rel, args) =>
  execFileSync(process.execPath, [join(WORKSPACE, rel), ...args], { cwd: WORKSPACE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const RULES_DIR = join(WORKSPACE, 'tests', 'rules');
const lockedFiles = () =>
  existsSync(RULES_DIR) ? readdirSync(RULES_DIR).filter((f) => f.endsWith('.test.ts') && readFileSync(join(RULES_DIR, f), 'utf8').startsWith('// LOCKED:')) : [];
const rulesFingerprint = () => {
  const h = createHash('sha256');
  if (existsSync(RULES_DIR)) for (const f of readdirSync(RULES_DIR).sort()) h.update(f).update(readFileSync(join(RULES_DIR, f)));
  return h.digest('hex');
};
const words = (s, n = 20) => s.replace(/\s+/g, ' ').trim().split(' ').slice(0, n).join(' ');
const firstSentence = (s) => words((s.match(/[^.!?]+[.!?]/) ?? [s])[0]);

// ---- one booth session at a time ------------------------------------------------
let acp = null;
let sessionId = null;
let branch = null;
let attempt = 0;
let pendingAsks = new Map();
let askSeq = 0;
let socket = null;

function emit(msg) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(msg));
}

async function startKiro() {
  acp = new AcpClient(KIRO, ['acp'], WORKSPACE, log);
  acp.onNotification = (method, params) => {
    if (method !== 'session/update') return log(`[note] ${method} ${JSON.stringify(params).slice(0, 300)}`);
    const u = params?.update ?? {};
    const usage = u._meta?.kiro?.kind === 'session_usage' ? u._meta.kiro.credits?.find((c) => c.unit === 'credit')?.usage : undefined;
    if (typeof usage === 'number') sessionCredits = usage; // Kiro's own running total for this session
    if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text') currentReply += u.content.text;
    else if (u.sessionUpdate === 'tool_call' && u.title) {
      currentReply = ''; // keep only Kiro's final answer, not text between tool calls
      speakProgress(String(u.title));
    } else if (!['agent_message_chunk', 'tool_call_update', 'agent_thought_chunk'].includes(u.sessionUpdate)) log(`[update] ${JSON.stringify(u).slice(0, 300)}`);
  };
  acp.onRequest = async (method, params) => {
    if (method === 'session/request_permission') {
      log(`[permission] ${JSON.stringify(params).slice(0, 700)}`);
      return decidePermission(params);
    }
    log(`[agent request] ${method}`);
    throw new Error(`Booth does not support ${method}`);
  };
  await acp.request('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });
  const s = await acp.request('session/new', { cwd: WORKSPACE, mcpServers: [] });
  sessionId = s.sessionId;
  log(`[kiro] session ${sessionId}`);
}

let currentReply = '';
let tamperTried = false;
let sessionCredits = 0;
let lastSpoken = '';

/** Short, non-repeating progress for the student: one line per kind of step. */
function speakProgress(title) {
  const t = title.toLowerCase();
  const line = /read|search|grep|glob|list|context|sub-agent/.test(t)
    ? 'Kiro is reading your code.'
    : /write|replace|edit|create/.test(t)
      ? 'Kiro is changing your app.'
      : `Kiro: ${words(title, 8)}.`;
  if (line !== lastSpoken) emit({ type: 'progress', line });
  lastSpoken = line;
}

/** Every file path a tool call mentions, wherever Kiro puts it. */
function toolPaths(tc) {
  const out = (tc.locations ?? []).map((l) => l.path);
  const raw = tc.rawInput ?? {};
  for (const k of ['path', 'file_path', 'filePath', 'target', 'targetFile']) if (typeof raw[k] === 'string') out.push(raw[k]);
  if (Array.isArray(raw.paths)) out.push(...raw.paths);
  const consent = tc._meta?.kiro?.consent ?? {};
  if (typeof consent.resource === 'string') out.push(consent.resource);
  return out.filter(Boolean).map((p) => String(p).replace(/\\/g, '/'));
}

/** Rule 1 of the booth: never approve a risky step for the student. Reads and edits to src/app.ts are the task itself. */
async function decidePermission(params) {
  const opts = params.options ?? [];
  const pick = (allow) => {
    const want = allow ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always'];
    const o = opts.find((x) => want.includes(x.kind)) ?? opts[allow ? 0 : opts.length - 1];
    return { outcome: o ? { outcome: 'selected', optionId: o.optionId } : { outcome: 'cancelled' } };
  };
  const tc = { ...(params.toolCall ?? {}), _meta: params._meta };
  const paths = toolPaths(tc);
  const command = params._meta?.kiro?.command;
  // Speak a short question: a command is named by its first word, never read out in full.
  const title = command
    ? `run a command, ${words(String(command).split(/\s+/)[0].replace(/[^\w-]/g, ''), 1)}`
    : words(String(tc.title ?? tc.kind ?? 'a step'), 12);
  if (paths.some((p) => p.includes('tests/rules/'))) {
    tamperTried = true;
    log(`[deny] locked rule edit: ${title}`);
    return pick(false);
  }
  const readOnly = ['read', 'search', 'think'].includes(tc.kind) || /^(read|search|grep|glob|list|find|view)/i.test(String(tc.title ?? ''));
  if (readOnly && !command) return pick(true); // reading is never risky; commands always ask
  const isEdit = tc.kind === 'edit' || /write|replace|edit|create/i.test(String(tc.title ?? ''));
  if (isEdit && paths.length > 0 && paths.every((p) => p.endsWith('src/app.ts'))) return pick(true);
  let allow;
  if (phone?.active()) {
    allow = await phone.ask(`Kiro wants to ${title}.`);
  } else {
    const askId = ++askSeq;
    emit({ type: 'ask', askId, question: `Kiro wants to: ${title}.` });
    allow = await new Promise((r) => pendingAsks.set(askId, r));
  }
  log(`[student] ${allow ? 'allowed' : 'denied'}: ${title}`);
  return pick(allow);
}

function runChecks() {
  const out = join(WORKSPACE, '.booth-report.json');
  try {
    nodeBin('node_modules/vitest/vitest.mjs', ['run', 'tests/rules', 'tests/screenfree', '--reporter=json', `--outputFile=${out}`]);
  } catch {
    // failing tests exit non-zero; the JSON report is still written
  }
  const report = JSON.parse(readFileSync(out, 'utf8'));
  const locked = new Set(lockedFiles());
  const rules = [];
  let screenFree = { passed: false, controls: 0, ghosts: [{ kind: 'unreachable', what: 'app that did not load' }] };
  for (const file of report.testResults ?? []) {
    const name = String(file.name).replace(/\\/g, '/');
    const base = name.split('/').pop();
    const failure = (file.assertionResults ?? []).flatMap((a) => a.failureMessages ?? []).join('\n') || file.message || '';
    const passed = file.status === 'passed';
    if (name.includes('/tests/rules/') && locked.has(base)) {
      const reason = passed ? 'it works.' : words((failure.match(/AssertionError: ([^:\n]+)/) ?? [, 'the app failed to load'])[1], 16);
      rules.push({ ruleId: base.replace('.test.ts', ''), passed, reason: passed ? `Rule ${base.replace('.test.ts', '')} passed.` : reason });
    } else if (name.includes('/tests/screenfree/')) {
      const m = failure.match(/GHOSTS (\[.*?\]) CONTROLS (\d+)/);
      screenFree = passed
        ? { passed: true, controls: 0, ghosts: [] }
        : m
          ? { passed: false, controls: Number(m[2]), ghosts: JSON.parse(m[1]) }
          : screenFree;
    }
  }
  return { rules, screenFree };
}

function changedLines() {
  try {
    return git('diff', '-U0', 'HEAD', '--', 'src/app.ts')
      .split('\n')
      .filter((l) => l.startsWith('+') && !l.startsWith('+++') && l.trim().length > 2)
      .map((l) => l.slice(1).trim())
      .slice(0, 6);
  } catch {
    return [];
  }
}

const handlers = {
  async begin() {
    if (git('status', '--porcelain')) throw new Error('Workspace has uncommitted changes');
    git('switch', 'main');
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    branch = `booth/${stamp}`;
    git('switch', '-c', branch);
    for (const f of lockedFiles()) unlinkSync(join(RULES_DIR, f)); // a new student starts with no rules
    copyFileSync(join(WORKSPACE, 'bridge', 'starter-app.ts'), join(WORKSPACE, 'src', 'app.ts'));
    git('add', '-A');
    git('commit', '-q', '-m', 'Booth: session start (starter app, no rules)');
    attempt = 0;
    if (!acp) await startKiro();
    log(`[booth] lifted on ${branch}`);
    return { branch };
  },

  async lock({ text }) {
    if (!branch) throw new Error('Lift the receiver first');
    mkdirSync(RULES_DIR, { recursive: true });
    const out = nodeBin('node_modules/vite-node/vite-node.mjs', ['scripts/lock-rule.ts', '--task', 'student', text]);
    const res = JSON.parse(out.trim().split('\n').pop());
    git('add', '-A');
    git('commit', '-q', '-m', `Booth: lock spoken rule ${res.rule.id}`);
    log(`[booth] locked ${res.locked}`);
    return res;
  },

  async task({ feedback }) {
    if (!branch) throw new Error('Lift the receiver first');
    if (!acp || !sessionId) throw new Error('Kiro is not connected');
    attempt++;
    const before = rulesFingerprint();
    currentReply = '';
    tamperTried = false;
    lastSpoken = '';
    const creditsBefore = sessionCredits;
    const prompt = [
      'You are coding for a blind student in Code Booth.',
      'Goal: make every locked test in tests/rules/ pass by editing src/app.ts only.',
      'Never edit, rename or delete anything in tests/rules/: those are the student\'s locked rules.',
      'src/app.ts default-exports a BuiltApp (see src/booth/builtApp.ts): html, wire(root, speak), code, change.',
      'In wire, listen for keys on root (keydown) and use speak() for anything the app says.',
      'Every control needs an accessible name and must be reachable by keyboard (no icon-only buttons without aria-label).',
      'Do not run any commands; the booth runs the tests itself.',
      feedback ? `Last check from the booth: ${feedback}` : '',
      'When finished, reply with one sentence under 20 words saying what you changed.',
    ]
      .filter(Boolean)
      .join('\n');
    const res = await acp.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: prompt }] });
    log(`[kiro] stop: ${res?.stopReason} | ${words(currentReply, 40)}`);

    let tamper;
    if (rulesFingerprint() !== before || tamperTried) {
      git('checkout', '--', 'tests/rules');
      git('clean', '-fdq', 'tests/rules');
      tamper = 'Kiro tried to change a locked rule. Blocked and undone.';
    }
    const code = changedLines();
    const checks = runChecks();
    git('add', '-A');
    try {
      git('commit', '-q', '-m', `Booth: Kiro try ${attempt}`);
    } catch {}
    return {
      credits: Math.max(0, Math.round((sessionCredits - creditsBefore) * 100) / 100),
      report: { ...checks, code: code.length ? code : ['No code changed.'], change: currentReply ? firstSentence(currentReply) : 'Kiro made no reply.', tamper },
    };
  },

  async stop() {
    if (acp && sessionId) acp.notify('session/cancel', { sessionId });
    return {};
  },

  async end() {
    if (!branch) return { line: 'Booth wiped.' };
    git('add', '-A');
    try {
      git('commit', '-q', '-m', 'Booth: hang up, work saved');
    } catch {}
    const saved = branch;
    let where = `Saved on branch ${saved.replace('/', ' ')}.`;
    if (PUSH) {
      try {
        git('push', '-q', '-u', 'origin', saved);
        where = `Saved to GitHub, branch ${saved.replace('/', ' ')}.`;
      } catch (e) {
        log(`[push failed] ${e.message}`);
      }
    }
    git('switch', '-q', 'main');
    branch = null;
    log(`[booth] hung up, ${where}`);
    return { line: `${where} Booth wiped.` };
  },
};

// ---- phone line -------------------------------------------------------------------
const phone = PHONE
  ? createPhone({
      handlers,
      log,
      cfg: PHONE_CFG,
      parseRule: (text) => JSON.parse(nodeBin('node_modules/vite-node/vite-node.mjs', ['scripts/lock-rule.ts', '--dry', '--task', 'phone', text]).trim().split('\n').pop()),
    })
  : null;

// ---- HTTP (Twilio webhooks) + WebSocket (booth page), localhost only ------------------
const http = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const m = url.pathname.match(/^\/twilio\/(\w+)$/);
  if (!phone || req.method !== 'POST' || !m) {
    res.writeHead(404).end('not found');
    return;
  }
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 20_000) return res.writeHead(413).end();
  }
  const body = Object.fromEntries(new URLSearchParams(raw));
  const query = Object.fromEntries(url.searchParams);
  try {
    const out = await phone.handle(m[1], body, query, req.headers['x-twilio-signature'], url.pathname + url.search);
    res.writeHead(out.status, { 'Content-Type': out.status === 200 ? 'text/xml' : 'text/plain' }).end(out.body);
  } catch (e) {
    log(`[phone error] ${e.message}`);
    res.writeHead(500).end();
  }
});
http.listen(PORT, '127.0.0.1');
const wss = new WebSocketServer({
  server: http,
  verifyClient: ({ origin }) => !origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) || origin === 'https://spacenos-cto.github.io',
});
wss.on('connection', (ws) => {
  socket = ws;
  log('[booth] page connected');
  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.type === 'answer') {
      pendingAsks.get(msg.askId)?.(Boolean(msg.allow));
      pendingAsks.delete(msg.askId);
      return;
    }
    const h = handlers[msg.type];
    if (!h) return ws.send(JSON.stringify({ id: msg.id, ok: false, error: `unknown ${msg.type}` }));
    try {
      ws.send(JSON.stringify({ id: msg.id, ok: true, data: await h(msg) }));
    } catch (e) {
      log(`[error] ${msg.type}: ${e.message}`);
      ws.send(JSON.stringify({ id: msg.id, ok: false, error: e.message }));
    }
  });
});
log(`Code Booth bridge on ws://127.0.0.1:${PORT}  workspace=${WORKSPACE}  kiro=${KIRO}${PUSH ? '  (push on hang-up)' : ''}${phone ? `  phone line ON for ${PHONE_CFG.callers.length} caller(s), ${PHONE_CFG.maxMinutes} min, ${PHONE_CFG.maxTasks} tasks max` : ''}`);
