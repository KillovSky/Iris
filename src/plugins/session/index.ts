// Plugin de sessão WhatsApp - adapter Baileys completo.

import { parseConfig } from '../../utils/config.js';
import { IrisConfigService } from '../../config/service.js';
import { formatError } from '../../utils/error-format.js';

import { BasePlugin }      from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { ILogger }    from '../../contracts/logger.js';
import type { IEventBus }  from '../../contracts/event-bus.js';
import type {
  ISession, IGroupManager,
  ConnectionState, IncomingMessage,
  SendTextOptions, SendMediaOptions, PresenceType, SoundStickerInput,
  GroupMetadata, GroupParticipantJoinedEvent,
  GroupParticipantLeftEvent, ParticipantAction, GroupSetting,
  GroupAddMode, JoinRequestParticipant,
  SessionQrEvent, SessionPairingCodeEvent,
  SessionConnectedEvent, SessionDisconnectedEvent,
  SessionStateChangedEvent, MessageReceivedEvent, CommandReceivedEvent,
  SessionCallEvent, SessionCallData,
  PrivacyValue, PrivacyOnlineValue, PrivacyGroupAddValue,
  ReadReceiptsValue, PrivacyCallValue,
  MessageKey, ChannelMetadata,
} from './contracts.js';

export interface ISessionAdapter {
  connect(opts: SessionAdapterConnectOptions): Promise<void>;
  disconnect(): Promise<void>;
  sendText(chatId: string, text: string, opts?: SendTextOptions): Promise<string>;
  sendMedia(chatId: string, media: Buffer | string, opts?: SendMediaOptions): Promise<string>;
  sendSoundSticker(chatId: string, params: SoundStickerInput, quoted?: IncomingMessage): Promise<string>;
  react(message: IncomingMessage, emoji: string): Promise<void>;
  deleteMessage(message: IncomingMessage): Promise<void>;
  editMessage(message: IncomingMessage, newText: string): Promise<void>;
  pinMessage(message: IncomingMessage, durationSeconds?: number): Promise<void>;
  markAsRead(messages: IncomingMessage[]): Promise<void>;
  sendPresence(chatId: string, type: PresenceType): Promise<void>;
  updateParticipants(chatId: string, participants: string[], action: ParticipantAction): Promise<void>;
  updateGroupSetting(chatId: string, setting: GroupSetting): Promise<void>;
  updateGroupSubject(chatId: string, subject: string): Promise<void>;
  updateGroupDescription(chatId: string, description: string): Promise<void>;
  getGroupMetadata(chatId: string): Promise<GroupMetadata>;
  getInviteCode(chatId: string): Promise<string>;
  revokeInviteCode(chatId: string): Promise<string>;
  joinGroupByCode(code: string): Promise<string>;
  leaveGroup(chatId: string): Promise<void>;
  toggleEphemeral(chatId: string, seconds: number): Promise<void>;
  setAddMode(chatId: string, mode: GroupAddMode): Promise<void>;
  getJoinRequests(chatId: string): Promise<JoinRequestParticipant[]>;
  handleJoinRequests(chatId: string, participants: string[], action: 'approve' | 'reject'): Promise<void>;
  getAllGroups(): Promise<Record<string, GroupMetadata>>;
  checkExists(jid: string): Promise<boolean>;
  fetchBlocklist(): Promise<string[]>;
  updateBlockStatus(jid: string, action: 'block' | 'unblock'): Promise<void>;
  getProfilePictureUrl(jid: string, resolution?: 'low' | 'high'): Promise<string | undefined>;
  updateProfilePicture(jid: string, media: Buffer | string): Promise<void>;
  reply(message: IncomingMessage, text: string): Promise<string>;
  logout(): Promise<void>;
  downloadMedia(message: IncomingMessage): Promise<{ buffer: Buffer; mimetype?: string } | null>;
  getAdmins(chatId: string): Promise<string[]>;
  removeParticipant(chatId: string, jid: string): Promise<void>;
  promoteParticipant(chatId: string, jid: string): Promise<void>;
  demoteParticipant(chatId: string, jid: string): Promise<void>;
  readonly state: ConnectionState;
  readonly botId: string | null;
  /** Nome de exibição do bot (pushName da própria conta), para uso em textos/menus. */
  readonly botName: string | null;
  // New ISession methods
  starMessage(chatId: string, messageId: string, fromMe: boolean, star: boolean): Promise<void>;
  archiveChat(chatId: string, archive: boolean): Promise<void>;
  muteChat(chatId: string, durationMs: number): Promise<void>;
  fetchStatus(...jids: string[]): Promise<{ jid: string; status?: string; setAt?: Date }[]>;
  updateProfileName(name: string): Promise<void>;
  updateProfileStatus(status: string): Promise<void>;
  updatePrivacy(setting: {
    lastSeen?: PrivacyValue; online?: PrivacyOnlineValue;
    profilePicture?: PrivacyValue; status?: PrivacyValue;
    readReceipts?: ReadReceiptsValue; groupsAdd?: PrivacyGroupAddValue;
    calls?: PrivacyCallValue;
  }): Promise<void>;
  replyWithMentions(message: IncomingMessage, text: string, mentions: string[]): Promise<string>;
  sendWithMentions(chatId: string, text: string, mentions: string[]): Promise<string>;
  // New IGroupManager methods
  setJoinApprovalMode(chatId: string, mode: 'on' | 'off'): Promise<void>;
  revokeParticipantInvite(chatId: string, participantJid: string): Promise<boolean>;
  getGroupByInviteCode(code: string): Promise<GroupMetadata>;
  getAllCommunities(): Promise<Record<string, GroupMetadata>>;

