// Provider de logger que roteia saída para o IrisDisplay (blessed).

import type { ILogger, ILoggerProvider, LogLevel, LogFields } from '../../contracts/logger.js';
import { irisDisplay, ClassicLogger }                          from '../../core/display.js';
import type { IDisplay }                                       from '../../core/display.js';

/** Entrada do logger repassada a observadores, como o terminal web. */
export interface LogRecord {
  readonly level:   LogLevel;
  readonly scope:   string;
  readonly message: string;
  readonly fields?: LogFields | undefined;
}

const logListeners = new Set<(record: LogRecord) => void>();

/** Observa os logs do framework. Retorna a função que cancela a inscrição. */
export function subscribeLogs(listener: (record: LogRecord) => void): () => void {
  logListeners.add(listener);
  return () => { logListeners.delete(listener); };
}

// Resolução tardia - usa ClassicLogger se foi o display ativado no bootstrap
function resolveDisplay(): IDisplay {
  // ClassicLogger é singleton - se foi instanciado, é porque está em modo clássico
  const classic = ClassicLogger.getInstance();
  // ClassicLogger.isActive sempre false; IrisDisplay.isActive é true quando blessed ativo.
  // Heurística: se irisDisplay.isActive, usa irisDisplay; senão verifica se classic foi init'd.
  if (irisDisplay.isActive) return irisDisplay;
  return classic;
}

class ConsoleLogger implements ILogger {
  readonly #scope:    string;
  readonly #minLevel: LogLevel;

  constructor(scope: string, minLevel: LogLevel) {
    this.#scope    = scope;
    this.#minLevel = minLevel;
  }

  debug(message: string, fields?: LogFields): void { this.#emit('debug', message, fields); }
  info (message: string, fields?: LogFields): void { this.#emit('info',  message, fields); }
  warn (message: string, fields?: LogFields): void { this.#emit('warn',  message, fields); }
  error(message: string, fields?: LogFields): void { this.#emit('error', message, fields); }
  fatal(message: string, fields?: LogFields): void { this.#emit('fatal', message, fields); }

  child(scope: LogFields): ILogger {
    const childScope = Object.entries(scope)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(' ');
    return new ConsoleLogger(`${this.#scope}:${childScope}`, this.#minLevel);
  }

  #emit(level: LogLevel, message: string, fields?: LogFields): void {
    const PRIORITY: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3, fatal: 4 };
    if (PRIORITY[level] < PRIORITY[this.#minLevel]) return;

    resolveDisplay().logSystem({
      level,
      scope:   this.#scope,
      message,
      ...(fields !== undefined ? { fields: fields } : {}),
    });

    // O display escreve direto no stdout, fora do alcance de quem intercepta console.*.
    for (const listener of logListeners) {
      try {
        listener({ level, scope: this.#scope, message, fields });
      } catch {
        // Um observador com falha não pode derrubar quem está registrando o log.
      }
    }
  }
}

export interface ConsoleLoggerOptions {
  minLevel?: LogLevel;
  useColor?: boolean; // mantido por compatibilidade, não usado com blessed
}

export class ConsoleLoggerProvider implements ILoggerProvider {
  readonly minLevel: LogLevel;
  readonly #cache = new Map<string, ILogger>();

  constructor(opts: ConsoleLoggerOptions = {}) {
    this.minLevel = opts.minLevel ?? 'info';
  }

  forScope(scope: string): ILogger {
    const cached = this.#cache.get(scope);
    if (cached != null) return cached;
    const logger = new ConsoleLogger(scope, this.minLevel);
    this.#cache.set(scope, logger);
    return logger;
  }
}
