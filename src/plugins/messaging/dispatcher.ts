// MessagingDispatcher - processamento de mensagens recebidas em 5 fases.

import type { CommandReceivedEvent }       from '../session/contracts.js';
import type { PluginContext }              from '../../contracts/plugin.js';
import type { BaseEvent }                 from '../../contracts/event-bus.js';
import type { IIndexer }                  from '../indexer/index.js';
import type { IDynamicCommands }          from '../dynamic-commands/index.js';
import type {
  ISession, IGroupManager, IncomingMessage,
  GroupMetadata, GroupParticipant,
}                                          from '../session/contracts.js';
import type { ISqlPlugin }                from '../sql/index.js';
import type { IPermissions, PermissionResult } from '../permissions/index.js';
import type { II18n }                     from '../../contracts/i18n.js';
import type {
  CommandContext, CommandMeta, CommandHandler,
  CommandSender, CommandChat, CommandMedia, CommandQuoted,
  CommandTiming, CommandFlags, CommandPoll, CommandDb,
}                                          from '../../modules/commands/contracts.js';
import type {
  LevelingRecord, BankRecord, GroupRecord, PersonalRecord, UserMeta,
}                                          from '../sql/repositories.js';
import { irisDisplay, ClassicLogger }     from '../../core/display.js';
import type { IDisplay }                  from '../../core/display.js';

function resolveDisplay(): IDisplay {
  if (irisDisplay.isActive) return irisDisplay;
  return ClassicLogger.getInstance();
}
import { MessageGuard }                   from '../message-guard/index.js';
import { wrapSessionForReplyTranslation } from './reply-translator.js';
import { background } from '../../utils/background.js';

/** Distância de Levenshtein com espaço O(n) - duas linhas em vez de matriz O(m×n). */
function editDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  // Garante que a string mais curta é `b` (minimiza memória)
  if (m < n) return editDistance(b, a);

  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? (prev[j - 1] ?? 0)
        : 1 + Math.min(prev[j - 1] ?? 0, prev[j] ?? 0, curr[j - 1] ?? 0);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n] ?? Math.max(m, n);
}

/** Extrai a user-part de um JID, ignorando servidor, device e agente. */
function jidUserPart(jid: string): string {
  const at      = jid.indexOf('@');
  const raw     = at >= 0 ? jid.slice(0, at) : jid;
  const noAgent = raw.split('_')[0] ?? raw;
  return (noAgent.split(':')[0] ?? noAgent);
}

/** Todas as "formas" (user-part) sob as quais um JID pode aparecer: `id`, `lid` e `phoneNumber`. */
function jidForms(id: string, lid?: string  , phoneNumber?: string  ): Set<string> {
  const s = new Set<string>();
  if (id !== '') s.add(jidUserPart(id));
  if (lid != null && lid !== '') s.add(jidUserPart(lid));
  if (phoneNumber != null && phoneNumber !== '') s.add(jidUserPart(phoneNumber));
  return s;
}

/**
 * Um participante "representa" o JID alvo se qualquer uma das formas (id/lid/phoneNumber) de ambos os
 * lados coincidir.
 */
function participantMatches(p: GroupParticipant, targetForms: ReadonlySet<string>): boolean {
  const pForms = jidForms(p.id, p.lid, p.phoneNumber);
  for (const f of pForms) if (targetForms.has(f)) return true;
  return false;
}

/** Detecta plataforma do dispositivo via padrão do ID da mensagem. */
function getDevice(msgId: string): string {
  if (/^3A.{18}$/.test(msgId))       return 'ios';
  if (/^3E.{20}$/.test(msgId))       return 'web';
  if (/^(.{21}|.{32})$/.test(msgId)) return 'android';
  if (/^(3F|.{18}$)/.test(msgId))    return 'desktop';
  return 'unknown';
}

export interface CommandExecutedEvent extends BaseEvent {
  readonly type:       'messaging:executed';
  readonly command:    string;
  readonly userId:     string;
  readonly chatId:     string;
  readonly durationMs: number;
}

export interface CommandRejectedEvent extends BaseEvent {
  readonly type:    'messaging:rejected';
  readonly command: string;
  readonly userId:  string;
  readonly reason:  'banned' | 'cooldown' | 'not-found' | 'no-permission' | 'error' | 'filtered';
  readonly detail?: string | undefined;
}

/** Estado de aviso do cooldown por usuário. */
interface CooldownWarning {
  warnCount:   number;   // quantos avisos já enviados (max 2)
  blockedUntil: number;  // timestamp até quando está bloqueado (0 = não bloqueado)
}

export class CooldownStore {
  readonly #commands = new Map<string, number>();
  readonly #media    = new Map<string, number>();
  /** Rastreia avisos enviados por userId para limitar a 2 mensagens de aviso */
  readonly #warnings = new Map<string, CooldownWarning>();

