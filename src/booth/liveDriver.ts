import type { StructuredRule } from '../rules/types';
import type { BuildResult, Driver, DriverEvents, RemoteReport } from './demoDriver';

/**
 * Live line: talks to the local bridge (bridge/server.mjs), which drives real Kiro
 * over ACP in the student's workspace and runs the locked tests and screen-free check there.
 */
export function createLiveDriver(url = 'ws://127.0.0.1:8787'): Driver {
  let ws: WebSocket | null = null;
  let seq = 0;
  const waiting = new Map<number, { resolve: (d: unknown) => void; reject: (e: Error) => void }>();
  let events: DriverEvents | undefined;

  const connect = (): Promise<WebSocket> => {
    if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws);
    return new Promise((resolve, reject) => {
      const s = new WebSocket(url);
      s.onopen = () => {
        ws = s;
        resolve(s);
      };
      s.onerror = () => reject(new Error('bridge not reachable'));
      s.onclose = () => {
        ws = null;
        for (const w of waiting.values()) w.reject(new Error('bridge closed'));
        waiting.clear();
      };
      s.onmessage = (e) => {
        const msg = JSON.parse(String(e.data));
        if (msg.type === 'progress') return events?.progress(msg.line);
        if (msg.type === 'ask') {
          return events?.ask(msg.question, (allow) => s.send(JSON.stringify({ type: 'answer', askId: msg.askId, allow })));
        }
        const w = waiting.get(msg.id);
        if (!w) return;
        waiting.delete(msg.id);
        if (msg.ok) w.resolve(msg.data);
        else w.reject(new Error(msg.error));
      };
    });
  };

  const call = async <T>(type: string, body: Record<string, unknown> = {}): Promise<T> => {
    const s = await connect();
    const id = ++seq;
    return new Promise<T>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as (d: unknown) => void, reject });
      s.send(JSON.stringify({ id, type, ...body }));
    });
  };

  return {
    mode: 'live',
    project: 'Answer Box',
    async begin() {
      await call('begin');
    },
    async lock(rule: StructuredRule) {
      await call('lock', { text: rule.raw });
    },
    async build(_rules, feedback, ev): Promise<BuildResult> {
      events = ev;
      return call<{ credits: number; report: RemoteReport }>('task', { feedback });
    },
    stop() {
      void call('stop').catch(() => undefined);
    },
    async end() {
      const r = await call<{ line: string }>('end');
      return r.line;
    },
  };
}
