// Factory de bootstrap da Íris - cria e configura o Kernel com todos os plugins e infraestrutura
// necessária.

import { resolve as pathResolve, dirname } from 'node:path';
import { fileURLToPath }                   from 'node:url';
import { Kernel }                     from './core/kernel.js';
import { EventBus }                   from './core/event-bus.js';
import { BootLogger, getSystemMetrics } from './core/boot.js';
import type { BootLogSink }             from './core/boot.js';
import { irisDisplay, ClassicLogger } from './core/display.js';
import type { IDisplay }             from './core/display.js';

// Display ativo - IrisDisplay ou ClassicLogger dependendo do config
let activeDisplay: IDisplay = irisDisplay;
/** Retorna o display ativo. */
export function getDisplay(): IDisplay { return activeDisplay; }
import { runWizardIfNeeded }           from './utils/setup-wizard.js';
import { ConsoleLoggerProvider }      from './infrastructure/logger/console.adapter.js';
import { JsonConfigProvider }         from './infrastructure/config/json.adapter.js';
import { JsonI18nProvider, I18n }     from './infrastructure/i18n/json.adapter.js';
import { IrisConfigService }          from './config/service.js';
import { environmentOverrides }       from './config/environment.js';
import { CepPlugin }                  from './plugins/cep/plugin.js';
import { HealthPlugin }               from './plugins/health/index.js';
import { IndexerPlugin }              from './plugins/indexer/index.js';
import { SessionPlugin }              from './plugins/session/index.js';
import { ConnectionPlugin }           from './plugins/connection/index.js';
import { SqlPlugin }                  from './plugins/sql/index.js';
import { MessagingPlugin }            from './plugins/messaging/index.js';
import { LauncherPlugin }             from './plugins/launcher/index.js';
import { PermissionsPlugin }          from './plugins/permissions/index.js';
import { ReloadPlugin }               from './plugins/reload/index.js';
import { TerminalPlugin }             from './plugins/terminal/index.js';
import { AntispamPlugin }             from './plugins/antispam/index.js';
import { LevelingPlugin }             from './plugins/leveling/index.js';
import { GroupsPlugin }               from './plugins/groups/index.js';
import { DialoguePlugin }             from './plugins/dialogue/index.js';
import { DynamicCommandsPlugin }      from './plugins/dynamic-commands/index.js';
import { ShellPlugin }                from './plugins/shell/index.js';
import { BackupPlugin }               from './plugins/backup/index.js';
import { SchedulerPlugin }            from './plugins/scheduler/index.js';
import { AutopilotPlugin }            from './plugins/autopilot/index.js';
import { MediaPlugin }                from './plugins/media/index.js';
import { AiPlugin }                   from './plugins/ai/index.js';
import { SafeBootPlugin }             from './plugins/safe-boot/index.js';
import { UpdateCheckerPlugin }        from './plugins/update-checker/index.js';
import { WatchdogPlugin }             from './plugins/watchdog/index.js';
import { EventsPlugin }               from './plugins/events/index.js';
import { GameListenerPlugin }         from './plugins/game-listener/index.js';
import type { KernelDeps, KernelOptions } from './core/kernel.js';
import type { LogLevel }              from './contracts/logger.js';
import type { IPlugin }               from './contracts/plugin.js';

export interface BootstrapOptions {
  configPath?:           string;
  localesDir?:           string;
  defaultLocale?:        string;
  logLevel?:             LogLevel;
  toleratePluginErrors?: boolean;
  lifecycleTimeoutMs?:   number;
  extraPlugins?:         IPlugin[];
  /** Mesmo efeito de `bridgeMode: true` no config ou `IRIS_BRIDGE=1`. */
  bridge?:               boolean;
}

/** Somente o necessário para manter a sessão do WhatsApp e servir a API. */
function registerBridgePlugins(kernel: Kernel): void {
  kernel
    .register(new LauncherPlugin())
    .register(new HealthPlugin())
    .register(new SqlPlugin())
    .register(new SessionPlugin())
    .register(new ConnectionPlugin())
    .register(new MessagingPlugin({ observeOnly: true }))
    .register(new ShellPlugin())
    .register(new TerminalPlugin())
    .register(new UpdateCheckerPlugin())
    .register(new WatchdogPlugin())
    .register(new BackupPlugin());
}

function registerAllPlugins(kernel: Kernel): void {
  kernel
    .register(new LauncherPlugin())
    .register(new HealthPlugin())
    .register(new SqlPlugin())
    .register(new CepPlugin())
    .register(new IndexerPlugin())
    .register(new PermissionsPlugin())
    .register(new SessionPlugin())
    .register(new ConnectionPlugin())
    .register(new TerminalPlugin())
    .register(new AntispamPlugin())
    .register(new LevelingPlugin())
    .register(new GroupsPlugin())
    .register(new DialoguePlugin())
    .register(new GameListenerPlugin())
    .register(new DynamicCommandsPlugin())
    .register(new MessagingPlugin())
    .register(new ReloadPlugin())
    .register(new MediaPlugin())
    .register(new AiPlugin())
    .register(new SafeBootPlugin())
    .register(new UpdateCheckerPlugin())
    .register(new WatchdogPlugin())
    .register(new ShellPlugin())
    .register(new BackupPlugin())
    .register(new SchedulerPlugin())
    .register(new AutopilotPlugin())
    .register(new EventsPlugin());
}

