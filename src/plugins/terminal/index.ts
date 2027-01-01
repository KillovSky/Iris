// Plugin de terminal remoto seguro para a Íris.

import { randomUUID }                  from 'node:crypto';
import { isViewOnce } from './transports/media-store.js';
import { join }                        from 'node:path';
import { BasePlugin }                  from '../base-plugin.js';
import { parseTerminalConfig }         from './config.js';
import { pluginSettings }              from '../../utils/plugin-config.js';
import { PUBLIC_SECRETS }              from '../../config/environment.js';
import { AuthService }                 from './security/auth.service.js';
import { RateLimitService }            from './security/rate-limit.service.js';
import { SessionGrantService }         from './security/session-grant.service.js';
import { CommandExecutionService }     from './execution/command-execution.service.js';
import { SocketIoGateway }             from './transports/socket-io.gateway.js';
import { WebSocketGateway }            from './transports/websocket.gateway.js';
import { TerminalHttpServer }          from './transports/http-server.js';
import { AuditService }                from './observability/audit.service.js';
import { LogInterceptor }              from './observability/log-interceptor.js';
import { FilesystemStaticProvider }    from './infrastructure/static-files/filesystem-provider.js';
import type { PluginContext }          from '../../contracts/plugin.js';
import type { EventSubscription }      from '../../contracts/event-bus.js';
import type { MessageReceivedEvent, CommandReceivedEvent, ISession, IGroupManager } from '../session/contracts.js';
import type { IShell }                 from '../shell/index.js';
import type { TerminalLogEvent }       from './contracts.js';
import type { ISqlPlugin }             from '../sql/index.js';
import type { WhatsappMessage, WhatsappCommandEvent } from './transports/socket-io.gateway.js';
import { background } from '../../utils/background.js';