  isOnCommandCooldown(userId: string, _windowMs: number): boolean {
    return this.#isActive(this.#commands, userId);
  }
  isOnMediaCooldown(userId: string, _windowMs: number): boolean {
    return this.#isActive(this.#media, userId);
  }
  setCommand(userId: string, windowMs: number): void {
    this.#commands.set(userId, Date.now() + windowMs);
  }
  setMedia(userId: string, windowMs: number): void {
    this.#media.set(userId, Date.now() + windowMs);
  }
  remainingCommand(userId: string): number { return this.#remaining(this.#commands, userId); }
  remainingMedia(userId: string): number   { return this.#remaining(this.#media, userId); }

  /** Resposta durante o cooldown: 'warn' (1ª violação), 'block' (2ª) ou 'silent' (demais). */
  recordViolation(userId: string, blockDurationMs: number): 'warn' | 'block' | 'silent' {
    const now     = Date.now();
    const current = this.#warnings.get(userId) ?? { warnCount: 0, blockedUntil: 0 };

    // Se ainda está no período de bloqueio, silencia
    if (current.blockedUntil > now) return 'silent';

    // Se um bloqueio já expirou, reinicia o ciclo de avisos (warn → block →
    // warn → block...) em vez de deixar warnCount crescer até o prune().
    const blockJustExpired = current.blockedUntil > 0 && current.blockedUntil <= now;
    const warnCount = blockJustExpired ? 1 : current.warnCount + 1;

    if (warnCount === 1) {
      this.#warnings.set(userId, { warnCount, blockedUntil: 0 });
      return 'warn';
    }

    if (warnCount === 2) {
      // Bloqueia por blockDurationMs a partir de agora
      this.#warnings.set(userId, { warnCount, blockedUntil: now + blockDurationMs });
      return 'block';
    }

    // Inalcançável na prática (warnCount só pode ser 1 ou 2 aqui), mantido
    // como rede de segurança.
    return 'silent';
  }

  /** Limpa avisos quando o usuário volta a usar comandos normalmente. */
  clearWarning(userId: string): void {
    this.#warnings.delete(userId);
  }

  prune(): number {
    const now = Date.now();
    let n = 0;
    for (const [k, e] of this.#commands) { if (now >= e) { this.#commands.delete(k); n++; } }
    for (const [k, e] of this.#media)    { if (now >= e) { this.#media.delete(k);    n++; } }
    // Limpa warnings expirados
    for (const [k, w] of this.#warnings) {
      if (w.blockedUntil > 0 && now >= w.blockedUntil) { this.#warnings.delete(k); n++; }
    }
    return n;
  }
  clear(): void { this.#commands.clear(); this.#media.clear(); this.#warnings.clear(); }

  /** Limpa todos os cooldowns/avisos de um único usuário (usado por !cooldown clear). */
  clearUser(userId: string): void {
    this.#commands.delete(userId);
    this.#media.delete(userId);
    this.#warnings.delete(userId);
  }

  #isActive(store: Map<string, number>, userId: string): boolean {
    const exp = store.get(userId);
    if (exp === undefined) return false;
    if (Date.now() >= exp) { store.delete(userId); return false; }
    // NÃO renova TTL aqui - renovar ao bloquear cria cooldown infinito via spam.
    // O TTL só é renovado explicitamente em setCommand() / setMedia().
    return true;
  }
  #remaining(store: Map<string, number>, userId: string): number {
    const exp = store.get(userId);
    return exp !== undefined ? Math.max(0, exp - Date.now()) : 0;
  }
}

export interface MessagingConfig {
  commandsCooldown?:     number;
  mediaCooldown?:        number;
  ignoreSecurityChecks?: boolean;
  botCommands?:          boolean;
  listenBroadcasts?:     boolean;
  listenPolls?:          boolean;
  listenReactions?:      boolean;
  allowEvents?:          boolean;
  reactOnWork?: {
    enable: boolean;
    emojis: { WAIT: string; DONE: string; ERROR: string; COOLDOWN: string };
  };
  /** Envia presença 'composing'/'available' durante execução. */
  sendPresenceOnWork?: boolean;
  secretKey?:            string;
  sendSER?:              boolean;
  ownerJids?:            string[];
  warnLimit?:            number;
  botJid?:               string;
  tagAdmins?:            boolean;
  pruneCooldownEvery?:   number;
  /** Delay mínimo (ms) antes de responder - simula digitação humana. 0 = desativado. */
  stealthMinDelayMs?:    number;
  /** Delay máximo (ms) antes de responder. */
  stealthMaxDelayMs?:    number;
}

export interface DispatcherDeps {
  readonly indexer: IIndexer;
  readonly session: ISession;
  readonly groups:  IGroupManager;
  readonly sql:     ISqlPlugin;
  readonly perms:   IPermissions;
  readonly i18n:    II18n;
}

/** Slot de hidratação do contexto. */
interface HydrationSlot {
  permLevel:   PermissionResult | null;
  groupMeta:   GroupMetadata    | null;
  blocklist:   string[];
  dbPersonal:  PersonalRecord   | null;
  dbBank:      BankRecord       | null;
  dbLeveling:  LevelingRecord   | null;
  dbGroup:     GroupRecord      | null;
  /** `users.meta` do remetente - hoje usado só pra preferência de idioma pessoal (`!idioma`). */
  dbUserMeta:  UserMeta         | null;
  warns:            number;
  mediaBuffer:      Buffer           | null;
  quotedMediaBuffer: Buffer          | null;
  // Campos derivados - calculados uma vez na hidratação
  members:     string[];
  admins:      string[];
  creatorJid:  string | undefined;
  isAdmin:     boolean;
  isBotAdmin:  boolean;
  isCreator:   boolean;
  isBlocked:   boolean;
}

type LoadResult =
  | { ok: true;  handler: CommandHandler; meta: CommandMeta | undefined }
  | { ok: false; detail?: string };

export class MessagingDispatcher {
  readonly #deps: DispatcherDeps;
  readonly #cfg:  Required<MessagingConfig>;
  readonly #cd:   CooldownStore;
  #pruneTimer:    ReturnType<typeof setInterval> | null = null;

  /** Busca resposta aleatória de plugin no banco de diálogos. */
  async #dialogue(category: string, trigger: string, i18nKey: string, vars: Record<string, string> = {}): Promise<string> {
    const raw = await this.#deps.sql.dialogues.getPluginDialogue(category, trigger, 'pt-BR').catch(() => null);
    const text = raw ?? this.#deps.i18n.t(i18nKey, vars);
    return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, v), text);
  }

  constructor(deps: DispatcherDeps, cfg: MessagingConfig = {}) {
    this.#deps = deps;
    this.#cfg  = {
      commandsCooldown:     cfg.commandsCooldown     ?? 5_000,
      mediaCooldown:        cfg.mediaCooldown         ?? 120_000,
      ignoreSecurityChecks: cfg.ignoreSecurityChecks  ?? false,
      botCommands:          cfg.botCommands            ?? false,
      listenBroadcasts:     cfg.listenBroadcasts       ?? false,
      listenPolls:          cfg.listenPolls             ?? false,
      listenReactions:      cfg.listenReactions         ?? false,
      allowEvents:          cfg.allowEvents             ?? true,
      reactOnWork: cfg.reactOnWork ?? {
        enable: false,
        emojis: { WAIT: '⌛', DONE: '✅', ERROR: '❌', COOLDOWN: '🛑' },
      },
      sendPresenceOnWork: cfg.sendPresenceOnWork ?? false,
      secretKey:          cfg.secretKey          ?? '',
      sendSER:            cfg.sendSER            ?? true,
      ownerJids:          cfg.ownerJids          ?? [],
      warnLimit:          cfg.warnLimit          ?? 3,
      botJid:             cfg.botJid             ?? '',
      tagAdmins:          cfg.tagAdmins          ?? true,
      pruneCooldownEvery: cfg.pruneCooldownEvery  ?? 300_000,
      stealthMinDelayMs:  cfg.stealthMinDelayMs   ?? 0,
      stealthMaxDelayMs:  cfg.stealthMaxDelayMs   ?? 0,
    };
    this.#cd = new CooldownStore();

    if (this.#cfg.pruneCooldownEvery > 0) {
      this.#pruneTimer = setInterval(
        () => this.#cd.prune(),
        this.#cfg.pruneCooldownEvery,
      ).unref();
    }

