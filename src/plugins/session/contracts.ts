// Contratos da camada de sessão - completamente tool-agnostic.

import type { BaseEvent } from '../../contracts/event-bus.js';

export type MediaType =
  | 'text' | 'image' | 'video' | 'audio' | 'document'
  | 'sticker' | 'location' | 'contact' | 'reaction'
  | 'poll' | 'viewOnce' | 'gif' | 'event' | 'album'
  | 'unknown';

/**
 * Chave de mensagem - necessária para deletar, reagir, citar, etc. Equivalente ao `WAMessageKey` do
 * Baileys com campos LID adicionais.
 */
export interface MessageKey {
  readonly remoteJid:      string;
  readonly id:             string;
  readonly fromMe:         boolean;
  /** Participante em grupos (PN @s.whatsapp.net). */
  readonly participant?:   string | undefined;
  /** Participante no formato LID (@lid) - grupos com addressingMode='lid'. */
  readonly participantLid?: string | undefined;
  /** Modo de endereçamento: 'pn' | 'lid'. */
  readonly addressingMode?: string | undefined;
}

export interface MessageSender {
  readonly id:           string;
  readonly displayName?: string | undefined;
  readonly phoneNumber?: string | undefined;
  platform:              string;
}

export interface ChatContext {
  readonly id:          string;
  readonly isGroup:     boolean;
  readonly groupName?:  string | undefined;
  /** Modo de endereçamento do grupo: 'pn' | 'lid'. */
  readonly addressingMode?: 'pn' | 'lid' | undefined;
}

/** Mensagem recebida - carrega a `key` completa para operações de moderação. */
/** Figurinha e áudio de um sound sticker. */
export interface SoundStickerInput {
  readonly webp:    Buffer;
  readonly opus:    Buffer;
  readonly seconds: number;
}

export interface IncomingMessage {
  isBotAdmin:     boolean;
  readonly id:    string;
  readonly key:   MessageKey;
  readonly sender: MessageSender;
  readonly chat:   ChatContext;
  readonly mediaType: MediaType;
  readonly body?:     string | undefined;
  readonly prefix?:   string | undefined;
  readonly command?:  string | undefined;
  readonly args?:     readonly string[] | undefined;
  readonly timestamp: number;
  readonly quotedMessage?: IncomingMessage | undefined;
  readonly hasMedia: boolean;
  readonly isBot:    boolean;
  /** true se o sender usa formato LID (@lid). */
  readonly isLid?:   boolean | undefined;
  readonly mentions?: readonly string[] | undefined;
  readonly mediaBuffer?: Buffer | undefined;
  readonly raw: unknown;
}

export type ConnectionState =
  | 'disconnected' | 'connecting' | 'connected'
  | 'reconnecting' | 'qr-pending' | 'pairing' | 'error';

export interface SendTextOptions {
  quotedMessage?: IncomingMessage | undefined;
  mentions?:      string[]        | undefined;
  linkPreview?:   boolean         | undefined;
  /** Cor de fundo para status/stories. */
  backgroundColor?: string        | undefined;
  /** Fonte para status/stories. */
  font?:          number          | undefined;
}

export interface SendMediaOptions {
  caption?:     string  | undefined;
  mimetype?:    string  | undefined;
  filename?:    string  | undefined;
  asDocument?:  boolean | undefined;
  asSticker?:   boolean | undefined;
  asGif?:       boolean | undefined;
  asViewOnce?:  boolean | undefined;
  ptt?:         boolean | undefined;
  /** Envia como video note (círculo). */
  ptv?:         boolean | undefined;
  quotedMessage?: IncomingMessage | undefined;
  quoted?:      MessageKey       | undefined;
  mentions?:    string[]         | undefined;
}

export type PresenceType = 'available' | 'unavailable' | 'composing' | 'recording' | 'paused';

export type PrivacyValue         = 'all' | 'contacts' | 'contact_blacklist' | 'none';
export type PrivacyOnlineValue   = 'all' | 'match_last_seen';
export type PrivacyGroupAddValue = 'all' | 'contacts' | 'contact_blacklist';
export type ReadReceiptsValue    = 'all' | 'none';
export type PrivacyCallValue     = 'all' | 'known';

export interface ISession {
  readonly state: ConnectionState;
  readonly botId: string | null;
  /** Nome de exibição do bot (pushName), NÃO o JID. */
  readonly botName: string | null;

  getProfilePictureUrl(jid: string, resolution?: 'low' | 'high'): Promise<string | undefined>;

