// src/rules/approveRule.ts
// Integration module: chains ruleParser → readBack → lockedTestWriter.
//
// Key 1 → approve (write locked test + append EARS line to requirements.md).
// Key 8 → discard and re-prompt (no file written).
// Key 9 → cancel (no file written, announces cancellation).
// Parse failure → speaks error message, returns without writing.

import { createRuleParser } from './ruleParser.js';
import type { FileSystem } from './lockedTestWriter.js';
import { createLockedTestWriter } from './lockedTestWriter.js';
import type { SpeechSynthesisAdapter, KeypadAdapter } from '../voice/readBack.js';
import { createReadBack } from '../voice/readBack.js';

// ---------------------------------------------------------------------------
// RequirementsAppender — injected interface for appending EARS lines
// ---------------------------------------------------------------------------

export interface RequirementsAppender {
  append(path: string, line: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Deps interface (all injected; no real I/O in tests)
// ---------------------------------------------------------------------------

export interface ApproveRuleDeps {
  synth: SpeechSynthesisAdapter;
  keypad: KeypadAdapter;
  fs: FileSystem;
  requirements: RequirementsAppender;
  /** Path to the requirements file. Defaults to 'requirements.md'. */
  requirementsPath?: string;
  /** Task id passed to the parser for id generation. */
  taskId?: string;
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

export type ApproveRuleOutcome =
  | { status: 'approved'; ruleId: string }
  | { status: 'cancelled' }
  | { status: 'discarded' }
  | { status: 'parse-failed'; reason: string };

// ---------------------------------------------------------------------------
// EARS line builder (pure, exported for testing)
// ---------------------------------------------------------------------------

export function buildEarsLine(raw: string): string {
  // EARS (Easy Approach to Requirements Syntax):
  // "WHEN <trigger> THE SYSTEM SHALL <expected>."
  return `WHEN ${raw.trim()} THE SYSTEM SHALL fulfil this rule.`;
}

// ---------------------------------------------------------------------------
// approveRule
// ---------------------------------------------------------------------------

export async function approveRule(
  spokenText: string,
  deps: ApproveRuleDeps,
): Promise<ApproveRuleOutcome> {
  const {
    synth,
    keypad,
    fs,
    requirements,
    requirementsPath = 'requirements.md',
    taskId = 'unknown',
  } = deps;

  const parser = createRuleParser();
  const parseResult = parser.parse(spokenText, taskId);

  if (!parseResult.ok) {
    await synth.speak('I did not understand that rule');
    return { status: 'parse-failed', reason: parseResult.reason };
  }

  const { rule } = parseResult;
  const readBack = createReadBack(synth, keypad);

  // Derive a concise read-back line (≤ 20 words).
  const triggerStr =
    rule.trigger.kind === 'key'
      ? `press ${rule.trigger.key}`
      : `say ${rule.trigger.text}`;
  const expectedStr =
    rule.expected.kind === 'spoken'
      ? rule.expected.text
      : rule.expected.selector;

  const readBackLine = `Rule: ${triggerStr} → ${expectedStr}`;

  const key = await readBack.present(readBackLine);

  if (key === 9) {
    await synth.speak('Rule cancelled');
    return { status: 'cancelled' };
  }

  if (key === 8) {
    return { status: 'discarded' };
  }

  // key === 1 → approve
  const writer = createLockedTestWriter(fs);
  await writer.write(rule);

  // Append EARS requirement line.
  const earsLine = buildEarsLine(rule.raw);
  await requirements.append(requirementsPath, earsLine);

  return { status: 'approved', ruleId: rule.id };
}
