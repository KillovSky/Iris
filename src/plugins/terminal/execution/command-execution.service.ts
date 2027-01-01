// Serviço de execução de comandos do terminal web.

import { spawn }                  from 'node:child_process';
import { createContext, Script, type Context } from 'node:vm';
import { platform }               from 'node:os';
import { existsSync }             from 'node:fs';
import type { ChildProcess }      from 'node:child_process';
import type { IEventBus }         from '../../../contracts/event-bus.js';
import type { IShell }            from '../../shell/index.js';
import type {
  TerminalCommandRequest,
  TerminalExecEvent,
  TerminalSession,
} from '../contracts.js';
import { stringify } from '../../../utils/stringify.js';

// Tipos

export type ExecMode = 'shell' | 'node' | 'repl';

export interface ExecPayload extends TerminalCommandRequest {
  readonly mode?:    ExecMode;
  readonly replBin?: string;
}

export interface ExecChunk {
  readonly type:      'out' | 'err' | 'prompt' | 'exit';
  readonly data:      string;
  readonly exitCode?: number;
  readonly pid?:      number;
  readonly mode:      ExecMode;
}

export interface ExecResult {
  readonly ok:         boolean;
  readonly stdout:     string;
  readonly stderr:     string;
  readonly exitCode:   number;
  readonly mode:       ExecMode;
  readonly shellInfo?: string;
  readonly pid?:       number;
}

export type ChunkCallback = (chunk: ExecChunk) => void;

// Detecção de shell

function detectShell(): { bin: string; flag: string; label: string } {
  if (platform() === 'win32') {
    const gitBash = [
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    ].find(p => existsSync(p));
    if (gitBash != null) return { bin: gitBash, flag: '-c', label: 'git-bash' };
    const pwsh = [
      'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
      (process.env['ProgramFiles'] ?? '') + '\\PowerShell\\7\\pwsh.exe',
    ].find(p => existsSync(p));
    if (pwsh != null) return { bin: pwsh, flag: '-Command', label: 'pwsh' };
    return { bin: 'cmd.exe', flag: '/c', label: 'cmd' };
  }
  if (existsSync('/bin/bash')) return { bin: '/bin/bash', flag: '-c', label: 'bash' };
  // Pelo PATH: o Termux não tem /bin/sh.
  return { bin: 'sh', flag: '-c', label: 'sh' };
}

const SHELL = detectShell();
const INTERACTIVE_PROMPT_RE = /[?:>]\s*$|^\s*\[.*[YyNn]\/.*\]\s*$|\$\s*$/m;
const BLOCKED_REPL = new Set(['rm','del','format','mkfs','dd','sudo','su','shutdown','reboot','poweroff','halt']);

// Processo ativo

interface ActiveProcess {
  readonly child:   ChildProcess;
  readonly mode:    ExecMode;
  readonly session: TerminalSession;
  onChunk?:         ChunkCallback;
}

// Serviço

export class CommandExecutionService {
  readonly #shell:   IShell;
  readonly #bus:     IEventBus;
  readonly #timeout: number;
  readonly #nodeCtx: Context;
  readonly #active   = new Map<number, ActiveProcess>();

  /** `node` e `repl` não passam pela política do shell; o modo ponte os recusa. */
  readonly #shellOnly: boolean;