  sendText(chatId: string, text: string, opts?: SendTextOptions): Promise<string>;
  sendMedia(chatId: string, media: Buffer | string, opts?: SendMediaOptions): Promise<string>;

  reply(message: IncomingMessage, text: string): Promise<string>;
  replyWithMentions(message: IncomingMessage, text: string, mentions: string[]): Promise<string>;
  sendWithMentions(chatId: string, text: string, mentions: string[]): Promise<string>;

  react(message: IncomingMessage, emoji: string): Promise<void>;
  /** Reação automática de status de trabalho (⏳/✅/❌/🛑 etc). */
  reactWork(message: IncomingMessage, emoji: string): Promise<void>;
  deleteMessage(message: IncomingMessage): Promise<void>;
  editMessage(message: IncomingMessage, newText: string): Promise<void>;
  pinMessage(message: IncomingMessage, durationSeconds?: number): Promise<void>;
  markAsRead(messages: IncomingMessage[]): Promise<void>;
  sendPresence(chatId: string, type: PresenceType): Promise<void>;
  logout(): Promise<void>;
  downloadMedia(message: IncomingMessage): Promise<{ buffer: Buffer; mimetype?: string } | null>;

  // Novas operações Baileys

  /** Marca mensagens como favoritas (star). */
  starMessage(chatId: string, messageId: string, fromMe: boolean, star: boolean): Promise<void>;

  /** Arquiva / desarquiva um chat. */
  archiveChat(chatId: string, archive: boolean): Promise<void>;

  /** Silencia / dessilencia um chat. */
  muteChat(chatId: string, durationMs: number): Promise<void>;

  /** Verifica se um JID está registrado no WhatsApp. */
  checkExists(jid: string): Promise<boolean>;

  /** Obtém status de texto de um ou mais JIDs. */
  fetchStatus(...jids: string[]): Promise<{ jid: string; status?: string; setAt?: Date }[]>;

  /** Atualiza o nome de exibição do bot. */
  updateProfileName(name: string): Promise<void>;

  /** Atualiza o status de texto do bot. */
  updateProfileStatus(status: string): Promise<void>;

  /** Atualiza configurações de privacidade. */
  updatePrivacy(setting: {
    lastSeen?:      PrivacyValue;
    online?:        PrivacyOnlineValue;
    profilePicture?: PrivacyValue;
    status?:        PrivacyValue;
    readReceipts?:  ReadReceiptsValue;
    groupsAdd?:     PrivacyGroupAddValue;
    calls?:         PrivacyCallValue;
  }): Promise<void>;

  // Métodos que espelham a superfície do socket do Baileys 7.x, expostos
  // pelo contrato sem depender da biblioteca.

  /** Assina atualizações de presença (online / digitando / gravando / visto por último) de um contato. */
  presenceSubscribe(jid: string): Promise<void>;

  /** Envia um sound sticker: figurinha WebP com um áudio Ogg/Opus embutido (até 5 s). */
  sendSoundSticker(chatId: string, params: SoundStickerInput, quoted?: IncomingMessage): Promise<string>;

  /** Rejeita uma chamada de voz/vídeo recebida. */
  rejectCall(callId: string, callFrom: string): Promise<void>;

  /**
   * Solicita ao WhatsApp o envio de histórico de mensagens mais antigas que `oldestMessage` (on-demand
   * history sync).
   */
  fetchMessageHistory(count: number, oldestMessage: MessageKey, oldestMessageTimestamp: number): Promise<string>;

  /** Adiciona ou edita um contato na agenda do bot. */
  addOrEditContact(jid: string, contact: { firstName?: string; fullName?: string }): Promise<void>;
  /** Remove um contato da agenda do bot. */
  removeContact(jid: string): Promise<void>;

  /** Aplica um label (WhatsApp Business) a um chat. */
  addChatLabel(chatId: string, labelId: string): Promise<void>;
  /** Remove um label de um chat. */
  removeChatLabel(chatId: string, labelId: string): Promise<void>;
  /** Aplica um label a uma mensagem específica. */
  addMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void>;
  /** Remove um label de uma mensagem específica. */
  removeMessageLabel(chatId: string, messageId: string, labelId: string): Promise<void>;

  // Canais (Newsletter)

