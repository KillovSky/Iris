// IrisConfigService - acesso tipado à configuração da Íris.

import { parseConfig }         from '../utils/config.js';
import { IRIS_CONFIG_DEFAULTS } from './schema.js';
import type { IrisConfig }     from './schema.js';
import type { IConfig }        from '../contracts/config.js';
import { formatLogLine }       from '../core/boot.js';

export class IrisConfigService {
  readonly #config: IrisConfig;

  private constructor(raw: Readonly<Record<string, unknown>>) {
    const { config, typeErrors, unknownKeys } = parseConfig<IrisConfig>(
      raw,
      IRIS_CONFIG_DEFAULTS,
    );

    // O logger estruturado ainda não existe nesta fase, por isso o uso de `formatLogLine`.
    if (typeErrors.length > 0) {
      console.warn(formatLogLine('warn', 'config', 'Tipos inválidos em config.json — usando valores padrão.', {
        campos: typeErrors,
      }));
    }

    // `plugins`, `iris/<plugin>` e anotações `_*` são válidos, mas não fazem parte de `IrisConfig`.
    const unrecognized = unknownKeys.filter((key) => !key.startsWith('iris/') && !key.startsWith('_') && key !== 'plugins');
    if (unrecognized.length > 0) {
      console.warn(formatLogLine('warn', 'config', 'Chaves desconhecidas em config.json — ignoradas.', {
        chaves: unrecognized,
      }));
    }

    this.#config = config;
  }

  /** Cria um `IrisConfigService` a partir do `IConfig` carregado pelo bootstrap. */
  static fromProvider(provider: IConfig): IrisConfigService {
    // O config usa chaves em notação de ponto, então `get('reactOnWork')` sozinho não existe.
    const flat = provider.toObject() as Record<string, unknown>;
    const raw  = IrisConfigService.#unflatten(flat);
    return new IrisConfigService(raw);
  }

  /** Reconstrói um objeto aninhado a partir de chaves dot-notation. */
  static #unflatten(flat: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [dotKey, value] of Object.entries(flat)) {
      const parts = dotKey.split('.');
      let node = result;

      for (let i = 0; i < parts.length - 1; i++) {
        const part = parts[i]!;
        if (!(part in node) || typeof node[part] !== 'object' || node[part] === null || Array.isArray(node[part])) {
          node[part] = {};
        }
        node = node[part] as Record<string, unknown>;
      }

      node[parts[parts.length - 1]!] = value;
    }

    return result;
  }

  /** Cria diretamente a partir de um objeto raw (útil para testes). */
  static fromRaw(raw: Readonly<Record<string, unknown>>): IrisConfigService {
    return new IrisConfigService(raw);
  }

  /** Retorna o valor de uma chave com tipo inferido de `IrisConfig`. */
  get<K extends keyof IrisConfig>(key: K): IrisConfig[K] {
    return this.#config[key];
  }

  /** Retorna o objeto de configuração completo (imutável). */
  all(): Readonly<IrisConfig> {
    return this.#config;
  }

  /**
   * Slice para uso em `PluginContext.config` - retorna apenas as chaves relevantes para um plugin
   * específico como `Record<string, unknown>`.
   */
  slice(...keys: (keyof IrisConfig)[]): Readonly<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      out[k as string] = this.#config[k];
    }
    return out;
  }
}