  presenceSubscribe(jid: string): Promise<void>;
  rejectCall(callId: string, callFrom: string): Promise<void>;
  fetchMessageHistory(count: number, oldestMessage: MessageKey, oldestMessageTimestamp: number): Promise<string>;
  addOrEditContact(jid: string, contact: { firstName?: string; fullName?: string }): Promise<void>;
  removeContact(jid: string): Promise<void>;
  addChatLabel(chatId: string, labelId: string): Promise<void>;
  removeChatLabel(chatId: string, labelId: string): Promise<void>;
  addMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void>;
  removeMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void>;
  createChannel(name: string, description?: string): Promise<ChannelMetadata>;
  getChannelMetadata(type: 'invite' | 'jid', key: string): Promise<ChannelMetadata | null>;
  followChannel(jid: string): Promise<void>;
  unfollowChannel(jid: string): Promise<void>;
  muteChannel(jid: string): Promise<void>;
  unmuteChannel(jid: string): Promise<void>;
  updateChannelName(jid: string, name: string): Promise<void>;
  updateChannelDescription(jid: string, description: string): Promise<void>;
  reactToChannelMessage(jid: string, serverId: string, reaction?: string): Promise<void>;
  acceptGroupInviteV4(inviteMessageKey: MessageKey, groupJid: string, inviteCode: string, inviteExpiration?: number): Promise<string>;
  createCommunity(subject: string, body: string): Promise<GroupMetadata | null>;
  linkGroupToCommunity(communityJid: string, groupJid: string): Promise<void>;
  unlinkGroupFromCommunity(communityJid: string, groupJid: string): Promise<void>;

  /** Injeta o logger estruturado da Íris no adapter (opcional). */
  setLogger?(logger: ILogger): void;
}

