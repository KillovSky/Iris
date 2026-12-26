// Contratos formais do sistema de plugins da Íris.

import type { ILogger }   from './logger.js';
import type { IConfig }   from './config.js';
import type { IEventBus } from './event-bus.js';
import type { II18n }     from './i18n.js';

/** Estado atual de um plugin no Kernel. */
export type PluginState =
  | 'registered'
  | 'initializing'
  | 'initialized'
  | 'starting'
  | 'running'
  | 'stopping'
  | 'stopped'
  | 'disposed'
  | 'error';

/** Identificação e declaração de dependências de um plugin. */
export interface PluginMeta {
  /** Identificador único canônico. */
  readonly id: string;

  /** Versão semântica do plugin. */
  readonly version: string;

  /** Descrição curta para diagnóstico e documentação. */
  readonly description: string;

  /** IDs de plugins que DEVEM estar registrados e inicializados antes deste. */
  readonly dependencies?: readonly string[];
}

/** Registro de serviços - permite que plugins acessem outros plugins sem acoplamento direto. */
export interface IServiceRegistry {
  /** Retorna a instância de um plugin pelo ID, com tipagem genérica. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  get<T = unknown>(pluginId: string): T;

  /** Retorna a instância de um plugin ou `null` se não registrado. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
  getOrNull<T = unknown>(pluginId: string): T | null;

  /** `true` se o plugin com o ID dado está registrado. */
  has(pluginId: string): boolean;

  /** Registra um serviço acessível por outros plugins via `get()`. */
  register<T = unknown>(serviceId: string, instance: T): void;
}

/** Contexto injetado pelo Kernel em cada método do ciclo de vida. */
export interface PluginContext {
  /** Logger com escopo pré-configurado para este plugin. */
  readonly logger: ILogger;

  /** Barramento de eventos para comunicação desacoplada entre plugins. */
  readonly eventBus: IEventBus;

  /** Slice de configuração específico para este plugin (somente-leitura). */
  readonly config: Readonly<Record<string, unknown>>;

  /** Registro de serviços - acesso a outros plugins registrados no Kernel. */
  readonly services: IServiceRegistry;

  /** Sistema de internacionalização compartilhado. */
  readonly i18n: II18n;

  /** Configuração global completa (não scoped) - acesso a todas as chaves do config.json raiz. */
  readonly rawConfig: IConfig;

  /** Caminho absoluto da raiz do projeto (diretório que contém `package.json`). */
  readonly rootPath: string;
}

/** Contrato que todo plugin da Íris deve satisfazer. */
export interface IPlugin {
  readonly meta: PluginMeta;

  /** Carregue recursos, valide configuração, obtenha referências de serviços. */
  init(ctx: PluginContext): Promise<void>;

  /** Ative o plugin: registre handlers de eventos, abra conexões, inicie timers. */
  start(ctx: PluginContext): Promise<void>;

  /** Parada graciosa: pare de aceitar novo trabalho, finalize operações ativas. */
  stop(ctx: PluginContext): Promise<void>;

  /** Libere TODOS os recursos: timers, conexões, file handles, event listeners. */
  dispose(): Promise<void>;
}

/** Estado interno de um plugin no registro do Kernel. */
export interface PluginRecord {
  readonly plugin: IPlugin;
  state: PluginState;
  readonly registeredAt: number;
  /** Erro capturado na última falha de ciclo de vida, se houver. */
  error?: Error;
}