export class TerminalPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/terminal',
    version:      '2.2.0',
    description:  'Terminal remoto seguro (HTTP/HTTPS + Socket.IO + WS + LogInterceptor)',
    dependencies: ['iris/shell'] as string[],
  } as const;

  readonly #subs:        EventSubscription[] = [];
  readonly #interceptor: LogInterceptor      = new LogInterceptor();
  #server:   TerminalHttpServer | null = null;
  #socketIo: SocketIoGateway    | null = null;
  #ws:       WebSocketGateway   | null = null;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const cfg = parseTerminalConfig(pluginSettings(ctx, this.meta.id));
    const bridgeMode = ctx.rawConfig.get<boolean>('bridgeMode') === true;

    if (!cfg.enabled) {
      if (bridgeMode) throw new Error('O modo ponte exige o plugin iris/terminal habilitado.');
      ctx.logger.warn('terminal.disabled');
      return;
    }

    // Fallback: se operatorUser/operatorPass não estão no escopo iris/terminal,
    // usa yourName e secretKey do config raiz (config.json do usuário).
    // Isso permite que o usuário configure credenciais apenas no config.json principal.
    if (cfg.operatorPass === '') {
      const rootPass = ctx.rawConfig.get<string>('secretKey');
      if (rootPass != null) cfg.operatorPass = rootPass;
    }
    if (cfg.operatorUser === '') {
      const rootUser = ctx.rawConfig.get<string>('yourName');
      if (rootUser != null) cfg.operatorUser = rootUser;
      else if (bridgeMode) cfg.operatorUser = 'User';
    }

    if (bridgeMode && PUBLIC_SECRETS.includes(cfg.operatorPass)) {
      throw new Error('Modo ponte: defina IRIS_SECRET_KEY ou "secretKey" no config.json com uma senha própria.');
    }

    // Assets do terminal residem em src/ na raiz do projeto - nunca em dist/.
    // ctx.rootPath aponta para a raiz (onde está o package.json), garantindo
    // que caminhos funcionem tanto em desenvolvimento (tsx) quanto em produção (node dist/).
    const certDir   = join(ctx.rootPath, 'src', 'plugins', 'terminal', 'security', 'certificates');
    const publicDir = join(ctx.rootPath, 'src', 'plugins', 'terminal', 'public');

    if (cfg.tlsKeyPath != null && !cfg.tlsKeyPath.startsWith('/') && !cfg.tlsKeyPath.includes(':')) {
      cfg.tlsKeyPath = join(certDir, cfg.tlsKeyPath);
    }
    if (cfg.tlsCertPath != null && !cfg.tlsCertPath.startsWith('/') && !cfg.tlsCertPath.includes(':')) {
      cfg.tlsCertPath = join(certDir, cfg.tlsCertPath);
    }

    // signingKey: usa secretKey do config raiz se não definida. Garante HMAC único por instalação.
    if (cfg.signingKey === '') {
      const rootKey = ctx.rawConfig.get<string>('secretKey');
      cfg.signingKey = rootKey ?? randomUUID();
    }

    const shell       = ctx.services.get<IShell>('iris/shell');
    const session     = ctx.services.getOrNull<ISession>('iris/session');
    const sessions    = new SessionGrantService();
    const auth        = new AuthService({
      username:        cfg.operatorUser,
      password:        cfg.operatorPass !== "" ? cfg.operatorPass : randomUUID(),
      grantTtlMs:      cfg.grantTtlMs,
      signingKey:      cfg.signingKey,
      disableIpBinding: cfg.disableIpBinding,
    });

    // Resolver caminho do config.json da Íris para persistência via painel.
    const irisConfigPath = cfg.irisConfigPath !== "" && !cfg.irisConfigPath.startsWith('/')
      ? join(ctx.rootPath, cfg.irisConfigPath)
      : cfg.irisConfigPath;

    const log         = ctx.logger.child({ scope: 'terminal' });
    const audit       = new AuditService(ctx.eventBus, log.child({ scope: 'audit' }));
    const rateLimit   = new RateLimitService(
      cfg.rateWindowMs,
      cfg.maxAttempts,
      cfg.lockMs,
      cfg.hackedAttempts,
      cfg.prankAttempts,
    );
    const exec        = new CommandExecutionService(shell, ctx.eventBus, cfg.commandTimeoutMs, bridgeMode);
    const socketIo    = new SocketIoGateway(sessions, auth, exec, audit);
    const ws          = new WebSocketGateway(sessions, auth, audit, exec);
    const staticFiles = new FilesystemStaticProvider(publicDir);

    this.#socketIo = socketIo;
    this.#ws       = ws;
    this.#server   = new TerminalHttpServer({
      config: cfg, auth, rateLimit, sessions, audit, exec,
      socketIo, ws, sessionPlugin: session, staticFiles, logger: log,
      irisConfigPath: irisConfigPath !== "" ? irisConfigPath : null,
      sql:    ctx.services.getOrNull<ISqlPlugin>('iris/sql'),
      groups: session as unknown as IGroupManager | null,
    });
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    if (this.#server == null || this.#socketIo == null) return;

    const ports = await this.#server.start();
    ctx.logger.info('terminal.online', ports);

    // Instalar interceptor de console - toda saída do processo vai para o terminal web.
    // O interceptor chama emitLog() do gateway, que distribui para todos os clientes.
    this.#interceptor.install((line) => {
      this.#socketIo?.emitLog(line);
    });

    // Retransmitir eventos do bot para o terminal web.
    this.#subs.push(
      ctx.eventBus.on<MessageReceivedEvent>('message:received', (e) => {
        const line = `[message] ${e.message.sender.id} -> ${e.message.chat.id}: ${(e.message.body ?? '').slice(0, 120)}`;
        this.#socketIo?.emitLog(line);
        this.#ws?.broadcast({ type: 'message', line, at: Date.now() });

        // Evento estruturado para o dashboard WhatsApp Web.
        const buildWaMsg = async (): Promise<WhatsappMessage> => {
          let mediaMime:   string | undefined;
          let mediaFilename: string | undefined;

          if (e.message.hasMedia) {
            // Tenta extrair mimetype real do raw Baileys antes de usar fallback genérico
            const rawMsg = e.message.raw as Record<string, unknown> | undefined;
            const rawMessage = rawMsg?.['message'] as Record<string, unknown> | undefined;
            const mt = e.message.mediaType as string;
            // Mapeia mediaType → chave real no proto Baileys
            const msgTypeKey = ((): string => {
              if (mt === 'gif')      return 'videoMessage';
              if (mt === 'poll')     return 'pollCreationMessage';
              if (mt === 'location') return Boolean(rawMessage?.['liveLocationMessage']) ? 'liveLocationMessage' : 'locationMessage';
              return `${mt}Message`;
            })();
            const msgContent = rawMessage?.[msgTypeKey] as Record<string, unknown> | undefined;
            const actualMime = msgContent?.['mimetype'] as string | undefined;
            const actualFilename = (msgContent?.['fileName'] ?? msgContent?.['title']) as string | undefined;

            mediaMime = actualMime ?? ({
              image:    'image/jpeg',
              video:    'video/mp4',   // inclui ptvMessage (video note)
              audio:    'audio/ogg; codecs=opus',
              sticker:  'image/webp',
              document: 'application/octet-stream',
              location: undefined,     // localização não tem mime
            } as Record<string, string | undefined>)[mt] ?? 'application/octet-stream';

            mediaFilename = actualFilename;
          }

          // Serializa quoted message resumidamente para o dashboard
          const qm = e.message.quotedMessage;
          const quotedMsg = qm != null ? {
            id:         qm.id,
            senderId:   qm.sender.id,
            senderName: qm.sender.displayName ?? qm.sender.id.replace(/@.*/, ''),
            body:       qm.body ?? '',
            mediaType:  qm.mediaType,
          } : undefined;

          return {
            id:            e.message.id,
            chatId:        e.message.chat.id,
            chatName:      e.message.chat.groupName ?? e.message.chat.id,
            isGroup:       e.message.chat.isGroup,
            senderId:      e.message.sender.id,
            senderName:    e.message.sender.displayName ?? e.message.sender.id.replace(/@.*/, ''),
            body:          e.message.body ?? '',
            mediaType:     e.message.mediaType,
            timestamp:     e.message.timestamp,
            fromMe:        e.message.key.fromMe,
            hasMedia:      e.message.hasMedia && !isViewOnce(e.message),
            mediaMime,
            mediaFilename,
            quotedMsg,
            mentions:  e.message.mentions != null ? [...e.message.mentions] : undefined,
            key: {
              remoteJid: e.message.key.remoteJid,
              id:        e.message.key.id,
              fromMe:    e.message.key.fromMe,
            },
          };
        };

        this.#socketIo?.media.remember(e.message);
        background(buildWaMsg().then((waMsg) => {
          this.#socketIo?.emitWhatsappMessage(waMsg);
        }));

        return ctx.eventBus.emit<TerminalLogEvent>({
          type: 'terminal:log', timestamp: Date.now(), level: 'info', message: line,
        });
      }),
      ctx.eventBus.on<CommandReceivedEvent>('message:command', (e) => {
        const line = `[command] ${e.command} by ${e.message.sender.id}`;
        this.#socketIo?.emitLog(line);
        this.#ws?.broadcast({ type: 'command', line, at: Date.now() });

        const waCmd: WhatsappCommandEvent = {
          command:   e.command,
          senderId:  e.message.sender.id,
          chatId:    e.message.chat.id,
          timestamp: e.message.timestamp,
        };
        this.#socketIo?.emitWhatsappCommand(waCmd);
      }),
    );
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    // Remover interceptor antes de parar o servidor para não emitir em socket fechado.
    this.#interceptor.uninstall();
    for (const s of this.#subs) s.unsubscribe();
    this.#subs.length = 0;
    await this.#server?.stop();
  }

  protected override async onDispose(): Promise<void> {
    this.#server   = null;
    this.#socketIo = null;
    this.#ws       = null;
  }
}