import { orElse } from './or-else.js';
import { stringify } from './stringify.js';
// Normalização segura de erros para logging estruturado.

/** Tamanho máximo (em caracteres) para a mensagem de erro e para o stack. */
const MAX_MESSAGE_LENGTH = 500;
const MAX_STACK_LINES    = 6;

/** Forma normalizada e segura de um erro para uso em `LogFields`. */
export interface FormattedError {
  /** Mensagem de erro, truncada se necessário. */
  readonly error: string;
  /** Nome da classe do erro (ex: 'TypeError', 'RangeError'). */
  readonly errorType?: string;
  /** Código de erro do Node/sistema, quando presente (ex: 'ECONNREFUSED', 'ENOENT'). */
  readonly errorCode?: string;
  /** Primeiras linhas do stack trace, só incluídas em nível debug. */
  readonly stack?: string;
  /** Mensagem da causa encadeada (`Error.cause`), se houver e for diferente da principal. */
  readonly cause?: string;
}

/** Trunca sem depender de outros módulos, pois é usado cedo no boot. */
function safeTrunc(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}… (+${text.length - max} caracteres omitidos)`;
}

/** Extrai uma mensagem legível de um valor `unknown` lançado. */
function extractMessage(err: unknown): string {
  if (err instanceof Error) return orElse(orElse(err.message, err.name), 'Erro sem mensagem');
  if (typeof err === 'string') return err;
  if (err == null) return 'Erro desconhecido (valor nulo/undefined lançado)';

  if (typeof err === 'object') {
    const maybeMessage = (err as { message?: unknown }).message;
    if (typeof maybeMessage === 'string' && maybeMessage !== '') return maybeMessage;
    // Objeto sem .message utilizável - tenta serializar com proteção contra
    // referência circular e tamanho. JSON.stringify lança em ciclos, então
    // qualquer falha aqui cai no fallback genérico abaixo.
    try {
      return JSON.stringify(err);
    } catch {
      return '[objeto não serializável lançado como erro]';
    }
  }

  // number, boolean, symbol, function, bigint
  try {
    return stringify(err);
  } catch {
    return '[valor não conversível para string lançado como erro]';
  }
}

/**
 * Normaliza qualquer valor lançado (`unknown`, como sempre é em `catch`) para um `FormattedError`
 * seguro para logging estruturado.
 */
export function formatError(err: unknown, opts: { includeStack?: boolean } = {}): FormattedError {
  const message = safeTrunc(extractMessage(err), MAX_MESSAGE_LENGTH);

  const result: { -readonly [K in keyof FormattedError]: FormattedError[K] } = {
    error: message,
  };

  if (err instanceof Error) {
    if (err.name !== '' && err.name !== 'Error') result.errorType = err.name;

    // Código de erro do Node (ECONNREFUSED, ENOENT, ETIMEDOUT etc.) - vem
    // como propriedade extra em erros de sistema, não faz parte do tipo Error.
    const code = (err as NodeJS.ErrnoException).code;
    if (typeof code === 'string' && code !== '') result.errorCode = code;

    if (opts.includeStack === true && err.stack != null) {
      const lines = err.stack.split('\n').slice(0, MAX_STACK_LINES);
      result.stack = safeTrunc(lines.join('\n'), MAX_MESSAGE_LENGTH * 2);
    }

    // Error.cause (ES2022) - útil quando um erro de alto nível encapsula
    // a causa raiz real (ex: "Falha ao conectar" causado por "ECONNREFUSED").
    if (err.cause != null) {
      const causeMsg = extractMessage(err.cause);
      if (causeMsg !== message) result.cause = safeTrunc(causeMsg, MAX_MESSAGE_LENGTH);
    }
  }

  return result;
}

/**
 * Versão curta: retorna apenas a string de mensagem já truncada e segura, para os casos em que só um
 * campo `error: string` é necessário (a maioria).
 */
export function errorMessage(err: unknown): string {
  return safeTrunc(extractMessage(err), MAX_MESSAGE_LENGTH);
}