export interface SessionAdapterConnectOptions {
  sessionDir:          string;
  prefixes:            string[];
  phoneNumber?:        string | undefined;
  onQr:                (qr: string) => void;
  onPairingCode:       (code: string) => void;
  onConnected:         (botId: string, displayName: string) => void;
  onDisconnected:      (reason: string, willReconnect: boolean) => void;
  onMessage:           (message: IncomingMessage) => void;
  onParticipantsUpdate:(chatId: string, participants: string[], action: string) => void;
  /** Chamado a cada evento de ligação recebido/validado pelo Baileys. */
  onCall?:             (call: SessionCallData) => void;
  /** Caminho do banco SQLite para auth state. */
  authDbPath?:         string | undefined;
  /** ID de sessão único - permite múltiplos logins no mesmo banco. */
  sessionId?:          string | undefined;
  /** Modo de auth state preferido: Padrão: `'sqlite'` com fallback automático. */
  authMode?:           'sqlite' | 'node-sqlite' | 'multi-file' | undefined;
  /** Callback opcional informando qual modo de auth foi escolhido. */
  onAuthMode?:         (mode: string) => void;
  /**
   * Se `true`, mensagens enviadas pelo próprio bot (fromMe=true) são processadas como comandos -
   * permite que o dono controle o bot pelo próprio WhatsApp.
   */
  botCommands?:        boolean | undefined;
}

interface SessionConfig {
  sessionDir?: string;
  prefixes?: string[];
  phoneNumber?: string;
  maxReconnectAttempts?: number;
  reconnectBaseDelayMs?: number;
  authDbPath?: string;
  sessionId?: string;
  authMode?: 'sqlite' | 'node-sqlite' | 'multi-file';
  /** Processar mensagens do próprio bot como comandos. */
  botCommands?: boolean;
}

// Reexportado de ./adapters/baileys.adapter.ts
import { BaileysAdapter } from './adapters/baileys.adapter.js';
import { background } from '../../utils/background.js';
export { BaileysAdapter } from './adapters/baileys.adapter.js';
export {
  createAuthState,
  createSqliteAuthState,
  createNodeSqliteAuthState,
  createMultiFileAuthStateFallback,
  BAILEYS_AUTH_SCHEMA,
  BAILEYS_AUTH_IDX,
} from './adapters/sql-auth-state.adapter.js';
export type {
  BaileysAuthState,
  BaileysAuthResult,
  SqlAuthStateOptions,
  AuthStateMode,
} from './adapters/sql-auth-state.adapter.js';

/** Plugin de sessão da Íris. */
export class SessionPlugin extends BasePlugin implements ISession, IGroupManager {
  readonly meta = {
    id:           'iris/session',
    version:      '2.0.0',
    description:  'Sessão WhatsApp completa (mensagens + grupos) via Baileys',
    dependencies: ['iris/indexer'] as string[],
  } as const;

  #adapter:         ISessionAdapter | null = null;
  #connState:       ConnectionState = 'disconnected';
  #reconnectCount   = 0;
  #maxReconnect     = 5;
  #reconnectBaseMs  = 3_000;
  #reconnectTimer:  ReturnType<typeof setTimeout> | null = null;
  #customAdapter:   ISessionAdapter | null = null;

  // Infraestrutura retida - NÃO o ctx inteiro
  #logger:   ILogger   | null = null;
  #eventBus: IEventBus | null = null;

  // Todo caminho de reação (dispatcher ou comando) passa por `react()` e
  // respeita `reactOnWork.enable`, para não reagir em excesso (risco de ban).
  #reactOnWorkEnabled = false;

