// Contrato do sistema de configuração tipado.

export type ConfigValue = string | number | boolean | null | ConfigObject | ConfigArray;
export type ConfigObject = { readonly [key: string]: ConfigValue };
export type ConfigArray  = readonly ConfigValue[];

/** Entrada individual de configuração com metadados opcionais. */
export interface ConfigEntry<T extends ConfigValue = ConfigValue> {
  readonly value: T;
  readonly description?: string;
}

/** Configuração carregada - acesso estruturado e tipado. */
export interface IConfig {
  /** Retorna o valor em `path` (notação de ponto) ou `undefined` se ausente. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  get<T extends ConfigValue = ConfigValue>(path: string): T | undefined;

  /** Retorna o valor em `path` ou lança `ConfigKeyNotFoundError` se ausente. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  getOrThrow<T extends ConfigValue = ConfigValue>(path: string): T;

  /** `true` se a chave `path` existe na configuração. */
  has(path: string): boolean;

  /** Retorna um slice da configuração sob o prefixo `scope`. */
  scope(prefix: string): Readonly<Record<string, unknown>>;

  /** Exporta a configuração completa como objeto simples (read-only). */
  toObject(): Readonly<ConfigObject>;
}

/** Factory assíncrona que carrega e retorna uma `IConfig`. */
export interface IConfigProvider {
  load(): Promise<IConfig>;
}