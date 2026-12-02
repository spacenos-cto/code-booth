// Minimal Agent Client Protocol (ACP) client: JSON-RPC 2.0 over the stdio of `kiro-cli acp`.
// The booth is the ACP client; Kiro is the agent. No dependencies.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

export class AcpClient {
  /**
   * @param {string} command path to kiro-cli
   * @param {string[]} args e.g. ['acp']
   * @param {string} cwd the student's workspace
   * @param {(line: string) => void} [log]
   */
  constructor(command, args, cwd, log = () => {}) {
    this.log = log;
    this.nextId = 1;
    /** @type {Map<number, {resolve: Function, reject: Function}>} */
    this.pending = new Map();
    /** @type {(method: string, params: any) => void} */
    this.onNotification = () => {};
    /** @type {(method: string, params: any) => Promise<any>} */
    this.onRequest = async () => ({});
    this.proc = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.proc.stderr.on('data', (d) => log(`[kiro stderr] ${String(d).trim()}`));
    this.proc.on('exit', (code) => {
      log(`[kiro] exited ${code}`);
      for (const p of this.pending.values()) p.reject(new Error('kiro-cli exited'));
      this.pending.clear();
    });
    readline.createInterface({ input: this.proc.stdout }).on('line', (line) => this.#receive(line));
  }

  #send(msg) {
    this.proc.stdin.write(JSON.stringify(msg) + '\n');
  }

  async #receive(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return this.log(`[kiro non-json] ${line.slice(0, 200)}`);
    }
    if (msg.id !== undefined && msg.method === undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      return msg.error ? p.reject(new Error(msg.error.message ?? 'ACP error')) : p.resolve(msg.result);
    }
    if (msg.method && msg.id !== undefined) {
      try {
        this.#send({ jsonrpc: '2.0', id: msg.id, result: await this.onRequest(msg.method, msg.params) });
      } catch (e) {
        this.#send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(e?.message ?? e) } });
      }
      return;
    }
    if (msg.method) this.onNotification(msg.method, msg.params);
  }

  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.#send({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method, params) {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  close() {
    this.proc.kill();
  }
}
