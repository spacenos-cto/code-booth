# Code Booth

**India's dead STD/PCO phone booth, revived as a voice coding booth for blind developers.**
Lift the receiver, say what "done" means, and Kiro builds it. Built for Kiroween 2026 (Resurrection).

**Try it live (no login):** https://spacenos-cto.github.io/code-booth/

> **Speak the rule. The rule decides.**
> Your spoken rule becomes a locked test that Kiro can't edit. Kiro's code counts only if it passes.
> Then the booth checks the app with keyboard and voice only. Built without a screen, proven without a screen.

## Try it

```bash
git clone https://github.com/spacenos-cto/code-booth
cd code-booth
npm install
npm run dev
# optional, for speech with no internet: powershell -File tools/stt/setup.ps1 (local Whisper)
```

Open the page, press any key (or "Lift receiver"), then:

| Key | Does |
|---|---|
| 8 | Speak your rule, e.g. "When I press 2 the app repeats the last answer" (or type it) |
| 1 | Lock the rule as a test |
| 3 | Kiro starts work; the booth checks the rule, then runs the screen-free check |
| 2 / 4 / 5 / 6 / 7 | Repeat · slower · where am I · what changed · read code |
| 9 / 0 / Esc | Stop · help · hang up (save + wipe) |

Sounds: rising chime = passed · creaking door = a rule test failed · whisper = a "ghost" control with no name · crackle = Kiro working. Plain mode turns all sounds off.

**Demo line:** the live page replays a scripted Kiro session (3 tries: rule fails → ghost found → passes) so you can try it with no login or credits. The checks themselves are real: they run against the real built app in your browser.

## Tests

```bash
npm test        # Vitest + fast-check property tests
npm run typecheck
npm run e2e       # keyboard-only run in real Chrome: every stop named, full rule loop
```

## How Kiro was used

**Live line (real Kiro):** clone the repo again as `../booth-workspace` and run `npm ci` there, then `node bridge/server.mjs --workspace ../booth-workspace` and open the booth with `?live`. The bridge drives `kiro-cli acp`, locks rules as test files on a new branch, runs the checks itself, and asks the student before any risky step.

**Own MCP server:** `booth-mcp/` (5 tools; `npm run build:mcp`). **Kiro Power:** `power-speakable-kiro/` (Powers panel → Add Custom Power → Import from folder). **Kiro Crew app:** https://github.com/spacenos-cto/code-booth-crew

**Phone line:** call the booth from any keypad phone (Twilio, inbound only, allow-listed callers, signed requests). See [docs/PHONE_SETUP.md](docs/PHONE_SETUP.md).

Everything Kiro made is in [`.kiro/`](.kiro): steering (product, voice, accessibility, tech), the `speak-the-rule` spec (EARS requirements, design, tasks), and hooks (`lock-rules`, `a11y-on-save`). Full write-up: [docs/WRITEUP.md](docs/WRITEUP.md). Every Kiro mistake and its credits: [docs/kiro-log.md](docs/kiro-log.md).

## Licence

MIT