  useAdapter(adapter: ISessionAdapter): void { this.#customAdapter = adapter; }

  // ISession

  get state(): ConnectionState { return this.#connState; }
  get botId(): string | null   { return this.#adapter?.botId ?? null; }
  /** Nome de exibição do bot (ex: "Íris"), não o JID. */
  get botName(): string | null { return this.#adapter?.botName ?? null; }

  async sendText(chatId: string, text: string, opts?: SendTextOptions): Promise<string> {
    this.#assertConnected();
    return this.#adapter!.sendText(chatId, text, opts);
  }

  async sendMedia(chatId: string, media: Buffer | string, opts?: SendMediaOptions): Promise<string> {
    this.#assertConnected();
    return this.#adapter!.sendMedia(chatId, media, opts);
  }

  async sendSoundSticker(chatId: string, params: SoundStickerInput, quoted?: IncomingMessage): Promise<string> {
    this.#assertConnected();
    return this.#adapter!.sendSoundSticker(chatId, params, quoted);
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
    this.#assertConnected();
    return this.#adapter!.react(message, emoji);
  }

  // Reação automática de "status de trabalho" (⏳ processando, ✅ sucesso,
  // ❌ erro, 🛑 cooldown etc). Diferente de `react()`, que é a primitiva crua
  // usada por comandos explícitos como `!react`, este método SEMPRE respeita
  // `reactOnWork.enable` (padrão: desligada). Motivo: dezenas de comandos
  // reagiam direto via `session.react()` ignorando essa config, fazendo a
  // Íris reagir com emoji em toda mensagem processada mesmo desligada - uso
  // excessivo de reações pode levar ao ban da conta pelo WhatsApp.
  async reactWork(message: IncomingMessage, emoji: string): Promise<void> {
    if (!this.#reactOnWorkEnabled) return;
    await this.react(message, emoji).catch(() => undefined);
  }

  async deleteMessage(message: IncomingMessage): Promise<void> {
    this.#assertConnected();
    return this.#adapter!.deleteMessage(message);
  }

  async editMessage(message: IncomingMessage, newText: string): Promise<void> {
    this.#assertConnected();
    return this.#adapter!.editMessage(message, newText);
  }

  async pinMessage(message: IncomingMessage, durationSeconds = 86_400): Promise<void> {
    this.#assertConnected();
    return this.#adapter!.pinMessage(message, durationSeconds);
  }

  async markAsRead(messages: IncomingMessage[]): Promise<void> {
    this.#assertConnected();
    return this.#adapter!.markAsRead(messages);
  }

  async sendPresence(chatId: string, type: PresenceType): Promise<void> {
    this.#assertConnected();
    return this.#adapter!.sendPresence(chatId, type);
  }

  async logout(): Promise<void> { await this.#adapter?.disconnect(); }

  async downloadMedia(message: IncomingMessage): Promise<{ buffer: Buffer; mimetype?: string } | null> {
    this.#assertConnected(); return this.#adapter!.downloadMedia(message);
  }

  // IGroupManager

  async updateParticipants(chatId: string, participants: string[], action: ParticipantAction): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateParticipants(chatId, participants, action);
  }

  async updateGroupSetting(chatId: string, setting: GroupSetting): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateGroupSetting(chatId, setting);
  }

  async updateGroupSubject(chatId: string, subject: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateGroupSubject(chatId, subject);
  }

  async updateGroupDescription(chatId: string, description: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateGroupDescription(chatId, description);
  }

  async getGroupMetadata(chatId: string): Promise<GroupMetadata> {
    this.#assertConnected(); return this.#adapter!.getGroupMetadata(chatId);
  }

  async getInviteCode(chatId: string): Promise<string> {
    this.#assertConnected(); return this.#adapter!.getInviteCode(chatId);
  }

  async revokeInviteCode(chatId: string): Promise<string> {
    this.#assertConnected(); return this.#adapter!.revokeInviteCode(chatId);
  }

  async joinGroupByCode(code: string): Promise<string> {
    this.#assertConnected(); return this.#adapter!.joinGroupByCode(code);
  }

  async leaveGroup(chatId: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.leaveGroup(chatId);
  }

  async toggleEphemeral(chatId: string, seconds: number): Promise<void> {
    this.#assertConnected(); return this.#adapter!.toggleEphemeral(chatId, seconds);
  }

  async setAddMode(chatId: string, mode: GroupAddMode): Promise<void> {
    this.#assertConnected(); return this.#adapter!.setAddMode(chatId, mode);
  }

  async getJoinRequests(chatId: string): Promise<JoinRequestParticipant[]> {
    this.#assertConnected(); return this.#adapter!.getJoinRequests(chatId);
  }

  async handleJoinRequests(chatId: string, participants: string[], action: 'approve' | 'reject'): Promise<void> {
    this.#assertConnected(); return this.#adapter!.handleJoinRequests(chatId, participants, action);
  }

  async getAllGroups(): Promise<Record<string, GroupMetadata>> {
    this.#assertConnected(); return this.#adapter!.getAllGroups();
  }

  async checkExists(jid: string): Promise<boolean> {
    this.#assertConnected(); return this.#adapter!.checkExists(jid);
  }

  async fetchBlocklist(): Promise<string[]> {
    this.#assertConnected(); return this.#adapter!.fetchBlocklist();
  }

  async updateBlockStatus(jid: string, action: 'block' | 'unblock'): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateBlockStatus(jid, action);
  }

  async getProfilePictureUrl(jid: string, resolution?: 'low' | 'high'): Promise<string | undefined> {
    this.#assertConnected(); return this.#adapter!.getProfilePictureUrl(jid, resolution);
  }

  async updateProfilePicture(jid: string, media: Buffer | string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateProfilePicture(jid, media);
  }

  async getAdmins(chatId: string): Promise<string[]> {
    this.#assertConnected(); return this.#adapter!.getAdmins(chatId);
  }

  async removeParticipant(chatId: string, jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.removeParticipant(chatId, jid);
  }

  async promoteParticipant(chatId: string, jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.promoteParticipant(chatId, jid);
  }

  async demoteParticipant(chatId: string, jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.demoteParticipant(chatId, jid);
  }

  // Novos métodos ISession

  async starMessage(chatId: string, messageId: string, fromMe: boolean, star: boolean): Promise<void> {
    this.#assertConnected(); return this.#adapter!.starMessage(chatId, messageId, fromMe, star);
  }

  async archiveChat(chatId: string, archive: boolean): Promise<void> {
    this.#assertConnected(); return this.#adapter!.archiveChat(chatId, archive);
  }

  async muteChat(chatId: string, durationMs: number): Promise<void> {
    this.#assertConnected(); return this.#adapter!.muteChat(chatId, durationMs);
  }

  async fetchStatus(...jids: string[]): Promise<{ jid: string; status?: string; setAt?: Date }[]> {
    this.#assertConnected(); return this.#adapter!.fetchStatus(...jids);
  }

  async updateProfileName(name: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateProfileName(name);
  }

  async updateProfileStatus(status: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateProfileStatus(status);
  }

  async updatePrivacy(setting: {
    lastSeen?: PrivacyValue; online?: PrivacyOnlineValue;
    profilePicture?: PrivacyValue; status?: PrivacyValue;
    readReceipts?: ReadReceiptsValue; groupsAdd?: PrivacyGroupAddValue;
    calls?: PrivacyCallValue;
  }): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updatePrivacy(setting);
  }

  // Novos métodos IGroupManager

  async setJoinApprovalMode(chatId: string, mode: 'on' | 'off'): Promise<void> {
    this.#assertConnected(); return this.#adapter!.setJoinApprovalMode(chatId, mode);
  }

  async revokeParticipantInvite(chatId: string, participantJid: string): Promise<boolean> {
    this.#assertConnected(); return this.#adapter!.revokeParticipantInvite(chatId, participantJid);
  }

  async getGroupByInviteCode(code: string): Promise<GroupMetadata> {
    this.#assertConnected(); return this.#adapter!.getGroupByInviteCode(code);
  }

  async getAllCommunities(): Promise<Record<string, GroupMetadata>> {
    this.#assertConnected(); return this.#adapter!.getAllCommunities();
  }

  async presenceSubscribe(jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.presenceSubscribe(jid);
  }

  async rejectCall(callId: string, callFrom: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.rejectCall(callId, callFrom);
  }

  async fetchMessageHistory(count: number, oldestMessage: MessageKey, oldestMessageTimestamp: number): Promise<string> {
    this.#assertConnected(); return this.#adapter!.fetchMessageHistory(count, oldestMessage, oldestMessageTimestamp);
  }

  async addOrEditContact(jid: string, contact: { firstName?: string; fullName?: string }): Promise<void> {
    this.#assertConnected(); return this.#adapter!.addOrEditContact(jid, contact);
  }

  async removeContact(jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.removeContact(jid);
  }

  async addChatLabel(chatId: string, labelId: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.addChatLabel(chatId, labelId);
  }

  async removeChatLabel(chatId: string, labelId: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.removeChatLabel(chatId, labelId);
  }

  async addMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.addMessageLabel(chatId, messageId, labelId);
  }

  async removeMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.removeMessageLabel(chatId, messageId, labelId);
  }

