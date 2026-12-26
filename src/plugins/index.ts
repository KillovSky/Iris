// Exportações públicas do sistema de plugins da Íris.

export { BasePlugin }  from './base-plugin.js';
export { HealthPlugin } from './health/index.js';
export type {
  HealthCheckRequestEvent,
  HealthCheckResponseEvent,
} from './health/index.js';
export { ShellPlugin } from './shell/index.js';
export type { IShell, ShellResult, ExecOptions } from './shell/index.js';
export { TerminalPlugin } from './terminal/index.js';
export { BackupPlugin } from './backup/index.js';
export type { IBackup, BackupEntry } from './backup/index.js';
export { SchedulerPlugin } from './scheduler/index.js';
export { AutopilotPlugin } from './autopilot/index.js';
export type { IAutopilot, AutopilotFeature } from './autopilot/index.js';
export type { IScheduler, ScheduledAction, ScheduleOptions } from './scheduler/index.js';
export { MediaPlugin } from './media/index.js';
export type { IMedia, IMediaProcessor, ImageProcessOptions, StickerOptions } from './media/index.js';
export { AiPlugin } from './ai/index.js';
export type { IAi, AiStatus, AskResult, ImagineResult } from './ai/index.js';
