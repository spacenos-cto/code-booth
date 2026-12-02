---
name: speak-the-rule
description: Turn a developer's spoken "done" rule into a locked test before writing code, then only call the task done when that test passes.
---
# Speak the rule

1. Ask: "Say what done means, in one sentence."
2. Parse it with `booth-mcp.parse_spoken_rule`. If it is unclear, say "I did not understand that rule" and ask again.
3. Read the rule back. Wait for an explicit yes.
4. Lock it: `npx vite-node scripts/lock-rule.ts "<rule>"` writes `tests/rules/<id>.test.ts` (first line `// LOCKED:`). Never edit that file afterwards.
5. Write the code. Run `npx vitest run tests/rules`.
6. Run `booth-mcp.screen_free_check` on the UI markup.
7. Only when both pass, say: "Rule passed. Works without a screen."