  async createChannel(name: string, description?: string): Promise<ChannelMetadata> {
    this.#assertConnected(); return this.#adapter!.createChannel(name, description);
  }

  async getChannelMetadata(type: 'invite' | 'jid', key: string): Promise<ChannelMetadata | null> {
    this.#assertConnected(); return this.#adapter!.getChannelMetadata(type, key);
  }

  async followChannel(jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.followChannel(jid);
  }

  async unfollowChannel(jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.unfollowChannel(jid);
  }

  async muteChannel(jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.muteChannel(jid);
  }

  async unmuteChannel(jid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.unmuteChannel(jid);
  }

  async updateChannelName(jid: string, name: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateChannelName(jid, name);
  }

  async updateChannelDescription(jid: string, description: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.updateChannelDescription(jid, description);
  }

  async reactToChannelMessage(jid: string, serverId: string, reaction?: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.reactToChannelMessage(jid, serverId, reaction);
  }

  async acceptGroupInviteV4(inviteMessageKey: MessageKey, groupJid: string, inviteCode: string, inviteExpiration?: number): Promise<string> {
    this.#assertConnected(); return this.#adapter!.acceptGroupInviteV4(inviteMessageKey, groupJid, inviteCode, inviteExpiration);
  }

  async createCommunity(subject: string, body: string): Promise<GroupMetadata | null> {
    this.#assertConnected(); return this.#adapter!.createCommunity(subject, body);
  }

