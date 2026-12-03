# Kiro log: what Kiro did, what it got wrong, how we fixed it

Honest record for the write-up. Credits are from the Kiro usage page (Free plan, 50/month).

| # | Date | Kiro run | Result | What went wrong | Fix |
|---|---|---|---|---|---|
| 1 | 2 Dec | Steering: 4 files (product, voice, a11y, tech) | Done | `a11y.md` used `inclusion: fileMatch "pattern"` on one line, so the file would never load. Also 3 wrong facts (judges "assess through the booth"; "speak numbers as digits"; hang-up didn't say where work is saved) | Fixed by hand: `fileMatchPattern:` line; facts corrected |
| 2 | 2 Dec | Spec mode: `speak-the-rule` (8 EARS requirements, design, 10 tasks, 5 correctness properties) | Done | — | — |
| 3 | 2 Dec | Hooks: `lock-rules`, `a11y-on-save` | Done | `lock-rules` only blocked an edit whose *new* text kept the LOCKED header, so an edit that deleted the header slipped through. Used `/dev/stdin` (fails on Windows). Wrote CLI-agent hooks only | Fixed: block any write to an already-locked file; portable stdin; tested (locked → exit 2, new file → 0). Added IDE `.kiro.hook` versions |
| — | 2 Dec | Runs 1–3 total | **2.21 credits** | | |
| 4 | 2 Dec | Tasks STR-01..07 | Only STR-01 + part of STR-02 | Windows Smart App Control blocked rollup's unsigned native binary. Kiro spent the run patching `node_modules/rollup` instead of stopping, then got throttled | Reverted Kiro's node_modules edits; switched to `@rollup/wasm-node` via npm `overrides`. Next prompt said: "environment failure → stop and report" |
| — | 2 Dec | Run 4 | **≈5.8 credits** (8 used total) | | |
| 5 | 2 Dec | Tasks STR-02..07 (parser phrases, readBack, lockedTestWriter, ruleGate, approveRule) | Done: 27 new tests, all pass | **The locked test was a placeholder: `expect(true).toBe(true)` with a comment "replace body, never the header".** A locked rule that always passes checks nothing, and "replace the body" contradicts "locked" | `renderLockedTest` now embeds the rule as JSON and runs the real `checkRule` against the student's app. New test proves the same locked rule fails Kiro's try 1 and passes try 3 |

## Takeaways (for the write-up)

1. **Steering was cheap and stuck:** every later run followed the 20-word voice rule and the folder layout without being reminded.
2. **Kiro's "done" is not proof:** its own tests passed while the locked rule checked nothing. That is exactly why Code Booth only trusts the student's locked rule.
3. **Tell Kiro when to stop:** one prompt line ("environment failure → stop and report") would have saved most of run 4.

## Live line (real Kiro over ACP, 2 Dec)

| Run | Student's locked rule | Kiro | Booth's own check | Kiro credits (from ACP `session_usage`) |
|---|---|---|---|---|
| L1 | "When I press 2 the app repeats the last answer" | Read the code, tried to edit `src/app.ts`; test student **denied** the edit | Rule **failed**: "pressing 2 did nothing." Kiro's reply did not count | 1.32 |
| L2 | same | Asked to run 2 list-files commands (student allowed), edited `src/app.ts`: keydown listener, key 2 repeats last line | Rule **passed**, screen-free **passed** | 0.58 |

Kiro's permission requests carry `_meta.kiro.consent.resource` (the file) and `_meta.kiro.command` (the shell command), which the bridge uses to auto-allow edits to `src/app.ts` only, deny anything in `tests/rules/`, and ask the student (key 1 / 9) for everything else.
| L3 | same, typed on the booth page (`?live`, headless Chrome) | Booth page → bridge → Kiro over ACP; Kiro read, then edited `src/app.ts` | Rule **passed**, screen-free **passed**; hang-up saved the branch and wiped the booth | 1.08 (meter showed it live) |

## Own MCP server and power (2 Dec)

| What | Result | Credits |
|---|---|---|
| `booth-mcp` registered in `.kiro/settings/mcp.json`; asked Kiro to run `screen_free_check` on `<button><svg aria-hidden="true"></svg></button><button>Ask</button>` | Kiro called `@booth-mcp/screen_free_check` and answered: "One ghost: the first button has no accessible name" | ≈0.3 |
| P1 | Phone line test: signed fake Twilio requests, rule spoken as speech result | Kiro asked twice to read files (now auto-allowed: reading is never risky) | Rule **passed**, screen-free **passed**; forged request 403, stranger rejected | 2.30 |

## First real user (the maker, 3 Dec)

| What they did | What broke | Fix |
|---|---|---|
| Phone call: said "deploy" as the rule | Nothing told them a rule is *which key + what happens* | Booth gives an example before listening, says "I heard: …" on failure; key 7 = sample rule |
| Web booth in the Claude app's browser pane | Pane blocks the mic; booth silently used the sample rule | Booth asks for the mic on lift and says exactly why it can't hear |
| Web booth in Chrome | Network blocks Google, so cloud speech failed | On-device speech (Chrome model) + local Whisper on the booth machine |
| TalkBack on | Booth voice and TalkBack read every line twice | Screen-reader mode (S): one voice at a time |
| Rule "when I press 1, it repeats the previous answer" | Demo Kiro only ever wired key 2 → failed 3 times | Demo builds for the rule's own key; test added |
