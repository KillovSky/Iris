// Implementação do sistema de i18n com catálogos JSON.

import { readFile, readdir } from 'node:fs/promises';
import { extname, basename } from 'node:path';
import { join } from 'node:path';
import { LocaleNotFoundError } from '../../core/errors.js';
import type { II18n, II18nProvider, LocaleCode, I18nVars } from '../../contracts/i18n.js';
import { stringify } from '../../utils/stringify.js';

/** Opções de criação do provider JSON. */
export interface JsonI18nProviderOptions {
  /** Diretório onde os arquivos `{locale}.json` residem. */
  localesDir: string;
}

/** Provider de i18n que lê catálogos JSON do sistema de arquivos. */
export class JsonI18nProvider implements II18nProvider {
  readonly #localesDir: string;
  #availableCache: LocaleCode[] | null = null;

  constructor(opts: JsonI18nProviderOptions) {
    this.#localesDir = opts.localesDir;
  }

  /** Carrega o catálogo JSON de um locale. */
  async load(locale: LocaleCode): Promise<Record<string, unknown>> {
    const filePath = join(this.#localesDir, `${locale}.json`);
    try {
      const raw = await readFile(filePath, 'utf-8');
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      throw new LocaleNotFoundError(locale);
    }
  }

  /** Descobre os locales disponíveis varrendo o diretório. */
  get availableLocales(): readonly LocaleCode[] {
    return this.#availableCache ?? [];
  }

  /** Versão assíncrona - popula o cache e retorna locales disponíveis. */
  async discoverLocales(): Promise<void> {
    try {
      const files = await readdir(this.#localesDir);
      const locales: LocaleCode[] = files
        .filter((f: string) => extname(f) === '.json' && !f.startsWith('.'))
        .map((f: string) => basename(f, '.json'));
      this.#availableCache = locales;
    } catch {
      this.#availableCache = [];
    }
  }
}

/** Opções de criação da instância de i18n. */
export interface I18nOptions {
  /** Provider que carrega os catálogos. */
  provider: II18nProvider;
  /** Locale inicial. */
  defaultLocale?: LocaleCode;
}

/** Sistema de i18n com carregamento lazy, interpolação e fallback por chave. */
export class I18n implements II18n {
  readonly #defaultLocale: LocaleCode;
  #locale: LocaleCode;
  /** Mapa plano de chave → string traduzida para o locale ativo. */
  #catalog: Map<string, string> = new Map();
  readonly #provider: II18nProvider;

  private constructor(provider: II18nProvider, locale: LocaleCode) {
    this.#provider = provider;
    this.#defaultLocale = locale;
    this.#locale   = locale;
  }

  /** Cria e inicializa uma instância de `I18n`, carregando o locale padrão. */
  static async create(opts: I18nOptions): Promise<I18n> {
    const locale   = opts.defaultLocale ?? 'en-US';
    const instance = new I18n(opts.provider, locale);
    await instance.setLocale(locale);
    return instance;
  }

  // II18n

  locale(code: LocaleCode): II18n {
    if (code === this.#locale) return this;
    const clone = new I18n(this.#provider, code);
    clone.#catalog = new Map(this.#catalog);
    return clone;
  }

  /** Traduz uma chave com interpolação. */
  t(key: string, vars?: I18nVars): string {
    const template = this.#catalog.get(key) ?? key;
    if (vars == null) return template;
    const v = vars as Record<string, unknown>;
    // Passo 1: substitui {{variavel}} (formato canônico)
    const pass1 = template.replace(
      /\{\{(\w+)\}\}/g,
      (_, name: string) => stringify(v[name] ?? `{{${name}}}`),
    );
    // Passo 2: substitui as variáveis restantes no formato {variavel}
    return pass1.replace(
      /\{(\w+)\}/g,
      (_, name: string) => stringify(v[name] ?? `{${name}}`),
    );
  }

  /** Muda o locale ativo e carrega o catálogo correspondente. */
  async setLocale(locale: LocaleCode): Promise<void> {
    const raw = await this.#provider.load(locale);
    this.#catalog = I18n.#flatten(raw);
    this.#locale  = locale;
  }

  get defaultLocale(): LocaleCode { return this.#defaultLocale; }
  get availableLocales(): readonly LocaleCode[] { return this.#provider.availableLocales; }

  // Privado

  /** Achata um objeto JSON aninhado para um mapa plano com notação de ponto. */
  static #flatten(
    obj: Record<string, unknown>,
    prefix = '',
  ): Map<string, string> {
    const result = new Map<string, string>();

    for (const [key, value] of Object.entries(obj)) {
      const fullKey = prefix !== "" ? `${prefix}.${key}` : key;

      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const nested = I18n.#flatten(value as Record<string, unknown>, fullKey);
        for (const [k, v] of nested) result.set(k, v);
      } else if (typeof value === 'string') {
        result.set(fullKey, value);
      }
    }

    return result;
  }
}
