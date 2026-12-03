# Code Booth: Devpost write-up (draft)

> Paste section by section into the Devpost form. Lines marked **[FILL]** need real facts before submitting. Never fill them with guesses.

**Tagline:** Vibe coding for blind developers. Say what you want, Kiro builds it, and the booth proves it works without a screen.

**In one line:** a dead phone booth, brought back to life: 3 keys take a blind developer from idea to a tested app, with no screen, no mouse and no code editor.

**Why it's built to be faster:** with a screen reader plus a code editor, a blind developer moves through files, diffs and test output by ear. In Code Booth it is one sentence and 3 keys, and the booth reads back only what matters. (We'll publish timed results with blind developers, including any round where it's slower; until then this is a design goal, not a measured claim.)

**Category:** Resurrection

**Try it:** https://spacenos-cto.github.io/code-booth/ (demo line, no login) · **Code:** https://github.com/spacenos-cto/code-booth (MIT)

---

## Inspiration

In 2006 India had about 42 lakh (4.2 million) STD/PCO booths (TRAI, via Wikipedia's *Public call office*). TRAI's recent quarterly reports count only a few thousand. You walked in, lifted the receiver, and a meter counted every rupee. Mobile phones killed them.

AI coding agents now let anyone build software just by describing it. But a blind developer gets these same agents through a screen reader in an editor built for eyes: walls of text, diffs only shown on screen, and agents that say "done" when the app is not done.

Phone booths died the same way on Main Street. So we revived one: a 1980s street payphone with a receiver, a 12-key keypad and a meter. You don't need a screen, and you don't need to own a laptop.

**The page** is a bank of two phone booths on an old downtown street at dusk: the payphone (green LCD, chrome keys, handset on a hook) in one, the student's app in the other. Until you lift the receiver the booths are dead: signs unlit, street grey. Lift it and they flicker back to life.

## What it does

1. **Lift the receiver** (or press any key). You hear an Indian dial tone, then "Code Booth. Project Answer Box."
2. **Press 8 and say what "done" means:** *"When I press 2 the app repeats the last answer."*
3. The booth reads it back. **Press 1 and the rule is locked**: it becomes a test file that Kiro is not allowed to edit.
4. **Press 3 and Kiro works.** Kiro's own "done" counts for nothing. The booth runs the student's locked rule itself:
   - **Creaking door** = the rule failed ("pressing 2 did nothing"). The failure goes back to Kiro.
   - **Whisper** = a *ghost*: a control a blind user can't find (a button with no name, or something the keyboard can't reach). The **screen-free check** drives the app with keyboard and accessible names only.
   - **Rising chime** = "Rule passed. Works without a screen."
5. **The STD meter** shows time and the real Kiro credits spent. They come straight from Kiro's own usage report over ACP, not an estimate.
6. **Hang up** = the work is saved to the student's own branch and the booth is wiped for the next person.

**Built for real rooms, real voices:**
- **Speech with no internet:** the booth recognises speech on the device (Chrome on-device model, or local Whisper beside the booth), so it works on networks that block cloud speech, like the first network we tested on.
- **One voice at a time:** with TalkBack/VoiceOver, press S and the booth goes quiet while your screen reader reads each line.
- **The booth's own voice** is the maker's, cloned once with ElevenLabs (60 fixed lines). Kiro's answers use the browser voice.
- **Dial in from a keypad phone** (Twilio): same keys, Kiro asks before risky steps on the phone keypad. Inbound only, allow-listed callers, signed requests, per-call caps.

Every key has one job: 1 yes · 2 repeat · 3 next task · 4 slower · 5 where am I · 6 what changed · 7 read code (symbols spoken by name) · 8 speak · 9 stop · 0 help. Every spoken line is 20 words or fewer. Plain mode turns all sounds off.

**Built without a screen, proven without a screen.**

## How we built it with Kiro