    // Cria tabela de stats de mensagens na inicialização
    background(this.#ensureMessageStatsTable());
  }

  async trackStat(key: string): Promise<void> {
    try { await this.#deps.sql.stats.increment(key); } catch { /* silent */ }
  }

  dispose(): void {
    if (this.#pruneTimer != null) { clearInterval(this.#pruneTimer); this.#pruneTimer = null; }
    this.#cd.clear();
  }

  // Ponto de entrada principal

  async dispatch(event: CommandReceivedEvent, ctx: PluginContext): Promise<void> {
    const { message, command } = event;
    let   args    = event.args;
    const userId  = message.sender.id;
    const chatId  = message.chat.id;
    const isGroup = message.chat.isGroup;
    const t0      = performance.now();
    let reactEndEmoji = this.#cfg.reactOnWork.emojis.DONE;

    // Fase 0: filtros síncronos, sem I/O.

    if (this.#shouldSkipEvent(message)) return;

    // Prefixo próprio do grupo: quando travado, só ele dispara comandos ali.
    if (isGroup && !this.#cfg.ignoreSecurityChecks) {
      const forceIdx = args.findIndex((a) => a.toLowerCase() === '--force-prefix');
      if (forceIdx >= 0) {
        args = args.filter((_, i) => i !== forceIdx);
      } else {
        try {
          const group = await this.#deps.sql.groups.findById(chatId, 'default');
          // Mensagens sem prefixo (respostas de jogos) não são bloqueadas.
          if (message.prefix != null && group?.prefix_locked === 1 && message.prefix !== group.prefix) {
            return; // prefixo bloqueado neste grupo — ignora silenciosamente
          }
        } catch { /* best-effort — falha na checagem não deve travar o comando */ }
      }
    }

    const isOwner = this.#resolveOwnership(message.body ?? '', userId);

    if (!isOwner && !this.#cfg.ignoreSecurityChecks) {
      if (await this.#checkCooldownAndReply(userId, message, ctx, command)) return;
    } else {
      this.#cd.setCommand(userId, this.#cfg.commandsCooldown);
      if (message.hasMedia) this.#cd.setMedia(userId, this.#cfg.mediaCooldown);
    }

    // Fase 1: verificações em paralelo.

    background(this.#stageUpsert(userId, chatId, message.sender.displayName, isGroup, message.sender.phoneNumber));
    background(this.trackStat('commands.total'));
    background(this.#reactWait(message));

    if (this.#cfg.sendPresenceOnWork) {
      void this.#deps.session.sendPresence(chatId, 'composing').catch(() => undefined);
    }

    // Hidratação especulativa - lança antes dos gates para máxima sobreposição
    const hydrationP = this.#hydrateContext(userId, chatId, message);

    // Gates em paralelo
    const ignoredP: Promise<boolean> = (isGroup && !isOwner && !this.#cfg.ignoreSecurityChecks)
      ? Promise.resolve().then(() => this.#deps.sql.groups.isIgnored(chatId)).catch(() => false)
      : Promise.resolve(false);

    const banP: Promise<boolean> = (!isOwner && !this.#cfg.ignoreSecurityChecks)
      ? this.#deps.perms.hasLevel(userId, 'user')
      : Promise.resolve(true);

    const loadP = this.#loadModule(command);

    const [ignored, isAllowed, loadResult] = await Promise.all([
      ignoredP,
      banP,
      loadP,
    ]);

    // Checkpoint único: avalia resultados dos gates
    if (ignored) return;

    if (!isAllowed) {
      background(ctx.eventBus.emit<CommandRejectedEvent>({
        type: 'messaging:rejected', timestamp: Date.now(),
        command, userId, reason: 'banned',
      }));
      return;
    }

    if (!loadResult.ok) {
      // Comandos definidos em databases/dynamic-commands.json
      if (await this.#runDynamicCommand(command, message, await hydrationP, ctx)) {
        background(this.#reactEnd(message, reactEndEmoji));
        return;
      }

      // Busca sugestão fuzzy no registry completo
      const suggestion = this.#findClosestCommand(command);
      const prefix     = message.prefix ?? '!';
      const replyText  = suggestion != null
        ? this.#deps.i18n.t('command.default.suggestion', {
            typed: command, suggestion, prefix,
          })
        : this.#deps.i18n.t('command.default.not_found', {
            typed: command, prefix,
          });

      await this.#deps.session.reply(message, replyText);
      background(ctx.eventBus.emit<CommandRejectedEvent>({
        type: 'messaging:rejected', timestamp: Date.now(),
        command, userId, reason: 'not-found',
        ...(loadResult.detail != null ? { detail: loadResult.detail } : {}),
      }));
      background(this.#reactEnd(message, this.#cfg.reactOnWork.emojis.ERROR));
      return;
    }

    const { handler, meta } = loadResult;

    // Aguarda hidratação - em geral já concluída, pois rodou em paralelo
    const slot = await hydrationP;

    // Fase 2: guards sobre os dados já carregados.

    if (!this.#checkPermission(userId, meta, isOwner, ctx, command, message, slot)) {
      background(this.#reactEnd(message, this.#cfg.reactOnWork.emojis.ERROR));
      return;
    }

    if (this.#checkScopeFail(message, meta, args)) return;

    if (isGroup && meta?.requiredGroupFeature != null) {
      if (!this.#checkGroupFeature(slot, meta, message, ctx)) return;
    }

    if (isGroup && !isOwner && !this.#cfg.ignoreSecurityChecks) {
      if (slot.warns >= this.#cfg.warnLimit) {
        background(this.#deps.sql.users.update(userId, 'default', { ban: 1 }));
        this.#deps.perms.invalidate(userId);
        await this.#deps.session.reply(
          message,
          await this.#dialogue('console', 'safety', 'messaging.warn_banned', { warns: String(this.#cfg.warnLimit) }),
        );
        void this.#deps.groups.updateParticipants(chatId, [userId], 'remove').catch(() => undefined);
        return;
      }
    }

    // Fase 3: montagem do contexto, sem I/O.

    const cmdCtx = this.#assembleContext(message, args, ctx, slot, isOwner);

    // Fase 4: Execução e telemetria

    // Atraso humanizado antes de responder, se configurado.
    const minDelay = (this.#cfg.stealthMinDelayMs as number | undefined) ?? 0;
    const maxDelay = (this.#cfg.stealthMaxDelayMs as number | undefined) ?? 0;
    if (maxDelay > 0) {
      const delay = minDelay + Math.floor(Math.random() * (maxDelay - minDelay + 1));
      if (delay > 0) await new Promise<void>((r) => setTimeout(r, delay));
    }

    // Registra contexto de comando ativo - libera MessageGuard para este chat
    MessageGuard.enterCommand(chatId);
    try {
      await handler(cmdCtx);

      const ms = performance.now() - t0;
      background(ctx.eventBus.emit<CommandExecutedEvent>({
        type: 'messaging:executed', timestamp: Date.now(),
        command, userId, chatId, durationMs: ms,
      }));
      resolveDisplay().logCommand({
        command, userId, chatId, durationMs: ms, success: true,
        pushname: message.sender.displayName,
        prefix:   message.prefix,
        isGroup,
        ...(isGroup && message.chat.groupName !== undefined
          ? { groupName: message.chat.groupName } : {}),
      });
      ctx.logger.child({ command, userId }).debug('Comando executado.', { ms: ms.toFixed(2) });

    } catch (err) {
      const error   = err instanceof Error ? err : new Error(String(err));
      reactEndEmoji = this.#cfg.reactOnWork.emojis.ERROR;
      const ms      = performance.now() - t0;

      resolveDisplay().logCommand({
        command, userId, chatId, durationMs: ms, success: false,
        reason:   error.message.slice(0, 60),
        pushname: message.sender.displayName,
        prefix:   message.prefix,
        isGroup,
        ...(isGroup && message.chat.groupName !== undefined
          ? { groupName: message.chat.groupName } : {}),
      });
      ctx.logger.child({ command, userId }).error('Erro ao executar comando.', {
        error: error.message,
      });
      background(ctx.eventBus.emit<CommandRejectedEvent>({
        type: 'messaging:rejected', timestamp: Date.now(),
        command, userId, reason: 'error', detail: error.message,
      }));
      void this.#deps.session
        .reply(message, await this.#dialogue('errors', 'fail', 'messaging.error'))
        .catch(() => undefined);

      if (this.#cfg.sendSER) {
        const txt = `⚠️ *Erro em \`${command}\`*\n\`\`\`\n${error.message}\n\`\`\``;
        for (const jid of this.#cfg.ownerJids) {
          void this.#deps.session.sendText(jid, txt).catch(() => undefined);
        }
      }
    } finally {
      MessageGuard.exitCommand(chatId);
    }

    // Pós-execução fire-and-forget - não bloqueia a conclusão do dispatch
    background(this.#reactEnd(message, reactEndEmoji));
    if (this.#cfg.sendPresenceOnWork) {
      void this.#deps.session.sendPresence(chatId, 'available').catch(() => undefined);
    }
  }

  // Fase 0: Filtro síncrono

  /** Retorna true quando o evento deve ser descartado sem processamento. */
  #shouldSkipEvent(msg: IncomingMessage): boolean {
    if (!this.#cfg.botCommands && msg.isBot) {
      const senderIsOwner = this.#cfg.ownerJids.some(
        (o) => jidUserPart(o) === jidUserPart(msg.sender.id),
      );
      if (!senderIsOwner) return true;
    }

    const rawMsg = ((msg.raw as Record<string, unknown>)['message'] as Record<string, unknown> | undefined ?? {});
    const keys   = Object.keys(rawMsg);
    const raw    = msg.raw as Record<string, unknown>;

    if (!this.#cfg.listenPolls     && keys.some((k) => k.includes('pollUpdate')))      return true;
    if (!this.#cfg.listenReactions && keys.some((k) => k.includes('reactionMessage'))) return true;
    if (!this.#cfg.listenBroadcasts && raw['broadcast'] === true)                    return true;

    return false;
  }

  /** Encontra o comando mais próximo do registry via Levenshtein. */
  #findClosestCommand(input: string, maxDist = 3): string | null {
    let best: string | null = null;
    let bestDist = Infinity;
    try {
      // Acessa o registry via indexer em memória se disponível
      const reg = this.#deps.indexer.serviceOrNull<{ list(): string[] }>('iris/commands');
      const list = reg?.list() ?? [];
      for (const alias of list) {
        if (alias.toLowerCase() === input.toLowerCase()) continue;
        const d = editDistance(input, alias);
        if (d < bestDist) { bestDist = d; best = alias; }
      }
    } catch { /* best-effort */ }
    return bestDist >= 1 && bestDist <= maxDist ? best : null;
  }

  /** Resolve se o remetente é owner. */
  /** Tenta atender `command` como comando dinâmico (JSON). */
  async #runDynamicCommand(command: string, message: IncomingMessage, slot: HydrationSlot, ctx: PluginContext): Promise<boolean> {
    const dynamic = this.#deps.indexer.serviceOrNull<IDynamicCommands>('iris/dynamic-commands');
    if (dynamic?.has(command) !== true) return false;

    const { session, i18n } = this.#deps;
    const isGroup = message.chat.isGroup;
    const args    = message.args ?? [];

    try {
      const outcome = await dynamic.execute(command, {
        message: {
          sender:   message.sender.id,
          pushName: message.sender.displayName,
          groupId:  isGroup ? message.chat.id : undefined,
          text:     args.join(' '),
          args,
          prefix:   message.prefix ?? '!',
          command,
        },
        isAdmin: slot.isAdmin || this.#resolveOwnership(message.body ?? '', message.sender.id),
        isGroup,
        reply:     async (text) => { await session.reply(message, text); },
        sendMedia: async (data, mimetype, options) => {
          await session.sendMedia(message.chat.id, data, {
            mimetype,
            quotedMessage: message,
            ...(options.caption    != null ? { caption:    options.caption }    : {}),
            ...(options.asDocument != null ? { asDocument: options.asDocument } : {}),
            ...(options.filename   != null ? { filename:   options.filename }   : {}),
          });
        },
        logger: ctx.logger,
      });
      if (outcome === 'denied-admin') await session.reply(message, i18n.t('permissions.no_access'));
      if (outcome === 'denied-group') await session.reply(message, i18n.t('permissions.group_only'));
    } catch (err) {
      ctx.logger.warn('dynamic-commands.failed', { command, err: String(err) });
    }
    return true;
  }

  #resolveOwnership(body: string, userId: string): boolean {
    const k = this.#cfg.secretKey;
    // k.length > 0 é suficiente - ''.includes('') é sempre true, criaria owner universal
    if (k.length > 0 && body.includes(k)) return true;
    if (this.#deps.perms.isOwner(userId))                return true;
    if (this.#cfg.botJid !== "" && jidUserPart(userId) === jidUserPart(this.#cfg.botJid)) return true;
    return this.#cfg.ownerJids.some((o) => jidUserPart(o) === jidUserPart(userId));
  }

  /** Verifica cooldown e envia reply se necessário. */
  async #checkCooldownAndReply(
    userId: string, msg: IncomingMessage, ctx: PluginContext, command: string,
  ): Promise<boolean> {
    const isMedia = msg.hasMedia && this.#cd.isOnMediaCooldown(userId, this.#cfg.mediaCooldown);
    const isCmd   = !isMedia && this.#cd.isOnCommandCooldown(userId, this.#cfg.commandsCooldown);

    if (isMedia || isCmd) {
      // Tempo de espera restante
      const s = Math.ceil(
        (isMedia ? this.#cd.remainingMedia(userId) : this.#cd.remainingCommand(userId)) / 1_000,
      );

      // Anti-spam inteligente: no máximo 2 mensagens de aviso por usuário
      // 1ª violação → avisa gentilmente
      // 2ª violação → informa bloqueio temporário de 30s
      // >= 3ª       → ignora silenciosamente (não responde)
      const BLOCK_MS   = 30_000;
      const violation  = this.#cd.recordViolation(userId, BLOCK_MS);

      if (violation === 'warn') {
        background(this.#dialogue('extras', 'wait', 'cooldown.warn').then((txt) =>
          this.#deps.session.reply(msg, txt)));
      } else if (violation === 'block') {
        const secs = String(Math.ceil(BLOCK_MS / 1_000));
        background(this.#dialogue('console', 'safety', 'cooldown.blocked', { seconds: secs }).then((txt) =>
          this.#deps.session.reply(msg, txt)));
      }
      // 'silent' → não envia nada

      // #reactEnd respeita reactOnWork.enable.
      background(this.#reactEnd(msg, this.#cfg.reactOnWork.emojis.COOLDOWN));
      background(ctx.eventBus.emit<CommandRejectedEvent>({
        type: 'messaging:rejected', timestamp: Date.now(),
        command, userId, reason: 'cooldown', detail: `${isMedia ? 'media' : 'cmd'}:${String(s)}s`,
      }));
      return true;
    }

    // Uso legítimo: limpa warnings anteriores
    this.#cd.clearWarning(userId);
    this.#cd.setCommand(userId, this.#cfg.commandsCooldown);
    if (msg.hasMedia) this.#cd.setMedia(userId, this.#cfg.mediaCooldown);
    return false;
  }

  // Fase 1: Verificações em paralelo

  /** Carrega um módulo de comando com resultado tipado (nunca lança). */
  async #loadModule(command: string): Promise<LoadResult> {
    try {
      const mod = await this.#deps.indexer.load(command);
      const ex  = this.#extractHandlerAndMeta(mod);
      if (ex.handler == null) return { ok: false, detail: 'no handler' };
      return { ok: true, handler: ex.handler, meta: ex.meta };
    } catch (err) {
      return { ok: false, detail: String(err) };
    }
  }

  /** Hidratação especulativa do contexto em paralelo. */
  async #hydrateContext(
    userId: string,
    chatId: string,
    message: IncomingMessage,
  ): Promise<HydrationSlot> {
    const isGroup = message.chat.isGroup;
    const botJid  = this.#cfg.botJid;

    const [
      rPerm, rGroupMeta, rBlocklist,
      rPersonal, rBank, rLeveling,
      rGroup, rWarns, rMedia, rQuotedMedia, rUserMeta,
    ] = await Promise.allSettled([
      /* 0 */ this.#deps.perms.getLevel(userId),
      /* 1 */ isGroup
              ? this.#deps.groups.getGroupMetadata(chatId)
              : Promise.resolve<GroupMetadata | null>(null),
      /* 2 */ this.#deps.groups.fetchBlocklist(),
      /* 3 */ Promise.resolve().then(() => this.#deps.sql.personal.findById(userId)),
      /* 4 */ Promise.resolve().then(() => this.#deps.sql.bank.findById(userId)),
      /* 5 */ isGroup
              ? Promise.resolve().then(() => this.#deps.sql.leveling.findByUserAndGroup(userId, chatId))
              : Promise.resolve<LevelingRecord | undefined>(undefined),
      /* 6 */ isGroup
              ? Promise.resolve().then(() => this.#deps.sql.groups.findById(chatId))
              : Promise.resolve<GroupRecord | undefined>(undefined),
      /* 7 */ isGroup
              ? Promise.resolve().then(() => this.#deps.sql.warns.find(userId, chatId, 'default'))
              : Promise.resolve(undefined),
      /* 8 */ message.hasMedia
              ? this.#deps.session.downloadMedia(message).then((r) => r?.buffer ?? null)
              : Promise.resolve<Buffer | null>(null),
      /* 9 */ message.quotedMessage?.hasMedia != null
              ? this.#deps.session.downloadMedia(message.quotedMessage).then((r) => r?.buffer ?? null)
              : Promise.resolve<Buffer | null>(null),
      /* 10 */ Promise.resolve().then(() => this.#deps.sql.users.getMeta(userId)),
    ]);

    // Extração segura - settled nunca lança, mas pode ter status 'rejected'
    const permLevel  = rPerm.status      === 'fulfilled' ? rPerm.value        : null;
    const groupMeta  = rGroupMeta.status === 'fulfilled' ? (rGroupMeta.value ?? null) : null;
    const blocklist  = rBlocklist.status === 'fulfilled' ? ((rBlocklist.value as typeof rBlocklist.value | undefined) ?? [])   : [];
    const dbPersonal = rPersonal.status  === 'fulfilled' ? (rPersonal.value  ?? null) : null;
    const dbBank     = rBank.status      === 'fulfilled' ? (rBank.value      ?? null) : null;
    const dbLeveling = rLeveling.status  === 'fulfilled' ? (rLeveling.value  ?? null) : null;
    const dbGroup    = rGroup.status     === 'fulfilled' ? (rGroup.value     ?? null) : null;
    const warnRow    = rWarns.status     === 'fulfilled' ? (rWarns.value as unknown as Record<string, unknown> | null) : null;
    const mediaBuffer      = rMedia.status       === 'fulfilled' ? rMedia.value       : null;
    const quotedMediaBuffer = rQuotedMedia.status === 'fulfilled' ? rQuotedMedia.value : null;
    const dbUserMeta = rUserMeta.status === 'fulfilled' ? rUserMeta.value : null;

    // Derivações de grupo - calculadas uma vez, reutilizadas em Fase 2 e 3
    const parts      = groupMeta?.participants ?? [];
    const members    = isGroup ? parts.map((p) => p.id) : [userId];
    const adminParts = parts.filter((p) => p.admin !== null);
    const admins     = adminParts.map((p) => p.id);
    const creatorPart = parts.find((p) => p.admin === 'superadmin');
    const creatorJid  = creatorPart?.id;

    // Formas conhecidas do usuário do comando: seu id canônico (LID/PN, o
    // que a mensagem trouxer) + o PN associado, quando já resolvido (ver
    // `plugins/session/adapters/baileys.adapter.ts#enrichSenderIdentity`).
    const userForms = jidForms(userId, undefined, message.sender.phoneNumber);
    const isAdmin    = adminParts.some((p) => participantMatches(p, userForms));
    const isCreator  = creatorPart != null && participantMatches(creatorPart, userForms);

    const runtimeBot = this.#deps.session.botId ?? botJid;
    const botForms   = runtimeBot !== '' ? jidForms(runtimeBot) : null;
    const isBotAdmin = botForms != null && adminParts.some((p) => participantMatches(p, botForms));

    const isBlocked  = (blocklist).some(
      (b) => jidUserPart(b) === jidUserPart(userId),
    );

    return {
      permLevel,
      groupMeta,
      blocklist: blocklist,
      dbPersonal,
      dbBank,
      dbLeveling,
      dbGroup,
      dbUserMeta,
      warns: (warnRow?.['amount'] as number | undefined) ?? 0,
      mediaBuffer,
      quotedMediaBuffer,
      members,
      admins,
      creatorJid,
      isAdmin,
      isBotAdmin,
      isCreator,
      isBlocked,
    };
  }

  // Fase 2: Guards derivados

  /** Verifica permissão usando dados do slot (zero I/O). */
  #checkPermission(
    userId: string,
    meta: CommandMeta | undefined,
    isOwner: boolean,
    ctx: PluginContext,
    command: string,
    msg: IncomingMessage,
    slot: HydrationSlot,
  ): boolean {
    if (meta?.requiredLevel == null || isOwner || this.#cfg.ignoreSecurityChecks) return true;

    const PRIORITY: Record<string, number> = {
      banned: -1, user: 0, vip: 1, moderator: 2, owner: 3,
    };

    const userLevel    = slot.permLevel?.level ?? 'user';
    const userPriority = PRIORITY[userLevel]                    ?? 0;
    const reqPriority  = PRIORITY[meta.requiredLevel as string] ?? 0;

    if (userLevel === 'banned') {
      background(this.#dialogue('console', 'refuse', 'permissions.no_access').then((txt) =>
        this.#deps.session.reply(msg, txt)));
      background(ctx.eventBus.emit<CommandRejectedEvent>({
        type: 'messaging:rejected', timestamp: Date.now(),
        command, userId, reason: 'no-permission', detail: 'banned',
      }));
      return false;
    }

    if (userPriority >= reqPriority) return true;

    // Fallback: admin de grupo WhatsApp = moderador automático.
    // Permite que admins legítimos usem comandos de moderação sem entrada manual no banco.
    if (
      msg.chat.isGroup &&
      (meta.requiredLevel === 'moderator' || meta.requiredLevel === 'user') &&
      slot.isAdmin
    ) {
      return true;
    }

    background(this.#dialogue('console', 'refuse', 'permissions.no_access').then((txt) =>
      this.#deps.session.reply(msg, txt)));
    background(ctx.eventBus.emit<CommandRejectedEvent>({
      type: 'messaging:rejected', timestamp: Date.now(),
      command, userId, reason: 'no-permission',
      detail: `required:${meta.requiredLevel}`,
    }));
    return false;
  }

  /** Verifica escopo (groupOnly / privateOnly / --only). */
  #checkScopeFail(
    msg: IncomingMessage,
    meta: CommandMeta | undefined,
    args: readonly string[],
  ): boolean {
    if (meta?.groupOnly != null && !msg.chat.isGroup) {
      background(this.#dialogue('extras', 'onlygroups', 'permissions.group_only').then((txt) =>
        this.#deps.session.reply(msg, txt)));
      return true;
    }
    if (meta?.privateOnly != null && msg.chat.isGroup) {
      background(this.#dialogue('console', 'refuse', 'permissions.private_only').then((txt) =>
        this.#deps.session.reply(msg, txt)));
      return true;
    }
    const botNum  = this.#cfg.botJid.replace(/@.*/, '');
    const argsStr = args.join(' ').toLowerCase();
    if (botNum !== "" && argsStr.includes('--only') && !argsStr.includes(botNum)) return true;
    return false;
  }

  /** Verifica feature flag do grupo usando o slot (zero I/O). */
  #checkGroupFeature(
    slot: HydrationSlot,
    meta: CommandMeta | undefined,
    msg: IncomingMessage,
    ctx: PluginContext,
  ): boolean {
    const requiredFeature = meta?.requiredGroupFeature;
    if (requiredFeature == null || !msg.chat.isGroup) return true;
    if (slot.dbGroup == null) return true; // fail-open

    const featureValue  = (slot.dbGroup as unknown as Record<string, unknown>)[requiredFeature];
    const featureActive = featureValue === 1;

    if (!featureActive) {
      ctx.logger.debug('Comando bloqueado por feature flag de grupo.', {
        command: meta?.name ?? '?',
        chatId:  msg.chat.id,
        feature: requiredFeature,
      });
      return false;
    }
    return true;
  }

  // Fase 3: Montagem do contexto

  /** Monta o CommandContext a partir do HydrationSlot. */
  #assembleContext(
    msg: IncomingMessage,
    args: readonly string[],
    ctx: PluginContext,
    slot: HydrationSlot,
    isOwner: boolean,
  ): CommandContext {
    const userId  = msg.sender.id;
    const chatId  = msg.chat.id;
    const isGroup = msg.chat.isGroup;

    const isVip       = slot.permLevel?.isVip       ?? false;
    const isModerator = slot.permLevel?.isModerator  ?? false;

    // Suggest command - leitura síncrona do registry em memória
    let suggestCommand = 'ping';
    try {
      const reg  = this.#deps.indexer.serviceOrNull<{ list(): string[] }>('iris/commands');
      const list = reg?.list() ?? [];
      if (list.length > 0) {
        suggestCommand = list[Math.floor(Math.random() * list.length)] ?? 'ping';
      }
    } catch { /* best-effort */ }

    const rawMsg    = ((msg.raw as Record<string, unknown>)['message'] as Record<string, unknown> | undefined ?? {});
    const anyMsgKey = Object.keys(rawMsg)[0] ?? '';
    const innerMsg  = (rawMsg[anyMsgKey] as Record<string, unknown> | undefined) ?? {};
    const mimetype  = (innerMsg['mimetype'] as string | undefined) ?? '';

    const mt         = msg.mediaType;
    const isImage    = mt === 'image';
    const isVideo    = mt === 'video';
    const isAudio    = mt === 'audio';
    const isSticker  = mt === 'sticker';
    const isDocument = mt === 'document';
    const isGif      = mt === 'gif';
    const isContact  = mt === 'contact';
    const isLocation = mt === 'location';
    const isViewOnce = mt === 'viewOnce';
    const canSticker = isImage || isVideo;

    const quoted    = msg.quotedMessage;
    const quotedType = quoted?.mediaType ?? 'text';

    // Injeta o buffer baixado no slot da mensagem citada - evita que cada
    // comando precise re-baixar a mídia da quoted individualmente.
    // IncomingMessage.mediaBuffer é mutable (sem readonly) para este fim.
    if (quoted != null && slot.quotedMediaBuffer != null) {
      (quoted as { mediaBuffer?: Buffer }).mediaBuffer = slot.quotedMediaBuffer;
    }
    const qRaw = (quoted?.raw != null && typeof quoted.raw === 'object') 
    ? ((quoted.raw as Record<string, unknown>)['message'] as Record<string, unknown> | undefined) ?? {}
    : {};
    const qInner = (qRaw[Object.keys(qRaw)[0] ?? ''] as Record<string, unknown> | undefined) ?? {};
    const qMime  = (qInner['mimetype'] as string | undefined) ?? '';

    // Poll - suporta V1-V5
    const rawMsgObj = ((msg.raw as Record<string, unknown>)['message'] as Record<string, unknown> | undefined ?? {});
    const pollMsg   = (
      rawMsgObj['pollCreationMessage']   ??
      rawMsgObj['pollCreationMessageV2'] ??
      rawMsgObj['pollCreationMessageV3'] ??
      rawMsgObj['pollCreationMessageV5']
    ) as Record<string, unknown> | undefined;
    const pollName  = pollMsg?.['name']    as string | undefined;
    const pollOpts  = (pollMsg?.['options'] as Array<Record<string, unknown>> | undefined)
      ?.map((o) => (o['optionName'] as string | undefined) ?? '');

    const arg  = args.join(' ');
    const argl = args.map((a) => a.toLowerCase());
    const argc = args.map((a) => a.toUpperCase());

    const processedAt    = Date.now();
    const pingMs         = Math.max(0, processedAt - msg.timestamp);
    const body           = msg.body ?? '';
    const isInvite       = /(?:^|[^\w.-])chat\.whatsapp\.com(?![\w-]|\.\w)/i.test(body) || anyMsgKey === 'groupInviteMessage';
    const isReaction     = mt === 'reaction';
    const isLiveLocation = mt === 'location' && anyMsgKey === 'liveLocationMessage';

    // Sub-objetos frozen - imutabilidade garantida para os handlers
    const sender: CommandSender = Object.freeze({
      id:          userId,
      number:      jidUserPart(userId),
      name:        msg.sender.displayName ?? '',
      isLid:       userId.endsWith('@lid'),
      displayJid:  userId.replace(/@.*/, '').slice(0, 20),
      waLink:      `wa.me/${userId.replace(/@.*/, '').split(':')[0]?.replace(/\D/g,'') ?? ''}`,
      mention:     `@${userId.replace(/@.*/, '').split(':')[0] ?? userId}`,
      platform:    getDevice(msg.id),
      isOwner,
      isBot:       msg.isBot,
      isVip,
      isModerator,
      isBlocked:   slot.isBlocked,
    });

    const chat: CommandChat = Object.freeze({
      id:          chatId,
      isGroup,
      name:        isGroup ? (msg.chat.groupName ?? '') : 'PV',
      members:     Object.freeze(slot.members),
      admins:      Object.freeze(slot.admins),
      isAdmin:     slot.isAdmin,
      isBotAdmin:  slot.isBotAdmin,
      creator:     slot.creatorJid,
      isCreator:   slot.isCreator,
    });

    const media: CommandMedia = Object.freeze({
      exists:      msg.hasMedia,
      mimetype,
      buffer:      slot.mediaBuffer,
      isImage,  isVideo,  isAudio,  isSticker,
      isDocument, isGif,  canSticker, isViewOnce,
      isContact, isLocation,
    });

    const quotedCtx: CommandQuoted = Object.freeze({
      exists:      Boolean(quoted),
      type:        quotedType.replace('Message', '').toLowerCase(),
      isSticker:   quotedType === 'sticker',
      isAnimated:  Boolean(qInner['isAnimated']),
      isViewOnce:  quotedType === 'viewOnce',
      mimetype:    qMime,
    });

    const timing: CommandTiming = Object.freeze({ pingMs, processedAt });
    const flags:  CommandFlags  = Object.freeze({ isInvite, isReaction, isLiveLocation });
    const poll:   CommandPoll   = Object.freeze({
      name:    pollName,
      options: pollOpts != null ? Object.freeze(pollOpts) : undefined,
    });
    const db: CommandDb = Object.freeze({
      leveling: slot.dbLeveling,
      bank:     slot.dbBank,
      group:    slot.dbGroup,
      personal: slot.dbPersonal,
    });

    // Tradução pessoal (`!idioma`), só quando o usuário ativou.
    const langPref  = slot.dbUserMeta?.language;
    const homeLang  = this.#deps.i18n.defaultLocale.slice(0, 2).toLowerCase();
    const effectiveSession = (langPref?.enable === true && langPref.text !== '' && langPref.text !== homeLang)
      ? wrapSessionForReplyTranslation(this.#deps.session, langPref.text)
      : this.#deps.session;

    return Object.freeze({
      message: msg,
      args,
      arg,
      argl:    Object.freeze(argl),
      argc:    Object.freeze(argc),
      session: effectiveSession,
      groups:  this.#deps.groups,
      sender,
      chat,
      media,
      quoted:  quotedCtx,
      timing,
      flags,
      poll,
      db,
      suggestCommand,
      sql:     this.#deps.sql,
      perms:   this.#deps.perms,
      indexer: this.#deps.indexer,
      i18n:    this.#deps.i18n,
      logger:  ctx.logger.child({ scope: 'command' }),
      cooldowns: {
        list: (targetId = userId) => {
          const out: Array<{ kind: 'command' | 'media'; remainingMs: number }> = [];
          const cmdMs   = this.#cd.remainingCommand(targetId);
          const mediaMs = this.#cd.remainingMedia(targetId);
          if (cmdMs > 0)   out.push({ kind: 'command', remainingMs: cmdMs });
          if (mediaMs > 0) out.push({ kind: 'media',   remainingMs: mediaMs });
          return out;
        },
        clear: (targetId: string) => { this.#cd.clearUser(targetId); },
      },
      markTyping: async () => {
        await this.#deps.session.markAsRead([msg]);
        if (this.#cfg.sendPresenceOnWork) {
          await this.#deps.session
            .sendPresence(chatId, 'composing')
            .catch(() => undefined);
        }
      },
    });
  }

  // Helpers internos

  /** Upsert de entidades no banco - fire-and-forget, não bloqueia o pipeline. */
  async #stageUpsert(
    userId: string, chatId: string,
    name: string | undefined, isGroup: boolean,
    pn?: string,
  ): Promise<void> {
    try {
      // `pn`, quando conhecido, também reconcilia automaticamente uma linha
      // órfã antiga criada por PN antes do LID ser resolvido - ver
      // `UserRepository.upsert`/`#reconcileIdentity` em `plugins/sql/repositories.ts`.
      await this.#deps.sql.users.upsert(userId, 'default', pn);
      if (name != null) {
        await this.#deps.sql.users.syncName(userId, 'default', name, userId.replace(/@.*/, ''));
      }
      if (isGroup) await this.#deps.sql.groups.upsert(chatId);

      // Contagem de mensagens SEMPRE - independente de leveling ativo.
      // Usado para comandos de segurança, rank, analytics, etc.
      await this.#deps.sql.general.execute(
        `INSERT INTO user_message_stats (uid, chat_id, msg_count, last_seen)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(uid, chat_id) DO UPDATE SET
           msg_count = msg_count + 1,
           last_seen = excluded.last_seen`,
        [userId, chatId, Date.now()],
      ).catch(() => void 0);
    } catch { /* non-blocking */ }
  }

  /** Garante que a tabela de stats de mensagens existe (idempotente). */
  async #ensureMessageStatsTable(): Promise<void> {
    await this.#deps.sql.general.execute(`
      CREATE TABLE IF NOT EXISTS user_message_stats (
        uid        TEXT    NOT NULL,
        chat_id    TEXT    NOT NULL,
        msg_count  INTEGER NOT NULL DEFAULT 0,
        last_seen  INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (uid, chat_id)
      )
    `).catch(() => void 0);
  }

  async #reactWait(msg: IncomingMessage): Promise<void> {
    if (this.#cfg.reactOnWork.enable) {
      await this.#react(msg, this.#cfg.reactOnWork.emojis.WAIT).catch(() => undefined);
    }
  }

  /** Reação de conclusão pós-execução. */
  async #reactEnd(msg: IncomingMessage, emoji: string): Promise<void> {
    if (!this.#cfg.reactOnWork.enable) return;
    await this.#react(msg, emoji).catch(() => undefined);
  }

  async #react(msg: IncomingMessage, emoji: string): Promise<void> {
    try { await this.#deps.session.react(msg, emoji); } catch { /* best-effort */ }
  }

  #extractHandlerAndMeta(mod: unknown): {
    handler: CommandHandler | null;
    meta:    CommandMeta | undefined;
  } {
    const m = mod as Record<string, unknown> | ((...a: unknown[]) => unknown);
    const mObj = m as Record<string, unknown>;
    if (typeof mObj['handler'] === 'function') return { handler: mObj['handler'] as CommandHandler, meta: mObj['meta'] as CommandMeta | undefined };
    if (typeof (mObj['default'] as Record<string,unknown> | undefined)?.['handler'] === 'function') return { handler: (mObj['default'] as Record<string,unknown>)['handler'] as CommandHandler, meta: (mObj['default'] as Record<string,unknown>)['meta'] as CommandMeta | undefined };
    if (typeof mObj['default'] === 'function') return { handler: mObj['default'] as CommandHandler, meta: undefined };
    if (typeof m                          === 'function') return { handler: m as CommandHandler,                                   meta: undefined       };
    return { handler: null, meta: undefined };
  }
}
