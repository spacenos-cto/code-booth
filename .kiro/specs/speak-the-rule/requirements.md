# Speak-the-Rule — Requirements

Feature: a student speaks a "done" rule; the booth locks it as a Vitest test; a task is done only when every locked rule test passes.

---

## REQ-STR-01 — Rule capture
WHEN the student speaks a done rule for the current task,
THE SYSTEM SHALL parse the spoken text into a structured rule containing a trigger (key or phrase) and an expected result (spoken or visible).

## REQ-STR-02 — Read-back confirmation
WHEN a rule has been successfully parsed,
THE SYSTEM SHALL read the rule back to the student in one sentence of 20 words or fewer and wait for keypad input before proceeding.

## REQ-STR-03 — Rule approval flow
WHEN the student presses key 1 after a read-back,
THE SYSTEM SHALL approve the rule, append an EARS requirement to the feature's requirements.md, and create exactly one locked Vitest test file under tests/rules/.

## REQ-STR-04 — Rule change flow
WHEN the student presses key 8 after a read-back,
THE SYSTEM SHALL discard the parsed rule, prompt the student to speak the rule again, and produce no test file.

## REQ-STR-05 — Rule cancel flow
WHEN the student presses key 9 after a read-back,
THE SYSTEM SHALL cancel rule entry, announce "Rule cancelled", and produce no test file.

## REQ-STR-06 — Unparseable rule handling
IF the spoken text cannot be mapped to a trigger and an expected result,
THE SYSTEM SHALL read back "I did not understand that rule" and re-enter the speak-rule prompt without creating a test or requirement.

## REQ-STR-07 — Locked test protection
WHILE a locked test file exists under tests/rules/,
THE SYSTEM SHALL prevent any later task, automated step, or Kiro suggestion from modifying or deleting that file, enforcing protection via a pre-commit or pre-write hook.

## REQ-STR-08 — Task completion gate
WHEN Kiro or any automated step reports a task as done,
THE SYSTEM SHALL verify that every locked Vitest test for that task passes and SHALL NOT mark the task complete if any locked test fails or is absent.
