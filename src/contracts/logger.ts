// Contrato do sistema de logging estruturado.

/** Níveis de severidade em ordem crescente de criticidade. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

/** Campos estruturados que acompanham uma entrada de log. */
export type LogFields = Readonly<Record<string, unknown>>;

/** Logger estruturado com suporte a child-loggers para escopo aninhado. */
export interface ILogger {
  debug(message: string, fields?: LogFields): void;
  info (message: string, fields?: LogFields): void;
  warn (message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  fatal(message: string, fields?: LogFields): void;

  /** Retorna um novo logger com campos adicionais fixos em todas as entradas. */
  child(fields: LogFields): ILogger;
}

/** Factory de loggers com cache interno por escopo. */
export interface ILoggerProvider {
  /** Nível mínimo emitido - entradas abaixo são descartadas silenciosamente. */
  readonly minLevel: LogLevel;

  /** Cria ou retorna do cache um logger para o escopo dado. */
  forScope(scope: string): ILogger;
}