/** Cria, configura e retorna um Kernel pronto para `start()`. */
export async function bootstrap(opts: BootstrapOptions = {}): Promise<Kernel> {
  const bootStart = performance.now();

  // O display só é iniciado depois do config, que define `useDisplay` e `displayMode`.

  // Raiz do projeto, válida tanto em `src/` (dev) quanto em `dist/` (prod).
  const rootPath = pathResolve(dirname(fileURLToPath(import.meta.url)), '..');

  const {
    configPath           = pathResolve(rootPath, 'databases', 'config.json'),
    localesDir           = pathResolve(rootPath, 'locales'),
    defaultLocale        = 'pt-BR',
    logLevel             = 'info',
    toleratePluginErrors = false,
    lifecycleTimeoutMs   = 10_000,
    extraPlugins         = [],
    bridge               = false,
  } = opts;

  // Logger de bootstrap - usado para logs estruturados durante o processo de boot
  const boot = new BootLogger();

  boot.banner('2.2.0');

  // Antes de `init()` (modo post-qr), o display mantém os logs em buffer.
  const bootSink: BootLogSink = (level, line) => {
    // Remove sequências ANSI antes de passar para o display (que usa seu próprio estilo)
    const clean = line.replace(/\x1b\[[0-9;]*[mGKHFJA-Za-z]/g, '').trim();
    if (clean === "") return;
    activeDisplay.logSystem({ level: level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info', scope: 'boot', message: clean });
  };
  boot.setSink(bootSink);

  // Infraestrutura - fase pré-i18n
  boot.start('Carregando configuração');
  const loggerProvider = new ConsoleLoggerProvider({ minLevel: logLevel });

  try {
    const overrides = environmentOverrides(process.env, bridge);
    // Sem arquivo só há como prosseguir se o assistente puder criá-lo ou se o ambiente bastar.
    const optional = process.stdin.isTTY || overrides['bridgeMode'] === true;
    const configProvider = new JsonConfigProvider({
      filePath: pathResolve(configPath),
      optional,
      overrides,
    });
    let rawConfig = await configProvider.load();
    const bridgeMode = rawConfig.get<boolean>('bridgeMode') === true;

    // Roda antes da inicialização, com o terminal livre. Sem efeito se o dono já estiver configurado.
    // O modo ponte não usa dono nem prefixos, então não há o que perguntar.
    if (!bridgeMode) {
      await runWizardIfNeeded(pathResolve(configPath), rawConfig.toObject());
      rawConfig = await configProvider.load();
    }

    const configService = IrisConfigService.fromProvider(rawConfig);
    boot.success('Carregando configuração');

    const useDisplay  = (configService.get('useDisplay')  as boolean  | undefined) ?? true;
    const displayMode = (configService.get('displayMode') as string   | undefined) ?? 'post-qr';

    if (!useDisplay || displayMode === 'classic') {
      // Modo classic: ClassicLogger puro - sem blessed, sem interceptação de stdout.
      // Ideal para Docker, PM2, systemd, CI/CD, debug e quem prefere logs lineares.
      activeDisplay = ClassicLogger.getInstance();
      activeDisplay.init({ version: '2.2.0' });
    } else if (displayMode === 'immediate') {
      // Comportamento imediato - inicia o blessed com QR (pode ficar ilegível)
      irisDisplay.init({ version: '2.2.0' });
    }
    // Se displayMode === 'post-qr' (padrão), a ConnectionPlugin chama
    // irisDisplay.init() somente após session:connected, deixando o QR livre.

    boot.start('Inicializando i18n');
    const resolvedLocale = (configService.get('language') as string | undefined) ?? defaultLocale;
    const i18nProvider = new JsonI18nProvider({ localesDir: pathResolve(localesDir) });
    await i18nProvider.discoverLocales();
    const i18n = await I18n.create({ provider: i18nProvider, defaultLocale: resolvedLocale });
    boot.success('Inicializando i18n', `Locale: ${resolvedLocale}`);

    boot.start('Criando Event Bus');
    const eventBus = new EventBus(loggerProvider.forScope('event-bus'));
    boot.success('Criando Event Bus');

    boot.start('Inicializando Kernel');
    const deps: KernelDeps = { loggerProvider, eventBus, config: rawConfig, i18n, rootPath, rawConfig };
    const kernelOpts: KernelOptions = { toleratePluginErrors, lifecycleTimeoutMs };
    const kernel = new Kernel(deps, kernelOpts);
    // Documentado como `ctx.services.get('iris/config')`, mas ninguém o registrava: os comandos que o
    // pedem (youtube, nasa, sticker, emojimix, meme, vozfig) recebiam sempre `null`.
    kernel.provideService('iris/config', configService);
    boot.success('Inicializando Kernel');

    boot.start('Registrando plugins');
    if (bridgeMode) registerBridgePlugins(kernel);
    else registerAllPlugins(kernel);

    for (const plugin of extraPlugins) {
      kernel.register(plugin);
    }

    const pluginCount = kernel.snapshot().size;
    boot.success('Registrando plugins', `${pluginCount} plugins carregados${bridgeMode ? ' (modo ponte)' : ''}`);
    irisDisplay.setPluginCount(pluginCount);

    const metrics = getSystemMetrics();
    boot.summary({
      pluginsLoaded: pluginCount,
      totalTime: performance.now() - bootStart,
      memoryMb: metrics.memoryMb,
    });

    return kernel;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    boot.fail('Bootstrap', msg);
    throw error;
  }
}