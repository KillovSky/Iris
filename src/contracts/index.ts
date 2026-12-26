// Exportações centralizadas de todos os contratos da Íris.
export type {
  LogLevel,
  LogFields,
  ILogger,
  ILoggerProvider,
} from './logger.js';
export type {
  BaseEvent,
  EventHandler,
  EventSubscription,
  IEventBus,
  KernelStartedEvent,
  KernelStoppingEvent,
  KernelStoppedEvent,
  PluginStateChangedEvent,
  PluginErrorEvent,
} from './event-bus.js';
export type {
  PluginState,
  PluginMeta,
  IServiceRegistry,
  PluginContext,
  IPlugin,
  PluginRecord,
} from './plugin.js';
export type {
  ConfigValue,
  ConfigEntry,
  IConfig,
  IConfigProvider,
} from './config.js';
export type {
  CacheSetOptions,
  CacheStats,
  ICache,
  CacheProviderOptions,
  ICacheProvider,
} from './cache.js';
export type {
  LocaleCode,
  I18nVars,
  II18n,
  II18nProvider,
} from './i18n.js';
export type {
  QueryParam,
  QueryRow,
  WriteResult,
  TransactionCallback,
  IDatabase,
  IDatabaseProvider,
} from './database.js';
