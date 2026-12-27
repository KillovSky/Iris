// Plugin de execução de shell da Íris.

import { spawn }           from 'node:child_process';
import { readFileSync }    from 'node:fs';
import { BasePlugin }      from '../base-plugin.js';
import { parseConfig }     from '../../utils/config.js';
import type { PluginContext }  from '../../contracts/plugin.js';
import type { BaseEvent }     from '../../contracts/event-bus.js';
import { orElse } from '../../utils/or-else.js';

/** Resultado da execução de um comando shell. */
export interface ShellResult {
  readonly success:   boolean;
  readonly stdout:    string;
  readonly stderr:    string;
  readonly exitCode:  number;
  readonly durationMs: number;
}

/** Opções de execução por chamada. */
export interface ExecOptions {
  /** Timeout em ms. */
  timeoutMs?:  number;
  /** Diretório de trabalho. */
  cwd?:        string;
  /** Variáveis de ambiente adicionais. */
  env?:        Record<string, string>;
  /** Dados a enviar para stdin. */
  stdin?:      string;
}

/** Evento emitido ao fim de cada execução. */
export interface ShellExecutedEvent extends BaseEvent {
  readonly type:      'shell:executed';
  readonly command:   string;
  readonly result:    ShellResult;
}

/** Evento emitido quando um comando é bloqueado pelo allowlist. */
export interface ShellBlockedEvent extends BaseEvent {
  readonly type:    'shell:blocked';
  readonly command: string;
  readonly reason:  string;
}

/** Contrato público do ShellPlugin. */
export interface IShell {
  /** Executa um comando shell de forma assíncrona. */
  exec(command: string, opts?: ExecOptions): Promise<ShellResult>;

  /** Verifica se um comando é permitido pelo allowlist atual. */
  isAllowed(command: string): boolean;

  /** Lê uma linha aleatória de um arquivo de texto. */
  randomLine(filePath: string, filter?: string): string | null;
}

interface ShellConfig {
  /** Timeout padrão em ms. */
  timeoutMs?:       number;
  /** Shell a usar. */
  shell?:           string;
  /** Lista de prefixos de comandos permitidos. */
  allowedCommands?: string[];
  /** Habilita o plugin. */
  enabled?:         boolean;
  /** Máx. tamanho de output em bytes. */
  maxOutputBytes?:  number;
}

const DEFAULTS: Required<ShellConfig> = {
  timeoutMs:       30_000,
  shell:           '/bin/sh',
  allowedCommands: ['echo', 'ls', 'cat', 'find', 'grep', 'wc', 'date', 'uptime', 'df', 'free'],
  enabled:         false,
  maxOutputBytes:  512_000,
};

export class ShellPlugin extends BasePlugin implements IShell {
  readonly meta = {
    id:          'iris/shell',
    version:     '2.0.0',
    description: 'Execução segura de comandos shell com allowlist e timeout',
    dependencies: [] as string[],
  } as const;

  #cfg: Required<ShellConfig> = { ...DEFAULTS };

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config } = parseConfig<ShellConfig>(ctx.config, DEFAULTS);
    this.#cfg = config as Required<ShellConfig>;

    if (!this.#cfg.enabled) {
      ctx.logger.warn(ctx.i18n.t('shell.disabled'));
    } else {
      ctx.logger.info(ctx.i18n.t('shell.init', {
        commands: orElse(this.#cfg.allowedCommands.join(', '), '*'),
        timeout:  String(this.#cfg.timeoutMs),
      }));
    }
  }

  // IShell

  isAllowed(command: string): boolean {
    if (!this.#cfg.enabled) return false;
    // Lista vazia = nenhum comando permitido (fail-closed).
    // Para permitir qualquer comando, use allowedCommands: ['*'] ou desabilite o plugin.
    if (this.#cfg.allowedCommands.length === 0) return false;
    if (this.#cfg.allowedCommands.includes('*')) return true;
    const cmd = command.trim().split(/\s+/)[0] ?? '';
    return this.#cfg.allowedCommands.some((allowed) => cmd === allowed || cmd.endsWith(`/${allowed}`));
  }

  async exec(command: string, opts: ExecOptions = {}): Promise<ShellResult> {
    if (!this.#cfg.enabled) {
      return { success: false, stdout: '', stderr: 'Shell plugin is disabled', exitCode: -1, durationMs: 0 };
    }

    if (!this.isAllowed(command)) {
      const reason = `Command not in allowlist: "${command.split(' ')[0]}"`;
      return { success: false, stdout: '', stderr: reason, exitCode: -1, durationMs: 0 };
    }

    const timeoutMs  = opts.timeoutMs ?? this.#cfg.timeoutMs;
    const cwd        = opts.cwd ?? process.cwd();
    const env        = { ...process.env, ...(opts.env ?? {}) } as Record<string, string>;
    const start      = Date.now();
    const maxBytes   = this.#cfg.maxOutputBytes;

    return new Promise<ShellResult>((resolve) => {
      const controller = new AbortController();
      const tid        = setTimeout(() => { controller.abort(); }, timeoutMs);

      const proc = spawn(this.#cfg.shell, ['-c', command], {
        cwd,
        env,
        signal: controller.signal,
      });

      let stdout = '';
      let stderr = '';
      let truncated = false;

      proc.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length + chunk.length <= maxBytes) stdout += chunk.toString();
        else truncated = true;
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length + chunk.length <= maxBytes) stderr += chunk.toString();
      });

      if (opts.stdin != null) {
        proc.stdin.write(opts.stdin);
        proc.stdin.end();
      }

      proc.on('close', (code) => {
        clearTimeout(tid);
        const durationMs = Date.now() - start;
        const exitCode   = code ?? -1;
        if (truncated) stdout += '\n[OUTPUT TRUNCATED]';
        resolve({ success: exitCode === 0, stdout, stderr, exitCode, durationMs });
      });

      proc.on('error', (err) => {
        clearTimeout(tid);
        resolve({
          success: false, stdout: '', durationMs: Date.now() - start,
          stderr: err.message, exitCode: -1,
        });
      });
    });
  }

  randomLine(filePath: string, filter?: string): string | null {
    try {
      const content = readFileSync(filePath, 'utf8');
      let lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
      if (filter != null) lines = lines.filter((l) => l.includes(filter));
      if (lines.length === 0) return null;
      return lines[Math.floor(Math.random() * lines.length)] ?? null;
    } catch {
      return null;
    }
  }
}
