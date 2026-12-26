// Implementação de configuração baseada em arquivos JSON.

import { readFile } from 'node:fs/promises';
import { ConfigKeyNotFoundError, ConfigLoadError } from '../../core/errors.js';
import type { IConfig, IConfigProvider, ConfigValue } from '../../contracts/config.js';

/** Implementação de `IConfig` para configurações carregadas de JSON. */
class JsonConfig implements IConfig {
  /**
   * Objeto de dados normalizado (chaves no formato plano `'escopo.chave'` e também objeto aninhado
   * original para `scope()`).
   */
  readonly #data: Readonly<Record<string, ConfigValue>>;

  constructor(data: Record<string, ConfigValue>) {
    // Congela o objeto na raiz para garantir imutabilidade
    this.#data = Object.freeze(JsonConfig.#normalize(data));
  }

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  get<T extends ConfigValue = ConfigValue>(path: string): T | undefined {
    return this.#data[path] as T | undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  getOrThrow<T extends ConfigValue = ConfigValue>(path: string): T {
    const value = this.get<T>(path);
    if (value === undefined) throw new ConfigKeyNotFoundError(path);
    return value;
  }

  has(path: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.#data, path);
  }

  scope<T extends Record<string, ConfigValue> = Record<string, ConfigValue>>(
    prefix: string,
  ): Readonly<T> {
    const result: Record<string, ConfigValue> = {};
    const prefixDot = `${prefix}.`;

    for (const [key, value] of Object.entries(this.#data)) {
      if (key.startsWith(prefixDot)) {
        result[key.slice(prefixDot.length)] = value;
      }
    }

    return Object.freeze(result) as Readonly<T>;
  }

  toObject(): Readonly<Record<string, ConfigValue>> {
    return this.#data;
  }

  // Privado

  /** Normaliza o JSON de entrada para um mapa plano de chaves com notação de ponto. */
  static #normalize(
    obj: Record<string, unknown>,
    prefix = '',
  ): Record<string, ConfigValue> {
    const result: Record<string, ConfigValue> = {};

    for (const [key, raw] of Object.entries(obj)) {
      const fullKey = prefix !== "" ? `${prefix}.${key}` : key;

      // Formato { value, description }
      if (
        raw !== null &&
        typeof raw === 'object' &&
        !Array.isArray(raw) &&
        'value' in (raw) &&
        'description' in (raw)
      ) {
        result[fullKey] = (raw as { value: ConfigValue }).value;
        continue;
      }

      // Objeto aninhado - recursão
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        const nested = JsonConfig.#normalize(
          raw as Record<string, unknown>,
          fullKey,
        );
        Object.assign(result, nested);
        continue;
      }

      // Valor primitivo ou array
      result[fullKey] = raw as ConfigValue;
    }

    return result;
  }
}

/** Opções do provider de configuração JSON. */
export interface JsonConfigOptions {
  /** Caminho para o arquivo JSON de configuração. */
  filePath: string;
}

/** Provider de configuração que lê um arquivo JSON do disco. */
export class JsonConfigProvider implements IConfigProvider {
  readonly #filePath: string;

  constructor(opts: JsonConfigOptions) {
    this.#filePath = opts.filePath;
  }

  /** Lê e parseia o arquivo JSON. */
  async load(): Promise<IConfig> {
    try {
      const raw  = await readFile(this.#filePath, 'utf-8');
      const data = JSON.parse(raw) as Record<string, unknown>;
      return new JsonConfig(data as Record<string, ConfigValue>);
    } catch (cause) {
      throw new ConfigLoadError(this.#filePath, cause);
    }
  }
}
