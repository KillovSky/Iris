// Adapter do Baileys 7.x para a Íris.

import type {
  SendTextOptions, SendMediaOptions, PresenceType,
  GroupMetadata, GroupParticipant, ParticipantAction,
  GroupSetting, GroupAddMode, JoinRequestParticipant,
  MessageKey, MessageSender, ConnectionState, IncomingMessage,
  PrivacyValue, PrivacyOnlineValue, PrivacyGroupAddValue,
  ReadReceiptsValue, PrivacyCallValue, ChannelMetadata,
  SessionCallData, SoundStickerInput,
} from '../contracts.js';
import type { ISessionAdapter, SessionAdapterConnectOptions } from '../index.js';
import type { WASocket, WAConnectionUpdate, WAMessage, WAAnyRegularMessageContent } from '../../../types/baileys.js';
import { getBaileysSocketConfig, validateBaileysConfig } from '../config.js';
import { createAuthState } from './sql-auth-state.adapter.js';
import type { BaileysAuthState } from './sql-auth-state.adapter.js';
import { loadBaileys } from './load-baileys.js';
import { sendSoundSticker } from './sound-sticker.js';
import type { SoundStickerModule, SoundStickerParams, SoundStickerSocket } from './sound-sticker.js';
import { TtlCache } from './ttl-cache.js';
import type { ILogger } from '../../../contracts/logger.js';
import { formatError } from '../../../utils/error-format.js';
import { background } from '../../../utils/background.js';
import { orElse } from '../../../utils/or-else.js';

/** Shape mínimo do módulo Baileys usado por este adapter (carregado por `import()` dinâmico). */
interface BaileysModuleShape {
  makeWASocket(config: Record<string, unknown>): WASocket;
  DisconnectReason?: Record<string, number>;
  fetchLatestBaileysVersion(): Promise<{ version: number[]; isLatest?: boolean }>;
  /**
   * Envolve o `SignalKeyStore` (nosso `state.keys`, hoje resolvido por SQLite/node:sqlite/multi-file)
   * com uma camada de cache em memória.
   */
  makeCacheableSignalKeyStore?(
    store: BaileysAuthState['keys'],
    logger: unknown,
  ): BaileysAuthState['keys'];
}

/** Alias local - mantém o nome histórico usado no restante do arquivo. */
type BaileysSocket = WASocket;

/** Logger mínimo compatível com o `ILogger` do Baileys. */
interface SilentLogger {
  level: string;
  trace(...a: unknown[]): void;
  debug(...a: unknown[]): void;
  info(...a: unknown[]): void;
  warn(...a: unknown[]): void;
  error(...a: unknown[]): void;
  fatal(...a: unknown[]): void;
  child(...a: unknown[]): SilentLogger;
}

function createSilentLogger(): SilentLogger {
  const logger: SilentLogger = {
    level: 'silent',
    trace: () => {}, debug: () => {}, info: () => {},
    warn:  () => {}, error: () => {}, fatal: () => {},
    child: () => logger,
  };
  return logger;
}

/** Extrai o user part de um JID, removendo sufixos de device (:N), agente (_N) e servidor (@...). */
function jidUser(jid: string | null | undefined): string {
  if (jid == null) return '';
  const at      = jid.indexOf('@');
  const raw     = at >= 0 ? jid.slice(0, at) : jid;
  const noAgent = raw.split('_')[0] ?? raw;
  return (noAgent.split(':')[0] ?? noAgent);
}

/** Compara dois JIDs ignorando servidor, device e agente. */
function jidMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (a == null || b == null) return false;
  return jidUser(a) === jidUser(b);
}

/** Host de placeholder que aparece em `url` de algumas mídias e não resolve. */
const PLACEHOLDER_MEDIA_HOST = 'a.whatsapp.net';
/** Host padrão de download de mídia do WhatsApp. */
const DEFAULT_MEDIA_HOST     = 'mmg.whatsapp.net';

/** Tempo máximo esperando a versão mais recente do WhatsApp Web. */
const VERSION_LOOKUP_TIMEOUT_MS = 5_000;
/** Validade do cache de metadados de grupo entregue ao Baileys. */
const GROUP_CACHE_TTL_MS        = 5 * 60_000;

/**
 * Extrai o JID de um participante vindo de eventos do Baileys 7.x, onde `participants` é uma lista de
 * objetos (`{ id, lid, phoneNumber }`).
 */
function participantJid(p: unknown): string {
  if (typeof p === 'string') return normalizeJid(p);
  const o = (p ?? {}) as Record<string, unknown>;
  const raw = (o['id'] ?? o['lid'] ?? o['phoneNumber']) as string | undefined;
  return normalizeJid(raw);
}

/** Chave usada no armazenamento de mensagens de `getMessage`. */
function messageStoreKey(key: { remoteJid?: string | null; id?: string | null }): string {
  return `${key.remoteJid ?? ''}:${key.id ?? ''}`;
}

/** Normaliza JID para @s.whatsapp.net sem sufixo de device (converte c.us). */
function normalizeJid(jid: string | null | undefined): string {
  if (jid == null) return '';
  const at  = jid.indexOf('@');
  if (at < 0) return jid;
  const srv  = jid.slice(at + 1);
  const user = jidUser(jid);
  return `${user}@${srv === 'c.us' ? 's.whatsapp.net' : srv}`;
}

/**
 * Shape mínimo do `signalRepository.lidMapping` exposto pelo socket do Baileys (`Socket/socket.ts`,
 * retornado como `sock.signalRepository`).
 */
interface SignalRepositoryLidMapping {
  getPNForLID(lid: string): Promise<string | null>;
  getLIDForPN(pn: string): Promise<string | null>;
}

/** Wrappers que contêm mensagem interna - desempacotados por #unwrapMessage. */
const WRAPPER_TYPES: readonly string[] = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'editedMessage',
  'associatedChildMessage',
  'groupStatusMessage',
  'groupStatusMessageV2',
];

/** Tipos com binário descriptografável via `downloadMediaMessage`. */
const MEDIA_TYPES_SET = new Set([
  'imageMessage',
  'videoMessage',
  'audioMessage',
  'documentMessage',
  'stickerMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
  'ptvMessage',           // video note (circle video)
  'productMessage',       // product image
]);

/** Mapa completo de tipo Baileys → MediaType da Íris. */
const MEDIA_TYPE_MAP: Record<string, IncomingMessage['mediaType']> = {
  // Texto
  conversation:                   'text',
  extendedTextMessage:             'text',
  // Imagem
  imageMessage:                    'image',
  // Vídeo
  videoMessage:                    'video',
  ptvMessage:                      'video',    // video note (círculo)
  // Áudio
  audioMessage:                    'audio',
  // Documento
  documentMessage:                 'document',
  documentWithCaptionMessage:      'document',
  productMessage:                  'document', // imagem de produto
  // Sticker
  stickerMessage:                  'sticker',
  stickerPackMessage:              'sticker',
  // Localização
  locationMessage:                 'location',
  liveLocationMessage:             'location',
  // Contato
  contactMessage:                  'contact',
  contactsArrayMessage:            'contact',
  // Reação
  reactionMessage:                 'reaction',
  // View Once
  viewOnceMessage:                 'viewOnce',
  viewOnceMessageV2:               'viewOnce',
  viewOnceMessageV2Extension:      'viewOnce',
  // Poll - V1 até V5
  pollCreationMessage:             'poll',
  pollCreationMessageV2:           'poll',
  pollCreationMessageV3:           'poll',
  pollCreationMessageV5:           'poll',
  pollUpdateMessage:               'poll',
  pollResultSnapshotMessage:       'poll',
  // Evento de calendário
  eventMessage:                    'event',
  // Álbum de mídia (agrupa imagens/vídeos)
  albumMessage:                    'album',
  // Convite de grupo
  groupInviteMessage:              'text',
  newsletterAdminInviteMessage:    'text',
  // Pin
  pinInChatMessage:                'text',
  // UI interativa
  templateMessage:                 'text',
  buttonsMessage:                  'text',
  listMessage:                     'text',
  interactiveMessage:              'text',
  interactiveResponseMessage:      'text',
  buttonsResponseMessage:          'text',
  templateButtonReplyMessage:      'text',
  listResponseMessage:             'text',
  // Business
  orderMessage:                    'text',
  requestPhoneNumberMessage:       'text',
  // Histórico
  messageHistoryBundle:            'text',
};

