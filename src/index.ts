// Ponto de entrada público do núcleo da Íris.

// Contratos (interfaces e tipos)
export type {
  // Logger
  LogLevel,
  LogFields,
  ILogger,
  ILoggerProvider,
  // EventBus
  BaseEvent,
  EventHandler,
  EventSubscription,
  IEventBus,
  KernelStartedEvent,
  KernelStoppingEvent,
  KernelStoppedEvent,
  PluginStateChangedEvent,
  PluginErrorEvent,
  // Plugin
  PluginState,
  PluginMeta,
  PluginContext,
  IPlugin,
  PluginRecord,
  // Config
  ConfigValue,
  ConfigEntry,
  IConfig,
  IConfigProvider,
  // Cache
  CacheSetOptions,
  CacheStats,
  ICache,
  CacheProviderOptions,
  ICacheProvider,
  // I18n
  LocaleCode,
  I18nVars,
  II18n,
  II18nProvider,
} from './contracts/index.js';

// Core - Kernel e EventBus
export { Kernel, EventBus } from './core/index.js';
export type { KernelDeps, KernelOptions } from './core/index.js';

// Core - Erros tipados
export {
  IrisError,
  PluginNotFoundError,
  DuplicatePluginError,
  CircularDependencyError,
  PluginLifecycleTimeoutError,
  KernelNotStartedError,
  ConfigKeyNotFoundError,
  ConfigLoadError,
  LocaleNotFoundError,
} from './core/index.js';

// Infrastructure - adapters padrão
export { ConsoleLoggerProvider } from './infrastructure/index.js';
export type { ConsoleLoggerOptions } from './infrastructure/index.js';

export { MemoryCache, MemoryCacheProvider } from './infrastructure/index.js';

export { JsonConfigProvider } from './infrastructure/index.js';
export type { JsonConfigOptions } from './infrastructure/index.js';

export { JsonI18nProvider, I18n } from './infrastructure/index.js';
export type { JsonI18nProviderOptions, I18nOptions } from './infrastructure/index.js';

// Plugins - base e exemplos
export { BasePlugin, HealthPlugin } from './plugins/index.js';
export type {
  HealthCheckRequestEvent,
  HealthCheckResponseEvent,
} from './plugins/index.js';

// Camada de boot
export { bootstrap } from './bootstrap.js';
export type { BootstrapOptions } from './bootstrap.js';

// Indexer
export { IndexerPlugin } from './plugins/indexer/index.js';
export type {
  IIndexer,
  ModuleLoadedEvent,
  ModuleEvictedEvent,
  ModuleLoadErrorEvent,
} from './plugins/indexer/index.js';
export { PathGuard, PathTraversalError } from './plugins/indexer/path-guard.js';
export { CircuitBreaker, CircuitOpenError } from './plugins/indexer/circuit-breaker.js';
export type { CircuitState, CircuitBreakerOptions } from './plugins/indexer/circuit-breaker.js';
export { sanitizeModuleName } from './plugins/indexer/module-loader.js';
export type { ModuleExport } from './plugins/indexer/module-loader.js';
export { ModuleRegistry } from './plugins/indexer/module-registry.js';
export type { RegistryEntry, RegistryMap } from './plugins/indexer/module-registry.js';

// Session
export { SessionPlugin, BaileysAdapter } from './plugins/session/index.js';
export type {
  ISessionAdapter,
  SessionAdapterConnectOptions,
} from './plugins/session/index.js';
export type {
  ISession,
  IGroupManager,
  ConnectionState,
  IncomingMessage,
  MessageKey,
  MessageSender,
  ChatContext,
  MediaType,
  SendTextOptions,
  SendMediaOptions,
  PresenceType,
  ParticipantAction,
  GroupSetting,
  GroupAddMode,
  GroupParticipant,
  GroupMetadata,
  JoinRequestParticipant,
  SessionQrEvent,
  SessionPairingCodeEvent,
  SessionConnectedEvent,
  SessionDisconnectedEvent,
  SessionStateChangedEvent,
  MessageReceivedEvent,
  CommandReceivedEvent,
  GroupParticipantJoinedEvent,
  GroupParticipantLeftEvent,
} from './plugins/session/contracts.js';

// Connection
export { ConnectionPlugin } from './plugins/connection/index.js';
export type {
  ConnectionReadyEvent,
  ConnectionLostEvent,
} from './plugins/connection/index.js';

// SQL
export { SqlPlugin }              from './plugins/sql/index.js';
export type { ISqlPlugin }        from './plugins/sql/index.js';
export { SQLiteProvider }         from './infrastructure/database/sqlite.adapter.js';
export type { SQLiteProviderOptions } from './infrastructure/database/sqlite.adapter.js';
export {
  UserRepository,
  GroupRepository,
  LevelingRepository,
} from './plugins/sql/repositories.js';
export type {
  UserRecord,
  GroupRecord,
  LevelingRecord,
  DialogueRecord,
} from './plugins/sql/repositories.js';

// Messaging
export { MessagingPlugin, MessagingDispatcher } from './plugins/messaging/index.js';
export type {
  CommandExecutedEvent,
  CommandRejectedEvent,
} from './plugins/messaging/index.js';

// Launcher
export { LauncherPlugin }         from './plugins/launcher/index.js';
export { DependencyChecker }      from './plugins/launcher/checker.js';
export type {
  DependencyCheckResult,
  ProgramCheckResult,
  SystemSnapshot,
  ProgramDefinition,
} from './plugins/launcher/checker.js';

// Permissions
export { PermissionsPlugin } from './plugins/permissions/index.js';
export type {
  IPermissions,
  PermissionLevel,
  PermissionResult,
  PermissionChangedEvent,
} from './plugins/permissions/index.js';

// Reload
export { ReloadPlugin } from './plugins/reload/index.js';
export type {
  IWatcherAdapter,
  ModuleReloadedEvent,
  ModuleAddedEvent,
} from './plugins/reload/index.js';

// Terminal
export { TerminalPlugin } from './plugins/terminal/index.js';

// Commands
export type {
  CommandContext,
  CommandHandler,
  CommandModule,
  CommandMeta,
} from './modules/commands/contracts.js';

// Anti-spam
export { AntispamPlugin } from './plugins/antispam/index.js';
export type {
  SpamAction,
  SpamDetectedEvent,
} from './plugins/antispam/index.js';

// Leveling
export { LevelingPlugin, xpRequired, levelForXp, calculateLevelUp } from './plugins/leveling/index.js';
export type {
  LevelUpEvent,
  XpGrantedEvent,
} from './plugins/leveling/index.js';

// Groups
export { GroupsPlugin } from './plugins/groups/index.js';
export type {
  MemberJoinedEvent,
  MemberLeftEvent,
  AntilinkTriggeredEvent,
} from './plugins/groups/index.js';
