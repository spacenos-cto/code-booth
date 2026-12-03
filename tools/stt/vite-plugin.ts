import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import readline from 'node:readline';
import type { Plugin } from 'vite';

/**
 * Dev-server endpoint for the booth's local speech-to-text:
 *   GET  /stt/health  → 200 when tools/stt/.venv exists (run tools/stt/setup.ps1 once)
 *   POST /stt         → body = recorded audio (webm/ogg/wav) → { text }
 * Runs Whisper on this machine: no Google, no internet after the first model download.
 * The published GitHub Pages booth has no /stt and uses the browser's own recogniser.
 */
export function boothStt(root: string): Plugin {
  const py = join(root, 'tools', 'stt', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const script = join(root, 'tools', 'stt', 'worker.py');
  let worker: ChildProcessWithoutNullStreams | null = null;
  let ready: Promise<void> | null = null;
  let seq = 0;
  const waiting = new Map<number, (r: { text?: string; error?: string }) => void>();

  const start = () => {
    if (ready) return ready;
    ready = new Promise<void>((resolve, reject) => {
      worker = spawn(py, [script, process.env.BOOTH_STT_MODEL ?? 'base.en'], { cwd: root, windowsHide: true });
      worker.stderr.on('data', () => undefined); // model download progress and warnings
      worker.on('exit', () => {
        worker = null;
        ready = null;
        for (const w of waiting.values()) w({ error: 'speech-to-text stopped' });
        waiting.clear();
      });
      readline.createInterface({ input: worker.stdout }).on('line', (line) => {
        let msg: { ready?: boolean; id?: number; text?: string; error?: string };
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (msg.ready) return resolve();
        if (msg.id !== undefined) {
          waiting.get(msg.id)?.(msg);
          waiting.delete(msg.id);
        }
      });
      setTimeout(() => reject(new Error('speech-to-text did not start')), 120_000);
    });
    return ready;
  };

  return {
    name: 'booth-stt',
    configureServer(server) {
      server.middlewares.use('/stt', async (req, res) => {
        if (!existsSync(py)) {
          res.statusCode = 404;
          return res.end('local speech-to-text not set up (run tools/stt/setup.ps1)');
        }
        if (req.method === 'GET') {
          void start().catch(() => undefined); // warm the model while the student lifts the receiver
          res.statusCode = 200;
          return res.end('ok');
        }
        if (req.method !== 'POST') {
          res.statusCode = 405;
          return res.end();
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const c of req) {
          size += (c as Buffer).length;
          if (size > 5_000_000) {
            res.statusCode = 413;
            return res.end();
          }
          chunks.push(c as Buffer);
        }
        const dir = mkdtempSync(join(tmpdir(), 'booth-stt-'));
        const file = join(dir, 'speech.audio');
        writeFileSync(file, Buffer.concat(chunks));
        try {
          await start();
          const id = ++seq;
          const out = await new Promise<{ text?: string; error?: string }>((resolve) => {
            waiting.set(id, resolve);
            worker!.stdin.write(JSON.stringify({ id, path: file }) + '\n');
            setTimeout(() => resolve({ error: 'timeout' }), 60_000);
          });
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(out));
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (e as Error).message }));
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      });
    },
  };
}
