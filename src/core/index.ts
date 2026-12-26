// Exportações do núcleo da Íris.

export { Kernel } from './kernel.js';
export type { KernelDeps, KernelOptions } from './kernel.js';

export { EventBus } from './event-bus.js';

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
} from './errors.js';