  async linkGroupToCommunity(communityJid: string, groupJid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.linkGroupToCommunity(communityJid, groupJid);
  }

  async unlinkGroupFromCommunity(communityJid: string, groupJid: string): Promise<void> {
    this.#assertConnected(); return this.#adapter!.unlinkGroupFromCommunity(communityJid, groupJid);
  }
  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    // Armazena apenas infraestrutura - NÃO o ctx inteiro
    this.#logger   = ctx.logger;
    this.#eventBus = ctx.eventBus;

    const { config: cfg } = parseConfig<SessionConfig>(ctx.config, {
      sessionDir:           './databases/sessions',
      prefixes:             ['!', '/'],
      maxReconnectAttempts: 5,
      reconnectBaseDelayMs: 3_000,
    });
    this.#maxReconnect    = cfg.maxReconnectAttempts ?? 5;
    this.#reconnectBaseMs = cfg.reconnectBaseDelayMs ?? 3_000;
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    // IrisConfigService não é um plugin do Kernel (é criado no bootstrap),
    // então é montado direto de ctx.rawConfig.
    const cfgSvc = IrisConfigService.fromProvider(ctx.rawConfig);
    const globalPrefixes = (cfgSvc.get('prefixes') as string[] | undefined) ?? ['!', '/'];
    const globalBotCmds  = (cfgSvc.get('botCommands') as boolean | undefined) ?? false;

    // Config global de reações automáticas (default: desligada).
    const globalReactOnWork = cfgSvc.get('reactOnWork') as { enable?: boolean } | undefined;
    this.#reactOnWorkEnabled = globalReactOnWork?.enable ?? false;

