// src/rules/lockedTestWriter.ts
// Accepts an approved StructuredRule and writes exactly one Vitest test file.
// Writes atomically via tmp → rename. Throws LockedFileExistsError on collision.

import type { StructuredRule } from './types.js';
import { LockedFileExistsError } from './types.js';

// ---------------------------------------------------------------------------
// FileSystem interface (injected; keeps the writer testable without real I/O)
// ---------------------------------------------------------------------------

export interface FileSystem {
  exists(path: string): Promise<boolean>;
  writeFile(path: string, content: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// LockedTestWriter interface
// ---------------------------------------------------------------------------

export interface LockedTestWriter {
  write(rule: StructuredRule): Promise<void>;
}

// ---------------------------------------------------------------------------
// Pure render function (exported for independent unit testing)
// ---------------------------------------------------------------------------

export function renderLockedTest(rule: StructuredRule, appModule = '../../src/app'): string {
  // The rule travels as JSON, so any spoken text is safely escaped.
  // The body is a real check, not a placeholder: it mounts the student's app and
  // runs the same trigger and expectation the booth runs live (checkRule).
  const json = JSON.stringify(rule);
  return [
    `// LOCKED: spoken rule ${rule.id} - do not edit`,
    `import { describe, it, expect } from 'vitest';`,
    `import { checkRule, mountApp } from '../../src/booth/builtApp';`,
    `import type { StructuredRule } from '../../src/rules/types';`,
    `import app from ${JSON.stringify(appModule)};`,
    ``,
    `const rule: StructuredRule = ${json};`,
    ``,
    `describe(${JSON.stringify(`spoken rule ${rule.id}`)}, () => {`,
    `  it(${JSON.stringify(rule.raw)}, () => {`,
    `    const mounted = mountApp(document.createElement('div'), app);`,
    `    const outcome = checkRule(rule, mounted);`,
    `    expect(outcome.passed, outcome.reason).toBe(true);`,
    `  });`,
    `});`,
    ``,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createLockedTestWriter(fs: FileSystem): LockedTestWriter {
  async function write(rule: StructuredRule): Promise<void> {
    const target = `tests/rules/${rule.id}.test.ts`;
    const tmp = `${target}.tmp`;

    if (await fs.exists(target)) {
      throw new LockedFileExistsError(target);
    }

    const content = renderLockedTest(rule);

    // Atomic write: write to .tmp first, then rename.
    await fs.writeFile(tmp, content);
    await fs.rename(tmp, target);
  }

  return { write };
}