  /** Cria um novo canal (newsletter). */
  createChannel(name: string, description?: string): Promise<ChannelMetadata>;
  /** Busca metadados de um canal por convite ou JID. */
  getChannelMetadata(type: 'invite' | 'jid', key: string): Promise<ChannelMetadata | null>;
  /** Segue um canal. */
  followChannel(jid: string): Promise<void>;
  /** Deixa de seguir um canal. */
  unfollowChannel(jid: string): Promise<void>;
  /** Silencia notificações de um canal. */
  muteChannel(jid: string): Promise<void>;
  /** Reativa notificações de um canal. */
  unmuteChannel(jid: string): Promise<void>;
  /** Atualiza o nome de um canal (requer ser admin/owner). */
  updateChannelName(jid: string, name: string): Promise<void>;
  /** Atualiza a descrição de um canal. */
  updateChannelDescription(jid: string, description: string): Promise<void>;
  /** Reage a uma mensagem de canal. */
  reactToChannelMessage(jid: string, serverId: string, reaction?: string): Promise<void>;
}

/** Metadados de canal (newsletter) - espelha `WANewsletterMetadata` do Baileys. */
export interface ChannelMetadata {
  readonly id:               string;
  readonly name?:            string | undefined;
  readonly description?:     string | undefined;
  readonly subscriberCount?: number  | undefined;
  readonly inviteCode?:      string | undefined;
  readonly verified?:        boolean | undefined;
  readonly muteState?:       string | undefined;
  readonly creationTime?:    number | undefined;
}

export type ParticipantAction = 'add' | 'remove' | 'promote' | 'demote';

export type GroupSetting =
  | 'announcement'
  | 'not_announcement'
  | 'locked'
  | 'unlocked';

export type GroupAddMode = 'all_member_add' | 'admin_add';

/** Participante de grupo - sincronizado com WAGroupParticipant do Baileys. */
export interface GroupParticipant {
  readonly id:           string;
  /** JID no formato @lid (quando addressingMode='lid'). */
  readonly lid?:         string | undefined;
  /** JID no formato @s.whatsapp.net (quando id é LID). */
  readonly phoneNumber?: string | undefined;
  /** Username público (quando disponível). */
  readonly username?:    string | undefined;
  readonly admin:        'admin' | 'superadmin' | null;
}

/** Metadados de grupo - sincronizados com WAGroupMetadata do Baileys. */
export interface GroupMetadata {
  readonly id:                string;
  readonly subject:           string;
  readonly description?:      string | undefined;
  /** JID do proprietário (PN). */
  readonly owner?:            string | undefined;
  /** Notify name (nome exibido nas notificações). */
  readonly notify?:           string | undefined;
  /** Modo de endereçamento dos participantes: 'pn' | 'lid'. */
  readonly addressingMode?:   'pn' | 'lid' | undefined;
  readonly creation:          number;
  readonly participants:      readonly GroupParticipant[];
  readonly announce?:         boolean | undefined;
  readonly restrict?:         boolean | undefined;
  /** Membros também podem adicionar participantes. */
  readonly memberAddMode?:    boolean | undefined;
  /** Requer aprovação para entrar (join approval). */
  readonly joinApprovalMode?: boolean | undefined;
  /** JID da comunidade pai (quando linked). */
  readonly linkedParent?:     string | undefined;
  readonly isCommunity?:      boolean | undefined;
  readonly isCommunityAnnounce?: boolean | undefined;
  readonly ephemeralDuration?: number | undefined;
  readonly size?:             number | undefined;
}

export interface JoinRequestParticipant {
  readonly id:      string;
  readonly addedBy?: string | undefined;
}

export interface IGroupManager {
  updateParticipants(chatId: string, participants: string[], action: ParticipantAction): Promise<void>;
  updateGroupSetting(chatId: string, setting: GroupSetting): Promise<void>;
  updateGroupSubject(chatId: string, subject: string): Promise<void>;
  updateGroupDescription(chatId: string, description: string): Promise<void>;
  getGroupMetadata(chatId: string): Promise<GroupMetadata>;
  getInviteCode(chatId: string): Promise<string>;
  revokeInviteCode(chatId: string): Promise<string>;
  joinGroupByCode(inviteCode: string): Promise<string>;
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
  getAdmins(chatId: string): Promise<string[]>;
  removeParticipant(chatId: string, jid: string): Promise<void>;
  promoteParticipant(chatId: string, jid: string): Promise<void>;
  demoteParticipant(chatId: string, jid: string): Promise<void>;

  // Novos métodos Baileys

  /** Ativa ou desativa a exigência de aprovação para novos membros. */
  setJoinApprovalMode(chatId: string, mode: 'on' | 'off'): Promise<void>;