    // Pairing code: lê do config global (chave 'pairingCode').
    // Se true e phoneNumber não definido no escopo local, deriva do primeiro owner JID.
    // Baileys precisa do número de telefone (apenas dígitos) para solicitar o código.
    const globalPairingCode = (cfgSvc.get('pairingCode') as boolean | undefined) ?? false;
    let derivedPhoneNumber: string | undefined;
    if (globalPairingCode) {
      const owners = cfgSvc.get('owner') as readonly string[] | undefined;
      const firstOwner = owners?.[0] ?? '';
      // Extrai apenas dígitos do JID: '5518998044132@s.whatsapp.net' → '5518998044132'
      const digits = firstOwner.replace(/\D/g, '');
      if (digits.length >= 7) derivedPhoneNumber = digits;
    }

    const { config: cfg } = parseConfig<SessionConfig>(ctx.config, {
      sessionDir:           './databases/sessions',
      prefixes:             globalPrefixes,
      maxReconnectAttempts: 5,
      reconnectBaseDelayMs: 3_000,
      botCommands:          globalBotCmds,
    });
    this.#adapter = this.#customAdapter ?? new BaileysAdapter();
    this.#adapter.setLogger?.(ctx.logger);
    this.#setState('connecting');

    // Prioridade para phoneNumber: config local > derivado do owner (quando pairingCode:true)
    const resolvedPhone = cfg.phoneNumber ?? derivedPhoneNumber;

    await this.#adapter.connect({
      sessionDir:   cfg.sessionDir ?? './databases/sessions',
      // Bug #4: usa prefixes do config global se não definido localmente
      prefixes:     ((cfg.prefixes?.length ?? 0) > 0 && cfg.prefixes != null ? cfg.prefixes : globalPrefixes).slice(),
      botCommands:  cfg.botCommands ?? globalBotCmds,
      ...(resolvedPhone !== undefined ? { phoneNumber: resolvedPhone } : {}),
      authDbPath: cfg.authDbPath ?? './databases/baileys_auth.db',
      sessionId:  cfg.sessionId  ?? 'default',
      authMode:   cfg.authMode,
      onAuthMode: (mode) => {
        this.#logger?.info('Auth state mode selecionado.', { mode });
      },