export class BaileysAdapter implements ISessionAdapter {
  #socket: BaileysSocket | null = null;
  #state:  ConnectionState = 'disconnected';
  /** JID normalizado do bot sem device suffix, ex: "5511...@s.whatsapp.net" */
  #botId:  string | null   = null;
  /** Nome de exibição do bot (pushName da própria conta) - NÃO é um JID. */
  #botName: string | null  = null;

  readonly #groupCache   = new Map<string, GroupMetadata>();
  /** Momento (ms) em que cada grupo entrou no cache - base do TTL. */
  readonly #groupCacheAt = new Map<string, number>();
  /** Mensagens recentes, usadas pelo `getMessage` para reenvios e votos de enquete. */
  readonly #messageStore  = new TtlCache<unknown>({ ttlMs: 6 * 3_600_000, maxEntries: 2_000 });
  /** Contagem de tentativas de reenvio. */
  readonly #retryCounters = new TtlCache<number>({ ttlMs: 3_600_000, maxEntries: 5_000 });
  readonly #seenIds    = new Set<string>();
  readonly #maxDedup   = 500;

  /** Logger estruturado da Íris, injetado via `setLogger()` pelo SessionPlugin. */
  #logger: ILogger | null = null;

  /** Injeta o logger estruturado da Íris (ver doc em `ISessionAdapter.setLogger`). */
  setLogger(logger: ILogger): void {
    this.#logger = logger;
  }

