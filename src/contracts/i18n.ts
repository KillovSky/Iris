// Contrato do sistema de internacionalização.

/** Código de locale no formato BCP 47. */
export type LocaleCode = string;

/** Variáveis de interpolação para substituição em templates. */
export type I18nVars = Readonly<Record<string, string | number>>;

/** Sistema de i18n lazy-loadable e locale-aware. */
export interface II18n {
  /** Traduz uma chave com interpolação de variáveis. */
  t(key: string, vars?: I18nVars): string;

  /** Retorna uma instância com locale alternativo para uso pontual. */
  locale(code: LocaleCode): II18n;

  /** Locale padrão desta instância. */
  readonly defaultLocale: LocaleCode;

  /** Lista de locales disponíveis. */
  readonly availableLocales: readonly LocaleCode[];
}

/** Factory assíncrona de instâncias `II18n`. */
export interface II18nProvider {
  /** Descobre locales disponíveis na fonte de dados. */
  discoverLocales(): Promise<void>;

  /** Carrega e retorna o mapa de traduções para um locale. */
  load(locale: LocaleCode): Promise<Record<string, unknown>>;

  /** Lista de locales descobertos. */
  readonly availableLocales: readonly LocaleCode[];
}