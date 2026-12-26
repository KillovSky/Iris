// Hierarquia de erros tipados do Core da Íris.

/** Classe base de todos os erros do sistema Íris. */
export class IrisError extends Error {
  /** Código de erro no formato ERR_* (alinhado com Node.js internals). */
  readonly code: string;

  /** Contexto textual para rastreamento (ex: nome do método que lançou). */
  readonly context: string;

  constructor(
    message: string,
    opts: { code?: string; context?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: opts.cause });
    this.name = this.constructor.name;
    this.code = opts.code ?? 'ERR_IRIS';
    this.context = opts.context ?? '';
  }
}

/** Plugin solicitado não está registrado no Kernel. */
export class PluginNotFoundError extends IrisError {
  constructor(pluginId: string) {
    super(`Plugin não encontrado: "${pluginId}"`, {
      code: 'ERR_PLUGIN_NOT_FOUND',
      context: 'Kernel',
    });
  }
}

/** Plugin com este ID já está registrado no Kernel. */
export class DuplicatePluginError extends IrisError {
  constructor(pluginId: string) {
    super(`Plugin já registrado: "${pluginId}"`, {
      code: 'ERR_DUPLICATE_PLUGIN',
      context: 'Kernel',
    });
  }
}

/** Dependências circulares detectadas entre plugins. */
export class CircularDependencyError extends IrisError {
  readonly cycle: readonly string[];

  constructor(cycle: string[]) {
    super(`Dependência circular detectada: ${cycle.join(' → ')}`, {
      code: 'ERR_CIRCULAR_DEPENDENCY',
      context: 'Kernel.resolveDependencyOrder',
    });
    this.cycle = cycle;
  }
}

/** Timeout excedido em uma fase do ciclo de vida de um plugin. */
export class PluginLifecycleTimeoutError extends IrisError {
  constructor(pluginId: string, phase: string, timeoutMs: number) {
    super(
      `Timeout de ${timeoutMs}ms excedido na fase "${phase}" do plugin "${pluginId}"`,
      { code: 'ERR_PLUGIN_LIFECYCLE_TIMEOUT', context: `Kernel.${phase}` },
    );
  }
}

/** O Kernel não foi inicializado antes de uma operação que o requer. */
export class KernelNotStartedError extends IrisError {
  constructor() {
    super('Kernel não foi iniciado. Chame kernel.start() primeiro.', {
      code: 'ERR_KERNEL_NOT_STARTED',
      context: 'Kernel',
    });
  }
}

/** Chave de configuração obrigatória não encontrada. */
export class ConfigKeyNotFoundError extends IrisError {
  constructor(path: string) {
    super(`Chave de configuração não encontrada: "${path}"`, {
      code: 'ERR_CONFIG_KEY_NOT_FOUND',
      context: 'Config',
    });
  }
}

/** Falha ao carregar o arquivo de configuração. */
export class ConfigLoadError extends IrisError {
  constructor(filePath: string, cause?: unknown) {
    super(`Falha ao carregar configuração: "${filePath}"`, {
      code: 'ERR_CONFIG_LOAD',
      context: 'ConfigProvider',
      cause,
    });
  }
}

/** Locale solicitado não existe no provider. */
export class LocaleNotFoundError extends IrisError {
  constructor(locale: string) {
    super(`Locale não encontrado: "${locale}"`, {
      code: 'ERR_LOCALE_NOT_FOUND',
      context: 'I18n',
    });
  }
}