      onQr: (qr) => {
        this.#setState('qr-pending');
        background(this.#eventBus?.emit<SessionQrEvent>({ type: 'session:qr', timestamp: Date.now(), qr }));
      },
      onPairingCode: (code) => {
        this.#setState('pairing');
        background(this.#eventBus?.emit<SessionPairingCodeEvent>({ type: 'session:pairing-code', timestamp: Date.now(), code }));
      },
      onConnected: (botId, displayName) => {
        this.#reconnectCount = 0;
        this.#setState('connected');
        background(this.#eventBus?.emit<SessionConnectedEvent>({
          type: 'session:connected', timestamp: Date.now(), botId, displayName,
        }));
        this.#logger?.info('Sessão conectada.', { botId, displayName });
      },
      onDisconnected: (reason, willReconnect) => {
        this.#setState(willReconnect ? 'reconnecting' : 'disconnected');
        if (willReconnect) {
          this.#logger?.warn('Sessão desconectada — reconectando automaticamente.', { reason });
        } else {
          this.#logger?.error('Sessão desconectada permanentemente (logout).', { reason });
        }
        background(this.#eventBus?.emit<SessionDisconnectedEvent>({
          type: 'session:disconnected', timestamp: Date.now(), reason, willReconnect,
        }));
        // Reconexão gerenciada pelo adapter internamente (recrição limpa do WASocket).
        // scheduleReconnect() não é mais necessário - evita double-reconnect.
      },
      onMessage: (message) => { background(this.#handleMessage(message)); },
      onCall: (call) => {
        // Passivo por enquanto: só recebe, valida (o adapter já normaliza
        // JIDs e tipa o status) e repassa pelo eventBus. Nenhuma automação
        // de ligação (auto-rejeitar, notificar, bloquear) é feita aqui.
        background(this.#eventBus?.emit<SessionCallEvent>({
          type: 'session:call', timestamp: Date.now(), ...call,
        }));
      },
      onParticipantsUpdate: (chatId, participants, action) => {
        for (const pid of participants) {
          if (action === 'add') {
            background(this.#eventBus?.emit<GroupParticipantJoinedEvent>({
              type: 'group:participant-joined', timestamp: Date.now(), chatId, participantId: pid,
            }));
          } else if (action === 'remove' || action === 'leave') {
            background(this.#eventBus?.emit<GroupParticipantLeftEvent>({
              type: 'group:participant-left', timestamp: Date.now(), chatId, participantId: pid,
              action: action,
            }));
          }
        }
      },
    });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    if (this.#reconnectTimer !== null) { clearTimeout(this.#reconnectTimer); this.#reconnectTimer = null; }
    await this.#adapter?.disconnect();
    this.#setState('disconnected');
  }

  protected override async onDispose(): Promise<void> {
    this.#adapter  = null;
    this.#logger   = null;
    this.#eventBus = null;
  }

  // Privado

  #setState(next: ConnectionState): void {
    const from      = this.#connState;
    this.#connState = next;
    background(this.#eventBus?.emit<SessionStateChangedEvent>({
      type: 'session:state-changed', timestamp: Date.now(), from, to: next,
    }));
  }

  #scheduleReconnect(cfg: SessionConfig): void {
    if (this.#reconnectCount >= this.#maxReconnect) {
      this.#logger?.error('Máximo de tentativas de reconexão atingido — desistindo.', {
        tentativas: this.#reconnectCount,
      });
      this.#setState('error');
      return;
    }
    const attempt = this.#reconnectCount + 1;
    const delay   = this.#reconnectBaseMs * Math.pow(2, this.#reconnectCount++);
    this.#logger?.warn('Reconectando após desconexão.', {
      tentativa:  attempt,
      maxTentativas: this.#maxReconnect,
      atrasoMs:   delay,
    });

    this.#reconnectTimer = setTimeout(() => { background((async () => {
      this.#reconnectTimer = null;
      if (this.#adapter != null) {
        try {
          // Reconecta reutilizando o mesmo adapter
          await this.#adapter.connect({
            sessionDir: cfg.sessionDir ?? './databases/sessions',
            prefixes:   cfg.prefixes   ?? ['!', '/'],
            onQr:                () => {},
            onPairingCode:       () => {},
            onConnected:         () => {},
            onDisconnected:      (_, will) => { if (will) this.#scheduleReconnect(cfg); },
            onMessage:            (m) => { background(this.#handleMessage(m)); },
            onParticipantsUpdate: () => {},
          });
        } catch (err) {
          this.#logger?.error('Falha ao tentar reconectar — nova tentativa será agendada.', {
            tentativa: attempt,
            ...formatError(err),
          });
          this.#scheduleReconnect(cfg);
        }
      }
    })()); }, delay);
  }

  async #handleMessage(message: IncomingMessage): Promise<void> {
    if (this.#eventBus == null) return;
    await this.markAsRead([message]).catch(() => undefined);
    await this.#eventBus.emit<MessageReceivedEvent>({ type: 'message:received', timestamp: Date.now(), message });
    if (message.command != null && message.command !== '') {
      await this.#eventBus.emit<CommandReceivedEvent>({
        type: 'message:command', timestamp: Date.now(), message,
        command: message.command, args: message.args ?? [],
      });
    }
  }

  #assertConnected(): void {
    if (this.#connState !== 'connected' || this.#adapter == null) {
      throw new Error('SessionPlugin: sessão não está conectada.');
    }
  }
}
