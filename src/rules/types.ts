// src/rules/types.ts
// Shared types and error classes for the speak-the-rule pipeline.
// No runtime logic — types and error classes only.

export type Trigger =
  | { kind: 'key'; key: number }       // e.g. "press 2"
  | { kind: 'phrase'; text: string };  // e.g. "say repeat"

export type ExpectedResult =
  | { kind: 'spoken'; text: string }       // e.g. "repeats the last answer"
  | { kind: 'visible'; selector: string }; // e.g. "shows the score"

export type StructuredRule = {
  id: string;        // generated: "STR-<taskId>-<seq>"
  raw: string;       // original spoken text, verbatim
  trigger: Trigger;
  expected: ExpectedResult;
};

export type ParseFailure = { ok: false; reason: string };

export type ParseResult =
  | { ok: true; rule: StructuredRule }
  | ParseFailure;

export type GateResult =
  | { done: true; failingTests: [] }
  | { done: false; failingTests: string[] };

export class LockedFileExistsError extends Error {
  readonly path: string;
  constructor(path: string) {
    super(`Locked file already exists: ${path}`);
    this.name = 'LockedFileExistsError';
    this.path = path;
  }
}

export class LineTooLongError extends Error {
  readonly wordCount: number;
  constructor(wordCount: number) {
    super(`Line exceeds 20-word cap: ${wordCount} words`);
    this.name = 'LineTooLongError';
    this.wordCount = wordCount;
  }
}
