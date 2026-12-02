/**
 * booth-mcp: Code Booth's own MCP server. Gives any Kiro session the booth's speech-first tools,
 * so a blind developer gets short, speakable answers and a screen-free check from inside Kiro.
 *
 * Build:  npm run build:mcp   → booth-mcp/dist/server.mjs (committed)
 * Run:    node booth-mcp/dist/server.mjs   (stdio)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { JSDOM } from 'jsdom';
import { z } from 'zod';
import { splitToLines, MAX_WORDS } from '../src/voice/speaker';
import { speakCode } from '../src/booth/session';
import { helpLines } from '../src/keypad/keymap';
import { createRuleParser } from '../src/rules/ruleParser';
import { describeRule } from '../src/booth/builtApp';

const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });

const server = new McpServer({ name: 'booth-mcp', version: '0.1.0' });

server.tool(
  'speakable_summary',
  `Turn any text into speakable lines: one sentence each, never more than ${MAX_WORDS} words. Use before answering a blind developer.`,
  { text: z.string(), maxLines: z.number().int().min(1).max(20).optional() },
  async ({ text: t, maxLines }) => {
    const lines = splitToLines(t);
    const shown = lines.slice(0, maxLines ?? 3);
    const more = lines.length - shown.length;
    return text([...shown, more > 0 ? `${more} more lines. Ask to hear them.` : ''].filter(Boolean).join('\n'));
  },
);

server.tool(
  'read_code_range',
  'Read lines of a file as speech: numbered, symbols spoken by name (open paren, semicolon), one line per row.',
  { file: z.string(), start: z.number().int().min(1), end: z.number().int().min(1) },
  async ({ file, start, end }) => {
    const all = readFileSync(resolve(process.cwd(), file), 'utf8').split(/\r?\n/);
    const last = Math.min(end, all.length, start + 29);
    const out: string[] = [];
    for (let i = start; i <= last; i++) {
      const raw = all[i - 1];
      const indent = Math.floor((raw.length - raw.trimStart().length) / 2);
      out.push(`Line ${i}${indent ? `, indent ${indent}` : ''}: ${speakCode(raw) || 'blank'}`);
    }
    return text(out.join('\n'));
  },
);

server.tool('keypad_help', 'The Code Booth 12-key map, one key per line.', {}, async () => text(helpLines().join('\n')));

server.tool(
  'parse_spoken_rule',
  'Parse a spoken "done" rule (e.g. "when I press 2 the app repeats the last answer") into a structured rule and a read-back line. Returns an error line if the rule is unclear.',
  { rule: z.string() },
  async ({ rule }) => {
    const r = createRuleParser().parse(rule, 'mcp');
    return text(r.ok ? `${describeRule(r.rule)}\n${JSON.stringify(r.rule)}` : `I did not understand that rule. ${r.reason}`);
  },
);

server.tool(
  'screen_free_check',
  'Check HTML the way a blind user meets it: every control must have an accessible name and be keyboard reachable. Lists each "ghost".',
  { html: z.string() },
  async ({ html }) => {
    const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
    const g = globalThis as Record<string, unknown>;
    // screenFreeCheck uses DOM globals; give it this document's window for the call.
    const prev = { HTMLInputElement: g.HTMLInputElement };
    g.HTMLInputElement = dom.window.HTMLInputElement;
    try {
      const { screenFreeCheck } = await import('../src/screenfree/screenFreeCheck');
      const r = screenFreeCheck(dom.window.document.body);
      return text(
        r.passed
          ? `Ghost cleared. ${r.controls} controls, all named and reachable.`
          : [`${r.ghosts.length} ghost${r.ghosts.length === 1 ? '' : 's'}:`, ...r.ghosts.map((x) => `- ${x.what}: ${x.element?.outerHTML.slice(0, 80) ?? ''}`)].join('\n'),
      );
    } finally {
      g.HTMLInputElement = prev.HTMLInputElement;
    }
  },
);

await server.connect(new StdioServerTransport());