  /** Acesso seguro ao logger com escopo fixo 'baileys-adapter'. */
  #log(): Pick<ILogger, 'debug' | 'warn' | 'error'> {
    return this.#logger?.child({ adapter: 'baileys' }) ?? {
      debug: () => {}, warn: () => {}, error: () => {},
    };
  }

  get state(): ConnectionState { return this.#state; }
  get botId(): string | null   { return this.#botId; }
  get botName(): string | null { return this.#botName; }

  /** Retorna o socket ativo ou lança se a sessão não estiver conectada. */
  #sock(): BaileysSocket {
    if (this.#socket == null) {
      throw new Error('BaileysAdapter: operação solicitada sem sessão conectada.');
    }
    return this.#socket;
  }

  // Conexão

  /** Última configuração de conexão - necessária para recriar o socket após QR scan. */
  #lastConnectOpts: SessionAdapterConnectOptions | null = null;

  /** Destrói o socket atual sem fazer logout (mantém credenciais). */
  async #teardown(): Promise<void> {
    // `#sock()` lança quando não há socket, o que é esperado no teardown.
    try { (this.#sock().ev as unknown as NodeJS.EventEmitter).removeAllListeners(); } catch { /* esperado: sem socket ativo */ }
    // No Baileys 7.1 `end()` é assíncrono; o resultado não é aguardado para não atrasar a reconexão.
    try { void Promise.resolve(this.#sock().end(undefined)).catch(() => undefined); } catch { /* esperado: sem socket ativo */ }
    this.#socket = null;
    this.#state  = 'disconnected';
    this.#groupCache.clear();
    this.#groupCacheAt.clear();
  }

  /** Guarda os metadados normalizados de um grupo e marca o instante. */
  #cacheGroup(raw: unknown): GroupMetadata {
    const meta = this.#normalizeGroupMetadata(raw as Record<string, unknown>);
    this.#groupCache.set(meta.id, meta);
    this.#groupCacheAt.set(meta.id, Date.now());
    return meta;
  }

  /** Remove um grupo do cache (evento de participantes/configuração mudou). */
  #dropGroup(chatId: string): void {
    this.#groupCache.delete(chatId);
    this.#groupCacheAt.delete(chatId);
  }

  /** `true` se o grupo está em cache e ainda dentro do TTL. */
  #isGroupFresh(chatId: string): boolean {
    const at = this.#groupCacheAt.get(chatId);
    return at != null && Date.now() - at < GROUP_CACHE_TTL_MS && this.#groupCache.has(chatId);
  }

  /** Busca a versão mais recente do WhatsApp Web com limite de tempo. */
  async #lookupWaVersion(
    fetchLatest: () => Promise<{ version: number[] }>,
  ): Promise<number[] | undefined> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => { resolve(undefined); }, VERSION_LOOKUP_TIMEOUT_MS);
    });
    try {
      const result = await Promise.race([fetchLatest(), timeout]);
      return result?.version;
    } catch {
      return undefined;
    } finally {
      if (timer != null) clearTimeout(timer);
    }
  }

  /** Sem rede, um intervalo fixo repetiria a tentativa (e o log) a cada 2 s indefinidamente. */
  #retryDelayMs = 2_000;

  async connect(opts: SessionAdapterConnectOptions): Promise<void> {
    // Destrói socket anterior se existir (idempotente)
    if (Boolean(this.#socket)) await this.#teardown();
    this.#lastConnectOpts = opts;
    await this.#doConnect(opts);
  }

  /** Lógica interna de criação do WASocket - separada para permitir recreação limpa. */
  async #doConnect(opts: SessionAdapterConnectOptions): Promise<void> {
    let B: BaileysModuleShape;
    try {
      B = await loadBaileys<BaileysModuleShape>();
    } catch {
      throw new Error('Baileys não encontrado. Instale: npm install baileys');
    }

    // Funções de módulo do Baileys: não usam `this`.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const { makeWASocket, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = B;
    const version = await this.#lookupWaVersion(fetchLatestBaileysVersion);

    const { state: rawAuthState, saveCreds, mode: authMode } = await createAuthState({
      ...(opts.authDbPath !== undefined ? { dbPath:        opts.authDbPath } : {}),
      ...((opts.sessionDir as string | undefined) !== undefined ? { sessionDir:    opts.sessionDir } : {}),
      ...(opts.authMode   !== undefined ? { preferredMode: opts.authMode   } : {}),
      sessionId: opts.sessionId ?? 'default',
    });

    if (opts.onAuthMode != null) opts.onAuthMode(authMode);

    const silentLogger = createSilentLogger();

    const baileysConfig    = getBaileysSocketConfig();
    const configValidation = validateBaileysConfig(baileysConfig);
    if (!configValidation.valid) {
      throw new Error(`Configuração Baileys inválida: ${configValidation.errors.join(', ')}`);
    }

    // Cache em memória sobre o keystore, para evitar I/O repetido em rajadas.
    const authState: BaileysAuthState = {
      ...rawAuthState,
      keys: typeof makeCacheableSignalKeyStore === 'function'
        ? makeCacheableSignalKeyStore(rawAuthState.keys, silentLogger)
        : rawAuthState.keys,
    };

    // Metadados fora do TTL não são entregues: participantes novos ficariam sem as chaves.
    this.#socket = makeWASocket({
      ...(version !== undefined ? { version } : {}),
      auth:                 authState,
      logger:               silentLogger,
      cachedGroupMetadata:  (jid: string) =>
        Promise.resolve(this.#isGroupFresh(jid) ? this.#groupCache.get(jid) : undefined),
      getMessage:           (key: { remoteJid?: string | null; id?: string | null }) =>
        Promise.resolve(this.#messageStore.get(messageStoreKey(key))),
      msgRetryCounterCache: this.#retryCounters,
      ...baileysConfig,
    });

    this.#sock().ev.on('creds.update', () => { background(Promise.resolve(saveCreds())); });

    // Pareamento por código: o Baileys só aceita `requestPairingCode` depois do
    // handshake, que ele sinaliza emitindo o primeiro `qr`. Se o pedido
    // funcionar, os QRs seguintes são ignorados; se falhar, cai para QR.
    const pairingPhone = opts.phoneNumber?.replace(/\D/g, '') ?? '';
    const wantsPairing = pairingPhone !== ''
      && !Boolean((authState.creds as Record<string, unknown>)['registered']);
    let pairingRequested = false;

    this.#sock().ev.on('connection.update', (update: WAConnectionUpdate) => {
      background((async () => {
      const { connection, lastDisconnect, qr } = update;

      if (qr != null) {
        if (wantsPairing && !pairingRequested) {
          pairingRequested = true;
          try {
            const code = await this.#sock().requestPairingCode(pairingPhone);
            opts.onPairingCode(code);
          } catch (err) {
            // O pedido pode falhar (número inválido, limite do WhatsApp). Sem log, só o QR apareceria.
            pairingRequested = false;
            this.#log().warn('Falha ao solicitar código de pareamento, seguindo com QR Code.', {
              telefone: pairingPhone.replace(/.(?=.{4})/g, '*'),
              ...formatError(err),
            });
            opts.onQr(qr);
          }
        } else if (!pairingRequested) {
          opts.onQr(qr);
        }
      }

      if (connection === 'open') {
        this.#retryDelayMs = 2_000;
        this.#state = 'connected';
        const me = this.#sock().user as { id?: string; lid?: string; name?: string } | undefined;
        // LID tem prioridade sobre PN, como no senderId.
        this.#botId   = orElse(normalizeJid(me?.lid ?? me?.id ?? null), null);
        this.#botName = orElse((me?.name ?? '').trim(), null);
        opts.onConnected(this.#botId ?? '', me?.name ?? '');
      }

      if (connection === 'close') {
        const code      = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        const loggedOut = DisconnectReason != null && code === DisconnectReason['loggedOut'];
        this.#state     = loggedOut ? 'disconnected' : 'reconnecting';

        if (loggedOut) {
          // Logout real: limpa tudo
          await this.#teardown();
          opts.onDisconnected(String(code ?? 'unknown'), false);
        } else {
          // Desconexão recuperável (401 após QR, 428 stream-error, etc.)
          // DEVE recriar o WASocket do zero para obter novas credenciais
          await this.#teardown();
          opts.onDisconnected(String(code ?? 'unknown'), true);
          // Recria o socket com os mesmos opts (inclui onQr/onConnected originais)
          const savedOpts = this.#lastConnectOpts;
          if (savedOpts != null) {
            setTimeout(() => {
              void this.#doConnect(savedOpts).catch((e: unknown) => {
                opts.onDisconnected(String(e), false);
              });
            }, this.#retryDelayMs);
            this.#retryDelayMs = Math.min(this.#retryDelayMs * 2, 60_000);
          }
        }
      }
      })());
    });

    // Aceita 'notify' (novas) e 'append' (histórico recente pós-reconexão).
    this.#sock().ev.on(
      'messages.upsert',
      ({ messages, type }: { messages: unknown[]; type: string }) => {
        for (const m of messages) {
          const w = m as { key?: { remoteJid?: string | null; id?: string | null }; message?: unknown };
          if (w.key?.id != null && w.message != null) this.#messageStore.set(messageStoreKey(w.key), w.message);
        }
        if (type !== 'notify' && type !== 'append') return;
        background(this.#processMessages(messages, opts));
      },
    );

    this.#sock().ev.on(
      'group-participants.update',
      (ev: Record<string, unknown>) => {
        this.#dropGroup(ev['id'] as string);
        // No Baileys 7.x `participants` é uma lista de objetos, não de strings.
        const jids = ((ev['participants'] ?? []) as unknown[]).map(participantJid).filter((j) => j !== '');
        opts.onParticipantsUpdate(ev['id'] as string, jids, ev['action'] as string);
      },
    );

    this.#sock().ev.on('groups.update', (events: unknown[]) => { background((async () => {
      for (const ev of events) {
        const e  = ev as Record<string, unknown>;
        const id = e['id'] as string | undefined;
        if (id != null) {
          this.#dropGroup(id);
          try {
            this.#cacheGroup(await this.#sock().groupMetadata(id));
          } catch (err) {
            // Best-effort: o cache local de metadados fica desatualizado até a
            // próxima consulta bem-sucedida - não interrompe o fluxo de eventos,
            // mas falhas recorrentes aqui indicam problema de conectividade
            // com a API do WhatsApp, então vale registrar em debug.
            this.#log().debug('Falha ao atualizar cache de metadados do grupo.', {
              chatId: id,
              ...formatError(err),
            });
          }
        }
      }
    })()); });

    // Ligações: apenas normaliza e emite o evento.
    if (opts.onCall != null) {
      const onCall = opts.onCall;
      this.#sock().ev.on('call', (calls: unknown[]) => {
        if (!Array.isArray(calls)) return;
        for (const raw of calls) {
          const normalized = this.#normalizeCall(raw as Record<string, unknown>);
          if (normalized != null) onCall(normalized);
        }
      });
    }
  }

  async disconnect(): Promise<void> {
    const sock = this.#socket;
    await this.#teardown();
    if (sock != null) await sock.logout().catch(() => undefined);
    this.#botId   = null;
    this.#botName = null;
    this.#seenIds.clear();
  }

  async sendText(chatId: string, text: string, opts?: SendTextOptions): Promise<string> {
    const result = await this.#sock().sendMessage(chatId, {
      text,
      ...(opts?.linkPreview === false ? { detectLinks: false } : {}),
      ...(opts?.mentions?.length != null ? { mentions: opts.mentions.map(normalizeJid) } : {}),
      ...(opts?.backgroundColor != null ? { backgroundColor: opts.backgroundColor } : {}),
      ...(opts?.font !== undefined  ? { font: opts.font } : {}),
    }, opts?.quotedMessage != null ? { quoted: opts.quotedMessage.raw as WAMessage } : undefined);
    return ((result as { key?: { id?: string } } | undefined)?.key?.id) ?? '';
  }

  async sendSoundSticker(chatId: string, params: SoundStickerInput, quoted?: IncomingMessage): Promise<string> {
    const baileys = await loadBaileys<SoundStickerModule>();
    const socket  = this.#sock() as unknown as SoundStickerSocket;
    const raw     = quoted?.raw as SoundStickerParams['quoted'];
    return sendSoundSticker(baileys, socket, normalizeJid(chatId), { ...params, ...(raw != null ? { quoted: raw } : {}) });
  }

  async sendMedia(chatId: string, media: Buffer | string, opts?: SendMediaOptions): Promise<string> {
    const src  = typeof media === 'string' ? { url: media } : media;
    const mime = (opts?.mimetype ?? '').toLowerCase();

    let content: Record<string, unknown>;

    if (opts?.asSticker === true) {
      content = { sticker: src };
    } else if (opts?.asDocument === true) {
      content = {
        document: src,
        mimetype: opts.mimetype ?? 'application/octet-stream',
        fileName: opts.filename,
        ...(opts.caption != null ? { caption: opts.caption } : {}),
      };
    } else if (opts?.ptt === true || (opts?.ptt == null && (mime.includes('ogg') || mime.startsWith('audio/')))) {
      content = {
        audio:    src,
        mimetype: opts?.mimetype ?? 'audio/ogg; codecs=opus',
        ptt:      opts?.ptt ?? false,
      };
    } else if (opts?.ptv === true) {
      // Video note (circle video) - ptvMessage no Baileys
      content = { video: src, ptv: true, mimetype: opts.mimetype };
    } else if (mime.startsWith('video/')) {
      content = {
        video:    src,
        mimetype: opts?.mimetype,
        ...(opts?.caption != null     ? { caption:     opts.caption }     : {}),
        ...(opts?.asGif === true      ? { gifPlayback: true }             : {}),
      };
    } else if (mime.startsWith('image/')) {
      content = {
        image:    src,
        mimetype: opts?.mimetype,
        ...(opts?.caption != null ? { caption: opts.caption } : {}),
      };
    } else if (mime !== "" && !mime.startsWith('image/') && !mime.startsWith('video/')) {
      content = {
        document: src,
        mimetype: opts?.mimetype ?? 'application/octet-stream',
        fileName: opts?.filename,
        ...(opts?.caption != null ? { caption: opts.caption } : {}),
      };
    } else {
      content = { image: src, ...(opts?.caption != null ? { caption: opts.caption } : {}) };
    }

    if (opts?.asViewOnce != null)  content['viewOnce']    = true;
    if (opts?.mentions?.length != null) content['mentions'] = opts.mentions.map(normalizeJid);

    const result = await this.#sock().sendMessage(
      chatId, content as WAAnyRegularMessageContent,
      opts?.quotedMessage != null ? { quoted: opts.quotedMessage.raw as WAMessage } : undefined,
    );
    return ((result as { key?: { id?: string } } | undefined)?.key?.id) ?? '';
  }

  async reply(message: IncomingMessage, text: string): Promise<string> {
    return this.sendText(message.chat.id, text, { quotedMessage: message });
  }

  async replyWithMentions(message: IncomingMessage, text: string, mentions: string[]): Promise<string> {
    return this.sendText(message.chat.id, text, { quotedMessage: message, mentions });
  }

  async sendWithMentions(chatId: string, text: string, mentions: string[]): Promise<string> {
    return this.sendText(chatId, text, { mentions });
  }

  async react(message: IncomingMessage, emoji: string): Promise<void> {
    await this.#sock().sendMessage(message.chat.id, {
      react: { text: emoji, key: this.#toBaileysKey(message.key) },
    });
  }

  async deleteMessage(message: IncomingMessage): Promise<void> {
    await this.#sock().sendMessage(message.chat.id, { delete: this.#toBaileysKey(message.key) });
  }

  async editMessage(message: IncomingMessage, newText: string): Promise<void> {
    await this.#sock().sendMessage(message.chat.id, {
      text: newText, edit: this.#toBaileysKey(message.key),
    });
  }

  async pinMessage(message: IncomingMessage, durationSeconds = 86400): Promise<void> {
    await this.#sock().sendMessage(message.chat.id, {
      pin:  this.#toBaileysKey(message.key),
      // 1 = fixar, 0 = desafixar (PinInChat.Type); o Baileys é carregado em tempo de execução.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
      type: durationSeconds > 0 ? 1 : 0,
      time: (durationSeconds > 0 ? durationSeconds : 86400) as 86400 | 604800 | 2592000,
    });
  }

  async markAsRead(messages: IncomingMessage[]): Promise<void> {
    await this.#sock().readMessages(messages.map((m) => this.#toBaileysKey(m.key)));
  }

  async sendPresence(chatId: string, type: PresenceType): Promise<void> {
    await this.#sock().sendPresenceUpdate(type, chatId);
  }

  async logout(): Promise<void> { await this.disconnect(); }

  async getProfilePictureUrl(jid: string, resolution: 'low' | 'high' = 'high'): Promise<string | undefined> {
    try {
      return (await this.#sock().profilePictureUrl(
        jid, resolution === 'high' ? 'image' : undefined,
      ));
    } catch (err) {
      // Comportamento normal e frequente: privacidade do usuário oculta a
      // foto, ou o usuário nunca definiu uma. Não é um erro de sistema, mas
      // fica em debug para diferenciar de uma falha real de rede/API caso
      // isso comece a acontecer para TODOS os JIDs (sintoma de outro bug).
      this.#log().debug('Não foi possível obter foto de perfil (privacidade ou sem foto).', {
        jid, ...formatError(err),
      });
      return undefined;
    }
  }

  async downloadMedia(message: IncomingMessage): Promise<{ buffer: Buffer; mimetype?: string } | null> {
    interface DownloadModuleShape {
      downloadMediaMessage(
        msg: unknown,
        type: 'buffer',
        opts: Record<string, unknown>,
        ctx?: { reuploadRequest: (msg: unknown) => Promise<unknown>; logger: unknown },
      ): Promise<Buffer | ArrayBuffer>;
    }
    let B: DownloadModuleShape;
    try {
      B = await loadBaileys<DownloadModuleShape>();
    } catch (err) {
      this.#log().error('Baileys indisponível ao tentar baixar mídia.', { ...formatError(err) });
      return null;
    }

    const raw = message.raw as Record<string, unknown>;
    if (raw['message'] == null) return null;

    const unwrapped = this.#unwrapMessage(raw['message'] as Record<string, unknown>);

    // Prioridade: binário direto > sticker > áudio
    const DOWNLOAD_ORDER = [
      'imageMessage', 'videoMessage', 'ptvMessage',
      'audioMessage', 'documentMessage', 'stickerMessage',
      'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
      'documentWithCaptionMessage', 'productMessage',
    ];

    let mediaKey: string | undefined;
    for (const k of DOWNLOAD_ORDER) { if (unwrapped[k] != null) { mediaKey = k; break; } }
    if (mediaKey == null) return null;

    try {
      const rawForDl = { ...raw, message: unwrapped };
      // Permite reobter do remetente mídia com link expirado.
      const sock  = this.#socket;
      const ctx   = sock != null
        ? { reuploadRequest: (m: unknown) => sock.updateMediaMessage(m as never), logger: createSilentLogger() }
        : undefined;
      const inner    = unwrapped[mediaKey] as Record<string, unknown>;
      // Algumas mídias (figurinhas, áudios, imagens) trazem `url` em
      // `a.whatsapp.net`, que não resolve; o `directPath` é válido e deve ir
      // para o host padrão.
      const dlOpts: Record<string, unknown> = {};
      try {
        const urlRaw = inner['url'];
        if (typeof urlRaw === 'string' && new URL(urlRaw).host === PLACEHOLDER_MEDIA_HOST) {
          dlOpts['host'] = DEFAULT_MEDIA_HOST;
        }
      } catch { /* url ausente ou inválida: segue sem override */ }
      const stream   = await B.downloadMediaMessage(rawForDl, 'buffer', dlOpts, ctx);
      const buffer   = stream instanceof Buffer ? stream : Buffer.from(new Uint8Array(stream));
      const mimeRaw  = inner['mimetype'] as string | undefined;
      return { buffer, ...(mimeRaw != null ? { mimetype: mimeRaw } : {}) };
    } catch (err) {
      // Falha real de download (link expirado sem reupload possível, mídia
      // corrompida, timeout de rede) - o comando que pediu a mídia falhará
      // de forma visível ao usuário, mas sem este log seria impossível saber
      // se foi um problema pontual ou um bug recorrente no adapter.
      this.#log().warn('Falha ao baixar mídia da mensagem.', {
        tipoMidia: mediaKey,
        messageId: message.id,
        ...formatError(err),
      });
      return null;
    }
  }

  // Novos métodos ISession

  async starMessage(chatId: string, messageId: string, fromMe: boolean, star: boolean): Promise<void> {
    await this.#sock().star(chatId, [{ id: messageId, fromMe }], star);
  }

  async archiveChat(chatId: string, archive: boolean): Promise<void> {
    await this.#sock().chatModify({ archive, lastMessages: [] }, chatId);
  }

  async muteChat(chatId: string, durationMs: number): Promise<void> {
    await this.#sock().chatModify(
      { mute: durationMs > 0 ? durationMs : null },
      chatId,
    );
  }

  async checkExists(jid: string): Promise<boolean> {
    const result = (await this.#sock().onWhatsApp(jid)) as Array<{ exists: boolean }>;
    return Array.isArray(result) && result.length > 0 && (result[0]?.exists ?? false);
  }

  async fetchStatus(...jids: string[]): Promise<{ jid: string; status?: string; setAt?: Date }[]> {
    const result = await this.#sock().fetchStatus(...jids);
    if (!Array.isArray(result)) return [];
    // O Baileys devolve `{ id, status: { status, setAt } }`; aqui vira o formato do contrato.
    return result.map((r) => {
      const st = r['status'] as { status?: string | null; setAt?: Date } | undefined;
      return {
        jid: (r as Partial<typeof r>)['id'] ?? '',
        ...(st?.status != null ? { status: st.status } : {}),
        ...(st?.setAt  != null ? { setAt:  st.setAt  } : {}),
      };
    });
  }

  async updateProfileName(name: string): Promise<void> {
    await this.#sock().updateProfileName(name);
  }

  async updateProfileStatus(status: string): Promise<void> {
    await this.#sock().updateProfileStatus(status);
  }

  async updatePrivacy(setting: {
    lastSeen?:       PrivacyValue;
    online?:         PrivacyOnlineValue;
    profilePicture?: PrivacyValue;
    status?:         PrivacyValue;
    readReceipts?:   ReadReceiptsValue;
    groupsAdd?:      PrivacyGroupAddValue;
    calls?:          PrivacyCallValue;
  }): Promise<void> {
    const p = setting;
    if (p.lastSeen        !== undefined) await this.#sock().updateLastSeenPrivacy(p.lastSeen);
    if (p.online          !== undefined) await this.#sock().updateOnlinePrivacy(p.online);
    if (p.profilePicture  !== undefined) await this.#sock().updateProfilePicturePrivacy(p.profilePicture);
    if (p.status          !== undefined) await this.#sock().updateStatusPrivacy(p.status);
    if (p.readReceipts    !== undefined) await this.#sock().updateReadReceiptsPrivacy(p.readReceipts);
    if (p.groupsAdd       !== undefined) await this.#sock().updateGroupsAddPrivacy(p.groupsAdd);
    if (p.calls           !== undefined) await this.#sock().updateCallPrivacy(p.calls);
  }

  async updateParticipants(chatId: string, participants: string[], action: ParticipantAction): Promise<void> {
    await this.#sock().groupParticipantsUpdate(chatId, participants, action);
  }

  async updateGroupSetting(chatId: string, setting: GroupSetting): Promise<void> {
    await this.#sock().groupSettingUpdate(chatId, setting);
  }

  async updateGroupSubject(chatId: string, subject: string): Promise<void> {
    await this.#sock().groupUpdateSubject(chatId, subject);
  }

  async updateGroupDescription(chatId: string, description: string): Promise<void> {
    await this.#sock().groupUpdateDescription(chatId, description);
  }

  async getGroupMetadata(chatId: string): Promise<GroupMetadata> {
    const cached = this.#groupCache.get(chatId);
    if (cached != null && this.#isGroupFresh(chatId)) return cached;
    return this.#cacheGroup(await this.#sock().groupMetadata(chatId));
  }

  async getInviteCode(chatId: string): Promise<string> {
    return ((await this.#sock().groupInviteCode(chatId))) ?? '';
  }

  async revokeInviteCode(chatId: string): Promise<string> {
    return ((await this.#sock().groupRevokeInvite(chatId))) ?? '';
  }

  async joinGroupByCode(code: string): Promise<string> {
    return ((await this.#sock().groupAcceptInvite(code))) ?? '';
  }

  async leaveGroup(chatId: string): Promise<void> {
    await this.#sock().groupLeave(chatId);
  }

  async toggleEphemeral(chatId: string, seconds: number): Promise<void> {
    await this.#sock().groupToggleEphemeral(chatId, seconds);
  }

  async setAddMode(chatId: string, mode: GroupAddMode): Promise<void> {
    await this.#sock().groupMemberAddMode(chatId, mode);
  }

  async getJoinRequests(chatId: string): Promise<JoinRequestParticipant[]> {
    const result = await this.#sock().groupRequestParticipantsList(chatId);
    return result.map((r) => ({
      id:      (r['jid'] ?? r['id']) as string,
      addedBy: r['addedBy'],
    }));
  }

  async handleJoinRequests(chatId: string, participants: string[], action: 'approve' | 'reject'): Promise<void> {
    await this.#sock().groupRequestParticipantsUpdate(chatId, participants, action);
  }

  async getAllGroups(): Promise<Record<string, GroupMetadata>> {
    const raw = (await this.#sock().groupFetchAllParticipating()) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, this.#normalizeGroupMetadata(v as Record<string, unknown>)]),
    );
  }

  async fetchBlocklist(): Promise<string[]> {
    return ((await this.#sock().fetchBlocklist()) as string[] | undefined) ?? [];
  }

  async updateBlockStatus(jid: string, action: 'block' | 'unblock'): Promise<void> {
    await this.#sock().updateBlockStatus(jid, action);
  }

  async updateProfilePicture(jid: string, media: Buffer | string): Promise<void> {
    await this.#sock().updateProfilePicture(
      jid, typeof media === 'string' ? { url: media } : media,
    );
  }

  async getAdmins(chatId: string): Promise<string[]> {
    const meta = await this.getGroupMetadata(chatId);
    return meta.participants.filter((p) => p.admin !== null).map((p) => p.id);
  }

  async removeParticipant(chatId: string, jid: string): Promise<void> {
    await this.updateParticipants(chatId, [jid], 'remove');
  }

  async promoteParticipant(chatId: string, jid: string): Promise<void> {
    await this.updateParticipants(chatId, [jid], 'promote');
  }

  async demoteParticipant(chatId: string, jid: string): Promise<void> {
    await this.updateParticipants(chatId, [jid], 'demote');
  }

  // Novos métodos IGroupManager

  async setJoinApprovalMode(chatId: string, mode: 'on' | 'off'): Promise<void> {
    await this.#sock().groupJoinApprovalMode(chatId, mode);
  }

  async revokeParticipantInvite(chatId: string, participantJid: string): Promise<boolean> {
    return (await this.#sock().groupRevokeInviteV4(chatId, participantJid));
  }

  async getGroupByInviteCode(code: string): Promise<GroupMetadata> {
    const meta = await this.#sock().groupGetInviteInfo(code);
    return this.#normalizeGroupMetadata(meta as unknown as Record<string, unknown>);
  }

  async getAllCommunities(): Promise<Record<string, GroupMetadata>> {
    const raw = (await this.#sock().communityFetchAllParticipating()) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, this.#normalizeGroupMetadata(v as Record<string, unknown>)]),
    );
  }

  // Métodos adicionais do socket (chats, grupos, comunidades, newsletters),
  // com as assinaturas conferidas contra o Baileys 7.1.

  async presenceSubscribe(jid: string): Promise<void> {
    await this.#sock().presenceSubscribe(normalizeJid(jid));
  }

  async rejectCall(callId: string, callFrom: string): Promise<void> {
    await this.#sock().rejectCall(callId, callFrom);
  }

  async fetchMessageHistory(count: number, oldestMessage: MessageKey, oldestMessageTimestamp: number): Promise<string> {
    return this.#sock().fetchMessageHistory(count, this.#toBaileysKey(oldestMessage), oldestMessageTimestamp);
  }

  async addOrEditContact(jid: string, contact: { firstName?: string; fullName?: string }): Promise<void> {
    await this.#sock().addOrEditContact(normalizeJid(jid), contact);
  }

  async removeContact(jid: string): Promise<void> {
    await this.#sock().removeContact(normalizeJid(jid));
  }

  async addChatLabel(chatId: string, labelId: string): Promise<void> {
    await this.#sock().addChatLabel(chatId, labelId);
  }

  async removeChatLabel(chatId: string, labelId: string): Promise<void> {
    await this.#sock().removeChatLabel(chatId, labelId);
  }

  async addMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void> {
    await this.#sock().addMessageLabel(chatId, messageId, labelId);
  }

  async removeMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void> {
    await this.#sock().removeMessageLabel(chatId, messageId, labelId);
  }

  // Canais (Newsletter)

  #normalizeChannelMetadata(raw: Record<string, unknown> | null | undefined): ChannelMetadata {
    const r = raw ?? {};
    return {
      id:              (r['id'] as string | undefined) ?? '',
      name:            (r['name'] as string | undefined) ?? undefined,
      description:     (r['description'] as string | undefined) ?? undefined,
      subscriberCount: (r['subscribersCount'] ?? r['subscriberCount']) as number | undefined,
      inviteCode:      (r['inviteCode'] as string | undefined) ?? undefined,
      verified:        orElse(orElse((r['verification'] === 'VERIFIED'), (r['verified'] as boolean | undefined)), undefined),
      muteState:       (r['muteState'] as string | undefined) ?? undefined,
      creationTime:    (r['creationTime'] as number | undefined) ?? undefined,
    };
  }

  async createChannel(name: string, description?: string): Promise<ChannelMetadata> {
    const meta = await this.#sock().newsletterCreate(name, description);
    return this.#normalizeChannelMetadata(meta as unknown as Record<string, unknown>);
  }

  async getChannelMetadata(type: 'invite' | 'jid', key: string): Promise<ChannelMetadata | null> {
    const meta = await this.#sock().newsletterMetadata(type, key);
    return meta == null ? null : this.#normalizeChannelMetadata(meta as unknown as Record<string, unknown>);
  }

  async followChannel(jid: string): Promise<void> { await this.#sock().newsletterFollow(jid); }
  async unfollowChannel(jid: string): Promise<void> { await this.#sock().newsletterUnfollow(jid); }
  async muteChannel(jid: string): Promise<void> { await this.#sock().newsletterMute(jid); }
  async unmuteChannel(jid: string): Promise<void> { await this.#sock().newsletterUnmute(jid); }

  async updateChannelName(jid: string, name: string): Promise<void> {
    await this.#sock().newsletterUpdateName(jid, name);
  }

  async updateChannelDescription(jid: string, description: string): Promise<void> {
    await this.#sock().newsletterUpdateDescription(jid, description);
  }

  async reactToChannelMessage(jid: string, serverId: string, reaction?: string): Promise<void> {
    await this.#sock().newsletterReactMessage(jid, serverId, reaction);
  }

  // Comunidades

  async acceptGroupInviteV4(inviteMessageKey: MessageKey, groupJid: string, inviteCode: string, inviteExpiration?: number): Promise<string> {
    // O 1º arg é a WAMessageKey da mensagem original de convite (permite ao
    // WhatsApp confirmar a origem do convite), não uma string solta.
    return (this.#sock().groupAcceptInviteV4 as (...a: unknown[]) => Promise<string>).call(this.#sock(), this.#toBaileysKey(inviteMessageKey), {
      groupJid, inviteCode, ...(inviteExpiration != null ? { inviteExpiration } : {}),
    });
  }

  async createCommunity(subject: string, body: string): Promise<GroupMetadata | null> {
    const meta = await this.#sock().communityCreate(subject, body);
    return meta == null ? null : this.#normalizeGroupMetadata(meta as unknown as Record<string, unknown>);
  }

  async linkGroupToCommunity(communityJid: string, groupJid: string): Promise<void> {
    await this.#sock().communityLinkGroup(groupJid, communityJid);
  }

  async unlinkGroupFromCommunity(communityJid: string, groupJid: string): Promise<void> {
    await this.#sock().communityUnlinkGroup(groupJid, communityJid);
  }

  // Helpers privados

  /** Desempacota mensagens wrapper recursivamente (máx. 5 níveis). */
  #unwrapMessage(msg: Record<string, unknown>): Record<string, unknown> {
    let current = msg;
    for (let i = 0; i < 5; i++) {
      let advanced = false;
      for (const wt of WRAPPER_TYPES) {
        const inner = current[wt] as Record<string, unknown> | undefined;
        if (Boolean(inner?.['message'])) {
          current  = inner!['message'] as Record<string, unknown>;
          advanced = true;
          break;
        }
      }
      if (!advanced) break;
    }
    return current;
  }

  async #processMessages(messages: unknown[], opts: SessionAdapterConnectOptions): Promise<void> {
    for (const raw of messages) {
      try {
        const r      = raw as Record<string, unknown>;
        const key    = r['key'] as Record<string, unknown> | undefined;
        const chatId = key?.['remoteJid'] as string | undefined;

        // Pré-popula cache de grupo antes de normalizar
        if (chatId != null && chatId.endsWith('@g.us') && !this.#isGroupFresh(chatId) && this.#socket != null) {
          try {
            this.#cacheGroup(await this.#sock().groupMetadata(chatId));
          } catch (err) {
            // Best-effort: segue sem metadata em cache (será buscada sob
            // demanda depois). Falhas recorrentes para o MESMO grupo indicam
            // problema de permissão/conectividade - mas isoladas não são
            // preocupantes o bastante para 'warn'.
            this.#log().debug('Falha ao pré-popular cache de metadados do grupo.', {
              chatId, ...formatError(err),
            });
          }
        }

        const msg = this.#normalizeMessage(raw as Record<string, unknown>, opts.prefixes, opts.botCommands ?? false);
        if (msg == null) continue;

        // Resolve LID e PN antes de expor a mensagem, para `sender.id` ser estável no banco.
        if (!msg.isBot) await this.#enrichSenderIdentity(msg);

        opts.onMessage(msg);
      } catch (err) {
        // Isola falhas por mensagem, para um payload inválido não derrubar o lote.
        const r = raw as Record<string, unknown>;
        const key = r['key'] as Record<string, unknown> | undefined;
        this.#log().error('Falha ao processar mensagem recebida — mensagem descartada.', {
          messageId: key?.['id'],
          chatId:    key?.['remoteJid'],
          ...formatError(err, { includeStack: true }),
        });
      }
    }
  }

  /** Acessa `sock.signalRepository.lidMapping`, não declarado em `WASocket`. */
  #lidMapping(): SignalRepositoryLidMapping | null {
    try {
      const sock = this.#sock() as unknown as Record<string, unknown>;
      const repo = sock['signalRepository'] as Record<string, unknown> | undefined;
      const lm   = repo?.['lidMapping'] as Partial<SignalRepositoryLidMapping> | undefined;
      if (lm == null || typeof lm.getPNForLID !== 'function' || typeof lm.getLIDForPN !== 'function') return null;
      return lm as SignalRepositoryLidMapping;
    } catch { return null; }
  }

  /**
   * Resolve/enriquece `msg.sender` em duas camadas, da mais barata pra mais completa - SEMPRE
   * best-effort, nunca lança nem atrasa a entrega da mensagem além do necessário.
   */
  async #enrichSenderIdentity(msg: IncomingMessage): Promise<void> {
    const chatId = msg.chat.id;
    const id     = msg.sender.id;
    if (id === '') return;

    // Camada 1 - cache de participantes (grupos já conhecidos).
    const participants = this.#groupCache.get(chatId)?.participants;
    if (participants != null) {
      const target = jidUser(id);
      const p = participants.find(
        (pp) => jidUser(pp.id) === target || jidUser(pp.lid ?? '') === target || jidUser(pp.phoneNumber ?? '') === target,
      );
      const pn = p?.phoneNumber;
      if (pn != null && pn !== '' && jidUser(pn) !== target) {
        this.#applyIdentity(msg, id, normalizeJid(pn));
        return;
      }
    }

    // Camada 2 - mapeamento oficial do Baileys (cobre DM e cache frio).
    const lm = this.#lidMapping();
    if (lm == null) return;
    try {
      if (id.endsWith('@lid')) {
        const pn = await lm.getPNForLID(id);
        if (pn != null && pn !== '') this.#applyIdentity(msg, id, normalizeJid(pn));
      } else if (id.endsWith('@s.whatsapp.net')) {
        const lid = await lm.getLIDForPN(id);
        if (lid != null && lid !== '') this.#applyIdentity(msg, normalizeJid(lid), id);
      }
    } catch (err) {
      // Sem resolução, a mensagem segue com o id original.
      this.#log().warn('Falha ao resolver mapeamento LID/PN — usando identidade não-canônica.', {
        id, ...formatError(err),
      });
    }
  }

  /** Aplica `{ id: lid, phoneNumber: pn }` resolvidos em `msg.sender`/`msg.isLid`. */
  #applyIdentity(msg: IncomingMessage, canonicalId: string, phoneNumber: string): void {
    const mutable = msg as { sender: MessageSender; isLid?: boolean };
    mutable.sender = { ...mutable.sender, id: canonicalId, phoneNumber };
    mutable.isLid  = canonicalId.endsWith('@lid');
  }

  #toBaileysKey(key: MessageKey): Record<string, unknown> {
    const k: Record<string, unknown> = {
      remoteJid: key.remoteJid,
      id:        key.id,
      fromMe:    key.fromMe,
    };
    if (key.participant != null)    k['participant']    = key.participant;
    if (key.participantLid != null) k['participantLid'] = key.participantLid;
    if (key.addressingMode != null) k['addressingMode'] = key.addressingMode;
    return k;
  }

  /** Valida e normaliza um evento bruto do Baileys `call` (`WACallEvent`) para `SessionCallData`. */
  #normalizeCall(raw: Record<string, unknown>): SessionCallData | null {
    const VALID_STATUSES = new Set([
      'offer', 'ringing', 'preaccept', 'transport',
      'relaylatency', 'timeout', 'reject', 'accept', 'terminate',
    ]);

    const chatId = raw['chatId'] as string | undefined;
    const from   = raw['from']   as string | undefined;
    const id     = raw['id']     as string | undefined;
    const status = raw['status'] as string | undefined;

    if (chatId == null || chatId === '')         return null;
    if (from == null || from === '')             return null;
    if (id == null || id === '')                 return null;
    if (status == null || !VALID_STATUSES.has(status)) return null;

    const rawDate = raw['date'];
    const date =
      rawDate instanceof Date ? rawDate :
      (typeof rawDate === 'string' || typeof rawDate === 'number') ? new Date(rawDate) :
      new Date();

    const callerPn  = raw['callerPn']  as string | undefined;
    const isGroup   = raw['isGroup']   as boolean | undefined;
    const groupJid  = raw['groupJid']  as string | undefined;
    const isVideo   = raw['isVideo']   as boolean | undefined;
    const offline   = Boolean(raw['offline']);
    const latencyMs = raw['latencyMs'] as number | undefined;

    return {
      chatId:    normalizeJid(chatId),
      from:      normalizeJid(from),
      ...(callerPn != null ? { callerPn: normalizeJid(callerPn) } : {}),
      id,
      status:    status as SessionCallData['status'],
      ...(isVideo != null ? { isVideo } : {}),
      ...(isGroup != null ? { isGroup } : {}),
      ...(groupJid != null ? { groupJid: normalizeJid(groupJid) } : {}),
      offline,
      ...(latencyMs != null && Number.isFinite(latencyMs) ? { latencyMs } : {}),
      date,
    };
  }

  /** Normaliza metadados brutos do Baileys para GroupMetadata da Íris. */
  #normalizeGroupMetadata(raw: Record<string, unknown>): GroupMetadata {
    const participantsRaw = (raw['participants'] ?? []) as Record<string, unknown>[];
    return {
      id:                 raw['id']      as string,
      subject:            raw['subject'] as string,
      description:        (raw['desc'] ?? raw['description']) as string | undefined,
      owner:              orElse(normalizeJid((raw['owner'] ?? raw['ownerPn']) as string | undefined), undefined),
      notify:             raw['notify']  as string | undefined,
      addressingMode:     (raw['addressingMode'] as 'pn' | 'lid' | undefined) ?? undefined,
      creation:           (raw['creation'] as number | undefined) ?? 0,
      announce:           raw['announce']         as boolean | undefined,
      restrict:           raw['restrict']         as boolean | undefined,
      memberAddMode:      raw['memberAddMode']     as boolean | undefined,
      joinApprovalMode:   raw['joinApprovalMode']  as boolean | undefined,
      linkedParent:       raw['linkedParent']      as string | undefined,
      isCommunity:        raw['isCommunity']       as boolean | undefined,
      isCommunityAnnounce: raw['isCommunityAnnounce'] as boolean | undefined,
      ephemeralDuration:  raw['ephemeralDuration'] as number | undefined,
      size:               (raw['size'] ?? participantsRaw.length) as number | undefined,
      participants: participantsRaw.map(
        (p): GroupParticipant => ({
          // Usa id principal (PN ou LID dependendo do addressingMode)
          id:          normalizeJid((p['id'] ?? p['lid']) as string | undefined),
          lid:         p['lid']             as string | undefined,
          phoneNumber: p['phoneNumber']     as string | undefined,
          username:    p['username']        as string | undefined,
          admin: (
            p['admin']
              ?? (Boolean(p['isAdmin'])       ? 'admin'      : null)
              ?? (Boolean(p['isSuperAdmin'])  ? 'superadmin' : null)
              ?? null
          ) as GroupParticipant['admin'],
        }),
      ),
    };
  }

  /** Normaliza mensagem bruta do Baileys para IncomingMessage. */
  /** Resolve o JID de um participante para a forma canônica usada em `senderId` e menções. */
  #resolveParticipantJid(chatId: string, rawJid: string | undefined): string | undefined {
    if (rawJid == null) return rawJid;
    const participants = this.#groupCache.get(chatId)?.participants;
    if (participants == null) return rawJid;
    const target = jidUser(rawJid);
    const match = participants.find((p) =>
      jidUser(p.id) === target || jidUser(p.lid) === target || jidUser(p.phoneNumber) === target,
    );
    return match?.id ?? rawJid;
  }

  #normalizeMessage(raw: Record<string, unknown>, prefixes: string[], _botCommands = false, _isQuoted = false): IncomingMessage | null {
    try {
      const key    = raw['key']  as Record<string, unknown> | undefined;
      const rawMsg = raw['message'] as Record<string, unknown> | undefined;

      if (key == null || rawMsg == null) return null;

      // Filtra ruído de protocolo
      const topKeys = Object.keys(rawMsg);
      if (topKeys.length === 1 && topKeys[0] === 'senderKeyDistributionMessage') return null;

      const msgId  = (key['id']       as string  | undefined) ?? '';
      const fromMe = Boolean(key['fromMe']);
      const chatId = orElse(normalizeJid((key['remoteJid'] as string | undefined) ?? ''), '');

      if (chatId === "" || chatId === 'status@broadcast') return null;

      // Deduplicação O(1) - mensagens quoted NUNCA são deduplicadas:
      // o mesmo áudio/imagem pode ser citado muitas vezes e cada citação
      // deve ser processada independentemente.
      if (!_isQuoted) {
        if (msgId !== "" && this.#seenIds.has(msgId)) return null;
        if (msgId !== "") {
          if (this.#seenIds.size >= this.#maxDedup) this.#seenIds.clear();
          this.#seenIds.add(msgId);
        }
      }

      const isGroup       = chatId.endsWith('@g.us');
      const addressingMode = this.#groupCache.get(chatId)?.addressingMode;

      // LID tem prioridade sobre PN: o `addressingMode` varia por grupo e mensagem.
      const rawParticipant =
        ((key['participantLid'] as string | undefined) ?? (key['participant'] as string | undefined))
        ?? (raw['participant'] as string | undefined);

      const senderId: string = normalizeJid(isGroup
        ? (rawParticipant ?? (fromMe ? (this.#botId ?? chatId) : chatId))
        : (fromMe ? (this.#botId ?? chatId) : chatId));

      const isLid = senderId.includes('@lid');

      // Desempacotar wrappers
      const message = this.#unwrapMessage(rawMsg);
      const msgKeys = Object.keys(message);

      // Detectar mediaType - todos os 50+ tipos cobertos
      let mediaType: IncomingMessage['mediaType'] = 'unknown';
      for (const k of msgKeys) {
        // gif especial: videoMessage com gifPlayback=true
        if (k === 'videoMessage' && (message[k] as Record<string,unknown>)['gifPlayback'] === true) {
          mediaType = 'gif'; break;
        }
        const mapped = MEDIA_TYPE_MAP[k];
        if (mapped != null) { mediaType = mapped; break; }
      }
      // Fallback para 'text' quando não reconhecido mas tem body
      if (mediaType === 'unknown') mediaType = 'text';

      const hasMedia = msgKeys.some((k) => MEDIA_TYPES_SET.has(k));

      // Extrair body - 20+ tipos cobertos
      // Campos conferidos contra WAProto/index.d.ts (Baileys 7.1). Vários campos aqui não são texto simples - são objetos
      // aninhados (ex.: `productMessage.title` não existe, o real é
      // `productMessage.product.title`). Extrair o objeto errado faz `body`
      // virar um objeto "disfarçado" de string: o `??` não reclama (objeto
      // é truthy), mas na primeira chamada de `body.startsWith()` mais
      // abaixo isso lança, e como toda a função está em try/catch, a
      // mensagem inteira é silenciosamente descartada - não só o body.
      const body: string =
        // Texto simples
        (message['conversation']                                                                     as string | undefined) ??
        // Texto estendido
        ((message['extendedTextMessage']       as Record<string,unknown> | undefined)?.['text']     as string | undefined) ??
        // Imagem / Vídeo / GIF / PTV / Áudio / Documento com legenda
        ((message['imageMessage']              as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['videoMessage']              as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['ptvMessage']                as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['audioMessage']              as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['documentMessage']           as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['documentMessage']           as Record<string,unknown> | undefined)?.['title']    as string | undefined) ??
        // Produto - o título mora em `product.title`, não em `productMessage.title` (não existe)
        (((message['productMessage']           as Record<string,unknown> | undefined)?.['product'] as Record<string,unknown> | undefined)?.['title'] as string | undefined) ??
        ((message['productMessage']            as Record<string,unknown> | undefined)?.['body']     as string | undefined) ??
        // Evento de calendário
        ((message['eventMessage']              as Record<string,unknown> | undefined)?.['name']     as string | undefined) ??
        // Poll - nome da enquete (V1-V5 têm campo 'name' no mesmo lugar)
        ((message['pollCreationMessage']       as Record<string,unknown> | undefined)?.['name']     as string | undefined) ??
        ((message['pollCreationMessageV2']     as Record<string,unknown> | undefined)?.['name']     as string | undefined) ??
        ((message['pollCreationMessageV3']     as Record<string,unknown> | undefined)?.['name']     as string | undefined) ??
        ((message['pollCreationMessageV5']     as Record<string,unknown> | undefined)?.['name']     as string | undefined) ??
        // Álbum - `albumMessage` não tem legenda própria (só expectedImageCount/
        // expectedVideoCount); a legenda vem nas mensagens filhas do álbum.
        // Localização - liveLocationMessage usa `caption`, locationMessage
        // usa `name` (com `address` como segundo fallback)
        ((message['liveLocationMessage']       as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['locationMessage']           as Record<string,unknown> | undefined)?.['name']     as string | undefined) ??
        ((message['locationMessage']           as Record<string,unknown> | undefined)?.['address']  as string | undefined) ??
        // Convite de grupo / newsletter
        ((message['groupInviteMessage']        as Record<string,unknown> | undefined)?.['caption']  as string | undefined) ??
        ((message['newsletterAdminInviteMessage'] as Record<string,unknown> | undefined)?.['caption'] as string | undefined) ??
        // Interativo - `header` e `nativeFlowResponseMessage` são objetos;
        // o texto real está em `header.title` e `body.text` respectivamente
        (((message['interactiveMessage']        as Record<string,unknown> | undefined)?.['header'] as Record<string,unknown> | undefined)?.['title'] as string | undefined) ??
        (((message['interactiveResponseMessage'] as Record<string,unknown> | undefined)?.['body'] as Record<string,unknown> | undefined)?.['text'] as string | undefined) ??
        // Template - o texto hidratado mora em hydratedContentText (fourRowTemplate
        // usa contentText); cobre hydratedTemplate e hydratedFourRowTemplate
        (((message['templateMessage'] as Record<string,unknown> | undefined)?.['hydratedTemplate'] as Record<string,unknown> | undefined)?.['hydratedContentText'] as string | undefined) ??
        (((message['templateMessage'] as Record<string,unknown> | undefined)?.['hydratedFourRowTemplate'] as Record<string,unknown> | undefined)?.['hydratedContentText'] as string | undefined) ??
        // Order - o campo de texto real chama-se `message`, não `text`
        ((message['orderMessage']              as Record<string,unknown> | undefined)?.['message']  as string | undefined) ??
        ((message['orderMessage']              as Record<string,unknown> | undefined)?.['orderTitle'] as string | undefined) ??
        '';

      // Qualquer tipo de mensagem pode ter contextInfo (citação, menções, expiração).
      let ctxInfo: Record<string, unknown> | undefined;
      for (const k of msgKeys) {
        const inner = message[k] as Record<string, unknown> | undefined;
        if (Boolean(inner?.['contextInfo'])) {
          ctxInfo = inner!['contextInfo'] as Record<string, unknown>;
          break;
        }
      }

      // Quoted message
      const quotedRaw        = ctxInfo?.['quotedMessage'];
      const quotedStanzaId   = ctxInfo?.['stanzaId']    as string | undefined;
      const quotedParticipant = this.#resolveParticipantJid(
        chatId, ctxInfo?.['participant'] as string | undefined,
      );

      const quotedMsg: IncomingMessage | null = Boolean(quotedRaw)
        ? this.#normalizeMessage(
            {
              key: {
                remoteJid:   chatId,
                id:          quotedStanzaId,
                fromMe:      jidMatch(quotedParticipant, this.#botId),
                participant: quotedParticipant,
                addressingMode,
              },
              message:          quotedRaw,
              pushName:         '',
              messageTimestamp: 0,
            },
            prefixes,
            true,
            true, // _isQuoted — pula dedup, quoted pode ser o mesmo áudio enviado antes
          )
        : null;

      // Mentions
      const mentions = ((ctxInfo?.['mentionedJid'] as string[] | undefined) ?? [])
        .map((j) => normalizeJid(this.#resolveParticipantJid(chatId, j) ?? j));

      // MessageKey com campos LID
      const participantLidFromKey = key['participantLid'] as string | undefined;
      const msgKey: MessageKey = {
        remoteJid:    chatId,
        id:           msgId,
        fromMe,
        participant:  isGroup ? senderId : undefined,
        ...(participantLidFromKey != null ? { participantLid: participantLidFromKey } : {}),
        ...(addressingMode != null        ? { addressingMode }                         : {}),
      };

      // Parsear comando
      let prefix:  string | undefined;
      let command: string | undefined;
      let args:    string[] | undefined;

      if (body !== "") {
        for (const p of prefixes) {
          if (body.startsWith(p)) {
            prefix  = p;
            const parts = body.slice(p.length).trim().split(/\s+/);
            command = parts[0]?.toLowerCase();
            args    = parts.slice(1);
            break;
          }
        }
      }

      // isBot: JID-safe para LID e multi-device
      // fromMe garante que mesmo com JID diferente (LID vs PN) reconhecemos o bot.
      const isBot = fromMe && (this.#botId === null || jidMatch(senderId, this.#botId));

      // Timestamp: suporta Long proto e segundos/ms
      const timestamp = (() => {
        const rawTs = raw['messageTimestamp'] as number | { low?: number; high?: number } | undefined;
        if (rawTs == null) return Date.now();
        const numTs = typeof rawTs === 'object'
          ? ((rawTs.low ?? 0) + (rawTs.high ?? 0) * 0x100000000)
          : rawTs;
        if (numTs <= 0) return Date.now();
        return numTs > 1e12 ? numTs : numTs * 1_000;
      })();

      // Platform via análise do ID (porta de Baileys getDevice)
      const platform: string = (() => {
        if (msgId === "")                      return 'unknown';
        if (msgId.length === 16)         return 'android';
        if (msgId.startsWith('3A'))      return 'ios';
        if (msgId.startsWith('3EB'))     return 'web';
        if (msgId.length === 20)         return 'desktop';
        return 'unknown';
      })();

      // isBotAdmin: sincronizado com cache do grupo
      // Compara contra id/lid/phoneNumber do participante - o cache de grupo
      // pode listar o bot com uma forma de JID diferente da de #botId
      // (ex.: participante em LID, #botId em PN, ou vice-versa).
      const isBotAdmin: boolean = isGroup && Boolean(this.#botId)
        ? (this.#groupCache.get(chatId)?.participants ?? []).some(
            (p) => p.admin !== null && (
              jidMatch(p.id, this.#botId) ||
              jidMatch(p.lid ?? null, this.#botId) ||
              jidMatch(p.phoneNumber ?? null, this.#botId)
            ),
          )
        : false;

      return {
        id:       msgId,
        key:      msgKey,
        isBotAdmin,
        isLid,
        sender: {
          id:          senderId,
          displayName: (raw['pushName'] as string | undefined) ?? undefined,
          platform,
        },
        chat: {
          id:      chatId,
          isGroup,
          groupName:     isGroup ? (this.#groupCache.get(chatId)?.subject ?? undefined) : undefined,
          addressingMode: isGroup ? addressingMode : undefined,
        },
        mediaType,
        body:          body !== "" ? body : undefined,
        hasMedia,
        isBot,
        prefix,
        command,
        args:          args as readonly string[] | undefined,
        timestamp,
        quotedMessage: quotedMsg ?? undefined,
        mentions:      mentions.length > 0 ? mentions : undefined,
        raw,
      };
    } catch { return null; }
  }
}