  /** Revoga convite de um usuário específico (V4). */
  revokeParticipantInvite(chatId: string, participantJid: string): Promise<boolean>;

  /** Obtém metadados de um grupo via código de convite (sem entrar). */
  getGroupByInviteCode(code: string): Promise<GroupMetadata>;

  /** Obtém todos os grupos e comunidades em que o bot participa. */
  getAllCommunities(): Promise<Record<string, GroupMetadata>>;

  /**
   * Aceita um convite de grupo recebido via mensagem (groupInviteMessage), sem depender do código de
   * convite bruto - usa a key da mensagem de convite original.
   */
  acceptGroupInviteV4(
    inviteMessageKey: MessageKey,
    groupJid: string,
    inviteCode: string,
    inviteExpiration?: number,
  ): Promise<string>;

  /** Cria uma comunidade (WhatsApp Community) - grupo pai que agrupa subgrupos vinculados. */
  createCommunity(subject: string, body: string): Promise<GroupMetadata | null>;

  /** Vincula um grupo existente a uma comunidade. */
  linkGroupToCommunity(communityJid: string, groupJid: string): Promise<void>;

  /** Desvincula um grupo de uma comunidade. */
  unlinkGroupFromCommunity(communityJid: string, groupJid: string): Promise<void>;
}

export interface SessionQrEvent extends BaseEvent {
  readonly type: 'session:qr';
  readonly qr:   string;
}
export interface SessionPairingCodeEvent extends BaseEvent {
  readonly type: 'session:pairing-code';
  readonly code: string;
}
export interface SessionConnectedEvent extends BaseEvent {
  readonly type:        'session:connected';
  readonly botId:       string;
  readonly displayName: string;
}
export interface SessionDisconnectedEvent extends BaseEvent {
  readonly type:          'session:disconnected';
  readonly reason:        string;
  readonly willReconnect: boolean;
}
export interface SessionStateChangedEvent extends BaseEvent {
  readonly type: 'session:state-changed';
  readonly from: ConnectionState;
  readonly to:   ConnectionState;
}
/** Dados de um evento de ligação (voz ou vídeo) reportado pelo Baileys. */
export interface SessionCallData {
  /** JID do chat da ligação (1:1) ou do grupo, já normalizado. */
  readonly chatId:     string;
  /** JID de quem está ligando, já normalizado. */
  readonly from:       string;
  /** PN do chamador quando `from` veio como LID (addressingMode='lid'). */
  readonly callerPn?:  string;
  /** ID único do evento de ligação - estável entre offer/ringing/.../terminate. */
  readonly id:         string;
  /** Status atual do ciclo de vida da ligação. */
  readonly status:     'offer' | 'ringing' | 'preaccept' | 'transport' | 'relaylatency' | 'timeout' | 'reject' | 'accept' | 'terminate';
  /** `true` para chamada de vídeo, `false`/undefined para chamada de voz. */
  readonly isVideo?:   boolean;
  /** `true` quando é uma ligação em grupo. */
  readonly isGroup?:   boolean;
  /** JID do grupo, quando `isGroup` é `true`. */
  readonly groupJid?:  string;
  /** `true` quando o evento chegou enquanto o bot estava offline (sync). */
  readonly offline:    boolean;
  /** Latência de relay em ms - só presente quando `status === 'relaylatency'`. */
  readonly latencyMs?: number;
  /** Timestamp do evento, conforme reportado pelo Baileys. */
  readonly date:       Date;
}

export interface SessionCallEvent extends BaseEvent, SessionCallData {
  readonly type: 'session:call';
}
export interface MessageReceivedEvent extends BaseEvent {
  readonly type:    'message:received';
  readonly message: IncomingMessage;
}
export interface CommandReceivedEvent extends BaseEvent {
  readonly type:    'message:command';
  readonly message: IncomingMessage;
  readonly command: string;
  readonly args:    readonly string[];
}

/** Emitido quando um participante entra no grupo (via group-participants.update). */
export interface GroupParticipantJoinedEvent extends BaseEvent {
  readonly type:          'group:participant-joined';
  readonly chatId:        string;
  readonly participantId: string;
}
/** Emitido quando um participante sai ou é removido do grupo. */
export interface GroupParticipantLeftEvent extends BaseEvent {
  readonly type:          'group:participant-left';
  readonly chatId:        string;
  readonly participantId: string;
  readonly action:        'remove' | 'leave';
}
