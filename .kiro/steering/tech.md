---
inclusion: always
---

# Code Booth — Tech Stack

## Build
Vite + TypeScript. No UI framework. Vanilla DOM only.

## Speech
Web Speech API for both recognition (`SpeechRecognition`) and synthesis (`SpeechSynthesis`).
No third-party speech libraries.

## Testing
- **Unit and property-based:** Vitest + fast-check.
- **End-to-end and screen-free check:** Playwright, keyboard-only mode, run after every accepted task.

## Kiro bridge
A Node process connects the booth to `kiro-cli acp` over a local WebSocket.
The bridge lives in `bridge/` and must restart cleanly on hang-up.

## Folder layout
```
src/
  booth/       session lifecycle, lift, hang-up (save + wipe)
  keypad/      12-key input handler and key-to-action map
  voice/       speech in/out, queue, plain-mode toggle
  rules/       spoken rule → locked test pipeline
  screenfree/  post-acceptance keyboard-only check runner
  meter/       STD-style credit and time display
bridge/        Node WebSocket bridge to kiro-cli acp
tests/         Vitest unit tests and Playwright e2e specs
```

## Conventions
- Strict TypeScript (`strict: true`). No `any`.
- Each module exports a single named factory function.
- Tests live in `tests/` mirroring the `src/` subfolder they cover.