  constructor(shell: IShell, bus: IEventBus, defaultTimeoutMs: number, shellOnly = false) {
    this.#shellOnly = shellOnly;
    this.#shell   = shell;
    this.#bus     = bus;
    this.#timeout = defaultTimeoutMs;
    this.#nodeCtx = createContext({
      console, process, Buffer, JSON, Math, Date,
      setTimeout, clearTimeout, setInterval, clearInterval,
      Promise, Error, Map, Set, WeakMap, WeakSet,
      parseInt, parseFloat, isNaN, isFinite,
      encodeURIComponent, decodeURIComponent,
    });
  }

  async execute(request: ExecPayload, session: TerminalSession, onChunk?: ChunkCallback): Promise<ExecResult> {
    if (!session.capabilities.includes('exec_shell')) {
      const msg = 'Missing capability: exec_shell';
      onChunk?.({ type: 'err', data: msg + '\n', mode: request.mode ?? 'shell' });
      onChunk?.({ type: 'exit', data: '', exitCode: -1, mode: request.mode ?? 'shell' });
      return this.#fail(msg, request.mode ?? 'shell');
    }
    const mode    = request.mode ?? 'shell';
    if (this.#shellOnly && mode !== 'shell') {
      const msg = `Modo "${mode}" desativado no modo ponte.`;
      onChunk?.({ type: 'err', data: msg + '\n', mode });
      onChunk?.({ type: 'exit', data: '', exitCode: -1, mode });
      return this.#fail(msg, mode);
    }
    const timeout = request.timeoutMs ?? this.#timeout;
    const t0      = Date.now();
    let result: ExecResult;
    switch (mode) {
      case 'node': result = await this.#runNode(request.command, timeout, onChunk); break;
      case 'repl': result = await this.#runRepl(request.command, request.replBin ?? 'python3', request.cwd, timeout, session, onChunk); break;
      default:     result = await this.#runShell(request.command, request.cwd, timeout, session, onChunk);
    }
    const ev: TerminalExecEvent = {
      type: 'terminal:exec', timestamp: Date.now(),
      command: request.command, ok: result.ok,
      durationMs: Date.now() - t0, subject: session.subject,
    };
    await this.#bus.emit<TerminalExecEvent>(ev);
    return result;
  }

  sendInput(pid: number, data: string): boolean {
    const active = this.#active.get(pid);
    if (active?.child.stdin?.writable == null) return false;
    try { active.child.stdin.write(data, 'utf8'); return true; } catch { return false; }
  }

  killProcess(pid: number): boolean {
    const active = this.#active.get(pid);
    if (active == null) return false;
    try {
      active.child.kill('SIGTERM');
      setTimeout(() => { if (this.#active.has(pid)) active.child.kill('SIGKILL'); }, 2000);
      return true;
    } catch { return false; }
  }

  async #runShell(cmd: string, cwd: string | undefined, timeoutMs: number, session: TerminalSession, onChunk?: ChunkCallback): Promise<ExecResult> {
    if (!this.#shell.isAllowed(cmd)) {
      const msg = 'Comando bloqueado pela política de segurança.';
      onChunk?.({ type: 'err', data: msg + '\n', mode: 'shell' });
      onChunk?.({ type: 'exit', data: '', exitCode: -1, mode: 'shell' });
      return this.#fail(msg, 'shell');
    }
    if (onChunk == null) {
      const opts: { cwd?: string; timeoutMs: number } = { timeoutMs };
      if (cwd != null) opts.cwd = cwd;
      const r = await this.#shell.exec(cmd, opts);
      return { ok: r.success, stdout: r.stdout, stderr: r.stderr, exitCode: r.exitCode, mode: 'shell', shellInfo: SHELL.label };
    }
    return this.#spawnStreaming({ bin: SHELL.bin, args: [SHELL.flag, cmd], ...(cwd !== undefined ? { cwd } : {}), timeoutMs, mode: 'shell', session, onChunk, shellInfo: SHELL.label });
  }

  async #runNode(code: string, timeoutMs: number, onChunk?: ChunkCallback): Promise<ExecResult> {
    const lines: string[] = [];
    const emit = (type: 'out' | 'err', text: string): void => {
      lines.push(text);
      onChunk?.({ type, data: text + '\n', mode: 'node' });
    };
    const patchedConsole = {
      log:   (...a: unknown[]) => { emit('out', a.map(v => typeof v === 'object' ? JSON.stringify(v, null, 2) : stringify(v)).join(' ')); },
      info:  (...a: unknown[]) => { emit('out', '[INFO] ' + a.map(String).join(' ')); },
      warn:  (...a: unknown[]) => { emit('out', '[WARN] ' + a.map(String).join(' ')); },
      error: (...a: unknown[]) => { emit('err', '[ERR]  ' + a.map(String).join(' ')); },
      dir:   (v: unknown)      => { emit('out', JSON.stringify(v, null, 2)); },
      table: (v: unknown)      => { emit('out', JSON.stringify(v, null, 2)); },
    };
    (this.#nodeCtx as Record<string, unknown>)['console'] = patchedConsole;
    try {
      // Script sem timeout no construtor (Node >=22 não suporta) - timeout via Promise.race
      const script = new Script(code, { filename: '<iris-node>' });
      let value: unknown = script.runInContext(this.#nodeCtx);
      if (value instanceof Promise) {
        value = await Promise.race([
          value,
          new Promise<never>((_, reject) => setTimeout(() => { reject(new Error(`Promise timeout após ${timeoutMs}ms`)); }, timeoutMs)),
        ]);
      }
      if (value !== undefined && value !== null) {
        // eslint-disable-next-line @typescript-eslint/no-base-to-string
        const out = typeof value === 'object' ? JSON.stringify(value, null, 2) : value.toString();
        emit('out', out);
      }
      onChunk?.({ type: 'exit', data: '', exitCode: 0, mode: 'node' });
      return { ok: true, stdout: lines.join('\n'), stderr: '', exitCode: 0, mode: 'node' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onChunk?.({ type: 'err', data: msg + '\n', mode: 'node' });
      onChunk?.({ type: 'exit', data: '', exitCode: 1, mode: 'node' });
      return { ok: false, stdout: lines.join('\n'), stderr: msg, exitCode: 1, mode: 'node' };
    }
  }

  async #runRepl(code: string, bin: string, cwd: string | undefined, timeoutMs: number, session: TerminalSession, onChunk?: ChunkCallback): Promise<ExecResult> {
    const binBase = bin.toLowerCase().split(/[/\\]/).pop() ?? bin;
    if (BLOCKED_REPL.has(binBase)) {
      const msg = `Executável bloqueado: ${bin}`;
      onChunk?.({ type: 'err', data: msg + '\n', mode: 'repl' });
      onChunk?.({ type: 'exit', data: '', exitCode: -1, mode: 'repl' });
      return this.#fail(msg, 'repl');
    }
    return this.#spawnStreaming({ bin, args: ['-c', code], ...(cwd !== undefined ? { cwd } : {}), timeoutMs, mode: 'repl', session, ...(onChunk !== undefined ? { onChunk } : {}) });
  }

  #spawnStreaming(opts: {
    bin:        string;
    args:       string[];
    cwd?:       string;
    timeoutMs:  number;
    mode:       ExecMode;
    session:    TerminalSession;
    onChunk?:   ChunkCallback;
    shellInfo?: string;
  }): Promise<ExecResult> {
    const { bin, args, cwd, timeoutMs, mode, session, onChunk, shellInfo } = opts;
    return new Promise(resolve => {
      const outParts: string[] = [];
      const errParts: string[] = [];
      let done = false;

      const child = spawn(bin, args, {
        cwd: cwd ?? process.cwd(),
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, TERM: 'xterm-256color', PYTHONDONTWRITEBYTECODE: '1', PYTHONUNBUFFERED: '1' },
      });

      if (child.pid !== undefined) {
        this.#active.set(child.pid, { child, mode, session, ...(onChunk !== undefined ? { onChunk } : {}) });
      }

      const pid = child.pid;

      child.stdout.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        outParts.push(text);
        const trimmed  = text.trimEnd();
        const isPrompt = !text.endsWith('\n') && INTERACTIVE_PROMPT_RE.test(trimmed);
        onChunk?.({ type: isPrompt ? 'prompt' : 'out', data: text, ...(pid !== undefined ? { pid } : {}), mode });
      });

      child.stderr.on('data', (data: Buffer) => {
        const text = data.toString('utf8');
        errParts.push(text);
        const trimmed  = text.trimEnd();
        const isPrompt = !text.endsWith('\n') && INTERACTIVE_PROMPT_RE.test(trimmed);
        onChunk?.({ type: isPrompt ? 'prompt' : 'err', data: text, ...(pid !== undefined ? { pid } : {}), mode });
      });

      const finish = (exitCode: number | null): void => {
        if (done) return;
        done = true;
        if (pid !== undefined) this.#active.delete(pid);
        const code = exitCode ?? -1;
        onChunk?.({ type: 'exit', data: '', exitCode: code, ...(pid !== undefined ? { pid } : {}), mode });
        const result: ExecResult = {
          ok: code === 0,
          stdout: outParts.join(''),
          stderr: errParts.join(''),
          exitCode: code,
          mode,
          ...(shellInfo !== undefined ? { shellInfo } : {}),
          ...(pid !== undefined ? { pid } : {}),
        };
        resolve(result);
      };

      child.on('close', finish);
      child.on('error', (e: NodeJS.ErrnoException) => {
        if (done) return;
        done = true;
        if (pid !== undefined) this.#active.delete(pid);
        const msg = e.code === 'ENOENT' ? `'${bin}' não encontrado. Verifique se está instalado no servidor.` : e.message;
        onChunk?.({ type: 'err', data: msg + '\n', ...(pid !== undefined ? { pid } : {}), mode });
        onChunk?.({ type: 'exit', data: '', exitCode: 127, ...(pid !== undefined ? { pid } : {}), mode });
        resolve({ ok: false, stdout: '', stderr: msg, exitCode: 127, mode });
      });

      setTimeout(() => {
        if (!done) {
          const msg = `Timeout após ${timeoutMs}ms - processo encerrado.`;
          onChunk?.({ type: 'err', data: msg + '\n', ...(pid !== undefined ? { pid } : {}), mode });
          child.kill('SIGTERM');
          setTimeout(() => { if (!done) child.kill('SIGKILL'); }, 1000);
        }
      }, timeoutMs);
    });
  }

  #fail(msg: string, mode: ExecMode): ExecResult {
    return { ok: false, stdout: '', stderr: msg, exitCode: -1, mode };
  }

  static getShellInfo(): { bin: string; label: string; platform: string } {
    return { bin: SHELL.bin, label: SHELL.label, platform: platform() };
  }
}
