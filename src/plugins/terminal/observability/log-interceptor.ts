// Interceptor de console e logger do processo para o terminal web.

import { subscribeLogs } from '../../../infrastructure/logger/console.adapter.js';

/** Métodos de console interceptados. */
const INTERCEPTED_METHODS = ['log', 'warn', 'error', 'info', 'debug'] as const;
type ConsoleMethod = typeof INTERCEPTED_METHODS[number];

/** Callback que recebe uma linha já formatada para broadcast. */
export type LogSink = (line: string) => void;

export class LogInterceptor {
  readonly #originals = new Map<ConsoleMethod, (...args: unknown[]) => void>();
  #sink:     LogSink | null = null;
  #installed = false;
  #unsubscribe: (() => void) | null = null;

  /** Instala o interceptor sobre console.* e o logger do framework. */
  install(sink: LogSink): void {
    if (this.#installed) return;
    this.#sink = sink;

    for (const method of INTERCEPTED_METHODS) {
      const original = (console[method] as (...args: unknown[]) => void).bind(console);
      this.#originals.set(method, original);

      // Sobrescreve mantendo a assinatura correta para cada método.
      (console as unknown as Record<string, (...a: unknown[]) => void>)[method] = (...args: unknown[]) => {
        // Sempre chama o original primeiro - nunca suprime.
        original(...args);
        // Serializa e envia ao sink apenas se instalado.
        if (this.#sink != null) {
          const line = `[${method.toUpperCase()}] ${args.map(safeSerialize).join(' ')}`;
          this.#sink(line);
        }
      };
    }

    this.#unsubscribe = subscribeLogs(({ level, scope, message, fields }) => {
      const extra = fields != null && Object.keys(fields).length > 0 ? ` ${safeSerialize(fields)}` : '';
      this.#sink?.(`[${level.toUpperCase()}] [${scope}] ${message}${extra}`);
    });

    this.#installed = true;
  }

  /** Remove o interceptor e restaura todos os métodos de console originais. */
  uninstall(): void {
    if (!this.#installed) return;

    for (const method of INTERCEPTED_METHODS) {
      const original = this.#originals.get(method);
      if (original != null) {
        (console as unknown as Record<string, (...a: unknown[]) => void>)[method] = original;
      }
    }

    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#originals.clear();
    this.#sink    = null;
    this.#installed = false;
  }

  get isInstalled(): boolean {
    return this.#installed;
  }
}

// Serialização segura

/** Serializa um argumento de console de forma segura para transmissão via Socket.IO. */
function safeSerialize(arg: unknown): string {
  if (arg === null)            return 'null';
  if (arg === undefined)       return 'undefined';
  if (typeof arg === 'string') return arg;
  if (typeof arg === 'bigint') return arg.toString();

  // eslint-disable-next-line @typescript-eslint/no-base-to-string
  if (typeof arg !== 'object') return arg.toString();

  if (arg instanceof Error) {
    return `${arg.name}: ${arg.message}${arg.stack != null ? `\n${arg.stack}` : ''}`;
  }

  try {
    return JSON.stringify(arg, replacer, 2);
  } catch {
    return `[Unserializable: ${typeof arg}]`;
  }
}

/** Replacer para JSON.stringify que lida com tipos não serializáveis. */
function replacer(this: unknown, _key: string, value: unknown): unknown {
  if (typeof value === 'function') {
    return `[Function: ${(value as { name?: string }).name ?? 'anonymous'}]`;
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  return value;
}