| Kiro feature | How we used it | Why it mattered |
|---|---|---|
| **Steering** (4 files) | `product.md`, `voice.md` (every spoken line ≤ 20 words, summary first, never read code unless asked), `a11y.md` (fileMatch on `src/**`), `tech.md` | Every later Kiro run followed the voice and folder rules without being reminded |
| **Spec mode** | `speak-the-rule`: 8 EARS requirements, a design with 4 modules, 10 tasks and 5 correctness properties (P1: an approved rule makes exactly one locked test; P2: a cancelled rule makes none; P4: the gate never says done while a locked test fails) | Kiro then built the rule pipeline task by task: parser, read-back, locked-test writer, gate, approve flow (+27 tests) |
| **Hooks** | `lock-rules` (blocks any write to a file starting `// LOCKED:`), `a11y-on-save` (runs the accessibility tests on save) | The lock is enforced, not just promised |
| **ACP** (`kiro-cli acp`) | The booth *is* an ACP client: `bridge/server.mjs` sends the task, streams Kiro's progress as short spoken lines, and answers Kiro's permission requests | Edits to `src/app.ts` are allowed; anything touching `tests/rules/` is denied and reverted; anything else (commands) is asked on the keypad: 1 allow, 9 deny. The booth never approves a risky step for the student |
| **Kiro's usage data** | `session_usage` credits from ACP drive the STD meter | The meter shows what was really spent |
| **Own MCP server** (`booth-mcp`) | 5 tools: `speakable_summary`, `read_code_range` (symbols spoken by name), `keypad_help`, `parse_spoken_rule`, `screen_free_check`. Registered in `.kiro/settings/mcp.json` | Kiro called `screen_free_check` itself and reported "one ghost: the first button has no accessible name" |
| **Kiro Power** (`power-speakable-kiro/`) | Agent Plugins format: `plugin.json`, `mcp.json` (booth-mcp), steering in `dev.kiro/steering/speakable.md`, a `speak-the-rule` skill | Any Kiro project can become speakable: short answers, locked rules, a screen-free check before "done" |
| **Kiro Crew app** ([code-booth-crew](https://github.com/spacenos-cto/code-booth-crew)) | `app.json`, a `booth-operator` agent, the `speak-the-rule` skill and a keypad page (React, Crew SDK chat launcher) | The same loop inside Crew. Honest status: the manifest passes the documented rules and the UI builds; not yet run inside a Crew install |
| **Property-based tests** | fast-check: credits never go down, time never runs backwards, no spoken line over 20 words, splitting speech never loses a word, any spoken text survives the locked-test round trip, a button passes the ghost check exactly when it has a name | 66 unit and property tests, plus 3 keyboard-only Playwright runs in real Chrome |

**Real live runs (from `docs/kiro-log.md`):**

| Run | Locked rule | What happened | Kiro credits |
|---|---|---|---|
| L1 | "When I press 2 the app repeats the last answer" | The student denied Kiro's edit, so the rule **failed**: "pressing 2 did nothing." Kiro's reply did not count | 1.32 |
| L2 | same | The student allowed it. Kiro added a key-2 listener; the rule **passed** and the screen-free check **passed** | 0.58 |
| L3 | same, from the booth page (`?live`) | Real Kiro through the page; rule **passed**, screen-free **passed**; hang-up saved the branch | 1.08 (shown on the booth meter) |

## Challenges we ran into

1. **Kiro's "locked test" was a placeholder.** Kiro wrote `expect(true).toBe(true)` with the comment "replace body, never the header". A locked rule that always passes checks nothing. We made the locked test embed the rule and run the real check, and added a test proving the same rule fails Kiro's first try and passes the last. This is the whole point of Code Booth: *Kiro's done is not proof.*
2. **A hook with a hole.** The first `lock-rules` hook only blocked edits that *kept* the LOCKED header, so deleting the header slipped through. Fixed and tested.
3. **Windows Smart App Control** blocked rollup's unsigned native binary. Kiro spent a run patching `node_modules` instead of stopping. We switched to `@rollup/wasm-node`, and every later prompt said: "environment failure → stop and report."
4. **Speaking a code agent's output.** The first live run spoke "Read File" ten times. Progress is now one line per kind of step ("Kiro is reading your code."), and commands are named by their first word, never read out in full.

## Accomplishments we're proud of

1. A spoken rule becomes a locked test, and real Kiro had to pass it (run L2), with the student's 1/9 consent on every risky step.
2. The booth passes its own screen-free check in real Chrome, keyboard only: every stop named, all 12 keys reachable.
3. An honest log of every Kiro mistake, with credits per run.

## What we learned

1. **Steering is cheap and it sticks:** 4 short files shaped every later run.
2. **Trust the student's rule, not the agent's report.**
3. **Tell an agent when to stop**, not only what to do.

## What's next

1. **[FILL — only if it happened]** A blind developer's session: the same small task with their usual tools vs Code Booth, timed. We publish every round, including slower ones.
2. A real booth in a blind school or library: one laptop, a USB handset and a numpad.
3. Hindi prompts.
4. Dial-in from any keypad phone.

## Built with

TypeScript · Vite · Bungee/Hind/IBM Plex Mono · ElevenLabs images (street, 1 run) · React (Crew app) · MCP SDK · Web Speech API (on-device) · faster-whisper · ElevenLabs · Twilio Programmable Voice · Cloudflare Tunnel · Web Audio · Vitest · fast-check · Playwright · Node · WebSocket · Kiro (steering, specs, hooks, ACP via `kiro-cli acp`) · GitHub Pages

## Disclosure

1. **No pre-existing code.** Everything was written 2–4 Dec 2026.
2. **Kiro wrote** the steering, the `speak-the-rule` spec, the hooks, and the rule pipeline (`src/rules/*`, `src/voice/readBack.ts`, `tests/rules/*`). Kiro also writes the student's app live through the bridge.
3. **Claude Code wrote** the booth page and design, keypad, voice, sounds, meter, screen-free check, demo driver, bridge, `booth-mcp`, the power, the Crew app, and the fixes listed in `docs/kiro-log.md`.
4. **The demo line** on the public URL replays a scripted Kiro session so judges need no login or credits. Its checks are real and run in your browser. The live line (`?live` + bridge) uses real Kiro.
