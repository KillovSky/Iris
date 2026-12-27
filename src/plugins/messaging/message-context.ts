// Construct da Íris - parsing de mensagens Baileys em dois estágios.

import type { MessageKey, GroupMetadata }
  from '../session/contracts.js';
import { orElse } from '../../utils/or-else.js';
import { stringify } from '../../utils/stringify.js';

/** Remove sufixos JID. */
const RE_JID_STRIP     = /@s\.whatsapp\.net|@g\.us|@lid/gi;
/** Presença de dígitos - sem flag `g` (evita `lastIndex` stateful). */
const RE_HAS_DIGITS    = /[0-9]+/;
/** Divide por um ou mais espaços. */
const RE_SPACES        = / +/;
/** Remove diacríticos após NFD. */
const RE_DIACRITICS    = /\p{M}/gu;
/** Emojis Unicode. */
const RE_EMOJI         = /\p{Emoji}/gu;
/** Caracteres especiais que quebram SQLite. */
const RE_SPECIAL_CHARS = /[`~!@#$%^&*()_|+\-=?;:'",.[\]{}\\/]/gu;
/** URLs http/https e www. */
const RE_URL           = /https?:\/\/\S+|www\.\S+/gi;
/** Convites de grupo WhatsApp - sem flag `g` (usado só com `.test()`, evita bug de `lastIndex`). */
const RE_INVITE        = /chat\.whatsapp\.(?:com|net)\/\S+/i;

/** Tipos de mensagem do Baileys `proto.IMessage`. */
const MESSAGE_TYPES = new Set([
  'audioMessage', 'bcallMessage', 'botInvokeMessage',
  'buttonsMessage', 'buttonsResponseMessage', 'contactMessage',
  'conversation', 'contactsArrayMessage', 'documentMessage',
  'documentWithCaptionMessage', 'editedMessage', 'ephemeralMessage',
  'extendedTextMessage', 'groupInviteMessage', 'groupMentionedMessage',
  'imageMessage', 'interactiveMessage', 'interactiveResponseMessage',
  'invoiceMessage', 'listMessage', 'listResponseMessage',
  'liveLocationMessage', 'locationMessage', 'lottieStickerMessage',
  'messageHistoryBundle', 'newsletterAdminInviteMessage', 'orderMessage',
  'pollCreationMessage', 'pollCreationMessageV2', 'pollCreationMessageV3',
  'pollUpdateMessage', 'productMessage', 'protocolMessage', 'ptvMessage',
  'reactionMessage', 'requestPaymentMessage', 'scheduledCallCreationMessage',
  'scheduledCallEditMessage', 'sendPaymentMessage', 'senderKeyDistributionMessage',
  'stickerMessage', 'templateButtonReplyMessage', 'templateMessage',
  'videoMessage', 'viewOnceMessage', 'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
] as const);

/** Chaves de extração do body textual, em ordem de prioridade. */
const BODY_KEYS = [
  'caption', 'conversation', 'text', 'selectedId', 'selectedRowId',
  'selectedButtonId', 'matchedText', 'displayName', 'title',
  'fileName', 'selectedDisplayText', 'note', 'body', 'description',
] as const;

/** Tipos de mídia descriptografáveis - Baileys `downloadMediaMessage` / `downloadContentFromMessage`. */
const DECRYPT_TYPES = new Set([
  'ppic', 'product', 'image', 'video', 'sticker', 'audio', 'gif', 'ptt',
  'thumbnail-document', 'thumbnail-image', 'thumbnail-link', 'thumbnail-video',
  'md-app-state', 'md-msg-hist', 'document', 'product-catalog-image',
  'payment-bg-image',
]);

/** Array readonly para consumo externo (campo `decryptFormats`). */
const DECRYPT_FORMATS: readonly string[] = Object.freeze([...DECRYPT_TYPES]);

const VIDEO_MIMES = new Set([
  'video/mp4', 'video', 'video/mpeg', 'video/quicktime',
  'video/x-flv', 'video/x-ms-asf', 'video/avi', 'video/3gpp',
]);
const IMAGE_MIMES = new Set([
  'image', 'image/jpeg', 'image/bmp', 'image/png', 'image/webp',
]);

/** Plataforma detectada via análise do ID da mensagem (padrão Baileys). */
export type DevicePlatform = 'web' | 'ios' | 'android' | 'desktop' | 'unknown';

/** Permissões consolidadas da mensagem. */
export interface MessagePermissions {
  readonly isOwner:        boolean;
  readonly isGroupAdmin:   boolean;
  readonly isBotAdmin:     boolean;
  readonly isGroupCreator: boolean;
  /** Preenchido pelo PermissionsPlugin downstream via `withPerms()`. */
  readonly isVip:          boolean;
  /** Preenchido pelo PermissionsPlugin downstream via `withPerms()`. */
  readonly isModerator:    boolean;
  /** Preenchido pelo PermissionsPlugin downstream via `withPerms()`. */
  readonly isBanned:       boolean;
  readonly isBlocked:      boolean;
  readonly isAllowed:      boolean;
}

/** Dados de mídia da mensagem. */
export interface MediaData {
  readonly isMedia:        boolean;
  readonly mimetype:       string;
  readonly isImage:        boolean;
  readonly isVideo:        boolean;
  readonly isAudio:        boolean;
  readonly isDocument:     boolean;
  readonly isSticker:      boolean;
  readonly isLocation:     boolean;
  readonly isLiveLocation: boolean;
  readonly isContact:      boolean;
  readonly isContactArray: boolean;
  readonly isReaction:     boolean;
  readonly isViewOnce:     boolean;
  readonly isAnimated:     boolean;
  /** true se for vídeo com gifPlayback=true (formato GIF do WhatsApp). */
  readonly isGif:          boolean;
  readonly canSticker:     boolean;
  /** Chave de envio derivada do tipo (ex: 'image', 'video', 'text'). */
  readonly sendingKey:     string;
  /** Alias de sendingKey para download. */
  readonly typeDecrypt:    string;
  /** Buffer baixado - apenas quando isCmd=true e tamanho ≤ maxDecryptKb. */
  decryptedBuffer?:        Buffer | undefined;
}

/** Mensagem citada (quoted). */
export interface QuotedData {
  readonly isQuoted:            boolean;
  /** Objeto da mensagem citada - nível 1 já extraído (ex: `imageMessage: {...}`). */
  readonly quotedMessage?:      unknown;
  /** Tipo bruto da msg citada (ex: 'imageMessage'). */
  readonly quotedType:          string;
  readonly quotedTypeFormatted: string;
  readonly quotedTypeLower:     string;
  readonly isQuotedMedia:       boolean;
  readonly isQuotedSticker:     boolean;
  /** true para msgs citadas que eram viewOnce. */
  readonly isQuotedViewOnce:    boolean;
  readonly isQuotedAnimated:    boolean;
  /** Objeto base completo (equivalente a `quotedBaseMsg`). */
  readonly quotedBaseMsg?:      unknown;
  /** Buffer descriptografado da mídia citada (se isCmd=true). */
  quotedBuffer?:                Buffer | undefined;
  /** Participante que enviou a msg citada (para reply e menção). */
  readonly quotedParticipant?: string | undefined;
  /** Stanza ID da msg citada (para lookup no histórico). */
  readonly quotedStanzaId?:    string | undefined;
}

/** Argumentos extraídos do body. */
export interface MessageArgs {
  /** Body sem prefixo e sem o comando. */
  readonly body:     string;
  /** Body original completo (com prefixo). */
  readonly rawBody:  string;
  readonly parts:    readonly string[];
  readonly args:     readonly string[];
  readonly argl:     readonly string[];
  readonly argc:     readonly string[];
  readonly arg:      string;
  readonly arks:     string;
  readonly arqc:     string;
  readonly emojis:   readonly string[];
  readonly urlData:  readonly string[];
  readonly isInvite: boolean;
  /** Equivalente a `oldbody` - body da `conversation` pura, sem processamento. */
  readonly oldbody:  string;
}

/** Dados de grupo. */
export interface GroupData {
  readonly isGroup:           boolean;
  readonly isGroupMsg:        boolean;
  readonly groupId:           string;
  /** Nome sanitizado (sem chars especiais quando fixEscape=true). */
  readonly groupName:         string;
  /** Nome original sem sanitização. */
  readonly originalName:      string;
  /** JIDs completos dos membros - `participants[].id`. */
  readonly membersJid:        readonly string[];
  readonly membersFormatted:  readonly string[];
  readonly adminsJid:         readonly string[];
  readonly adminsFormatted:   readonly string[];
  /** JID do superadmin (criador). */
  readonly creatorJid:        string | undefined;
}

/** Campos de segurança/moderação. */
export interface SecurityFields {
  readonly content:      string;
  readonly caption:      string;
  readonly comment:      string;
  readonly filename:     string;
  readonly matchedText:  string;
  readonly text:         string;
  readonly descriptionT: string;
  readonly titleT:       string;
}

/** MessageContext - objeto central passado a todos os handlers de comando. */
export interface MessageContext {
  // Identidade
  readonly messageId:    string;
  readonly messageKey:   MessageKey;
  /** Equivalente a `baseID`, `serial`, `id`. */
  readonly id:           string;
  readonly timestamp:    number;
  /** Latência de leitura em segundos. */
  readonly procTime:     number;
  /** Latência formatada. */
  readonly pingTime:     string;
  readonly debugExec:    number;
  readonly readDate:     number;
  readonly actualMoment: number;
  readonly time:         string;
  readonly dateOfDay:    number;
  readonly platform:     DevicePlatform;
  readonly side:         number;
  readonly lvpc:         number;

  // Remetente
  /** JID completo. */
  readonly senderJid:        string;
  /** Número sem sufixo. */
  readonly senderNum:        string;
  /** Nome sanitizado. */
  readonly pushname:         string;
  /** Nome sem sanitização. */
  readonly originalPushname: string;
  readonly isBot:            boolean;
  readonly isLid:            boolean;

  // Chat
  readonly chatId:    string;
  /** Nome do chat sanitizado. */
  readonly chatName:  string;
  /** Equivalente a `typeName`. */
  readonly typeName:  string;
  /** Equivalente a `typeId`. */
  readonly typeId:    string;
  readonly typeChat:  'groups' | 'private';
  readonly group:     GroupData;

  // Tipo de mensagem
  /** Tipo bruto Baileys (ex: 'imageMessage'). */
  readonly type:          string;
  readonly typeFormatted: string;
  readonly typeLower:     string;

  // Comando
  readonly isCmd:        boolean;
  readonly prefix:       string;
  readonly command:      string;
  readonly upperCommand: string;
  readonly autoSticker:  boolean;
  readonly args:         MessageArgs;
  readonly suggestCmd:   string;
  readonly alias:        readonly string[];

  // Menções
  /** Equivalente a `mentionedJidList`. */
  readonly mentions:      readonly string[];
  /** Equivalente a `mentionedJidListFormated`. */
  readonly mentionsNum:   readonly string[];
  readonly randomMember:  string;

  // Mídia
  readonly media:          MediaData;
  readonly decryptFormats: readonly string[];
  /** Objeto criptografado original. */
  readonly encryptMedia:   unknown;
  /** Objeto normalizado do inner message. */
  readonly recMessage:     unknown;

  // Quoted
  readonly quoted: QuotedData;
  /** Objeto `reply` para `sendMessage`. */
  readonly reply:  { readonly quoted: unknown };

  // Sticker
  readonly stickerConfig: {
    readonly author:     string;
    readonly pack:       string;
    readonly quality:    number;
    readonly background: string;
    readonly id:         string;
    readonly categories: readonly string[] | undefined;
  };

  // Permissões
  readonly perms: MessagePermissions;

  // Segurança
  readonly security: SecurityFields;

  // Poll
  readonly pollName?:    string | undefined;
  readonly pollOptions?: readonly string[] | undefined;

  // Raw / Meta
  /** Mensagem bruta do Baileys (proto.IWebMessageInfo). */
  readonly rawMessage:  unknown;
  /** Dados extras injetados por plugins downstream (PermissionsPlugin, etc.). */
  readonly meta:        Readonly<Record<string, unknown>>;
}

export interface MessageContextOptions {
  /** JIDs dos owners configurados. */
  ownerJids:      readonly string[];
  /** JID do bot com sufixo @s.whatsapp.net. */
  botJid:         string;
  /** Prefixos de comando globais (ex: ['/', '!']). */
  prefixes:       readonly string[];
  /** Nome do bot para detecção de menção (ex: 'Iris'). */
  botName:        string;
  /** Tamanho máximo para descriptografia (KB). */
  maxDecryptKb:   number;
  /** Lista de todos os comandos conhecidos. */
  commandList:    readonly string[];
  /** true = processar mensagens do próprio bot. */
  botCommands:    boolean;
  /** true = sanitizar nomes para SQLite. */
  fixEscape:      boolean;
  /** Metadata do grupo pré-carregada (via cachedGroupMetadata). */
  groupMetadata?: GroupMetadata | undefined;
  /** Lista de JIDs bloqueados pré-carregada. */
  blocklist?:     readonly string[];
  /** Autor do sticker (suporta placeholders DONTEDITUSER, DONTEDITBY, etc.). */
  stickerAuthor:  string;
  /** Nome do pack do sticker. */
  stickerPack:    string;
  /** Chave secreta do owner (qualquer mensagem com ela concede acesso owner). */
  secretKey?:     string;
  /** Mapa de aliases: comando → lista de aliases. */
  aliasMap?:      Readonly<Record<string, readonly string[]>>;
  /** Prefixos do grupo (sobrepõem os globais). */
  groupPrefixes?: readonly string[];
  /** true = qualquer mídia compatível vira sticker automaticamente. */
  autoSticker?:   boolean;
}

function removeAccents(str: string): string {
  return str.normalize('NFD').replace(RE_DIACRITICS, '');
}

function stripJid(jid: string): string {
  return jid.replace(RE_JID_STRIP, '');
}

/** Busca recursiva de valor em objeto aninhado dado um conjunto de chaves. */
function findkey(
  obj: unknown,
  keys: ReadonlySet<string> | readonly string[],
  types: readonly string[],
  exclude: readonly string[] = [],
): unknown {
  if (obj === null || typeof obj !== 'object') return undefined;

  const keySet     = keys instanceof Set ? keys : new Set(keys);
  const excludeSet = new Set(exclude);

  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (excludeSet.has(k)) continue;
    if (keySet.has(k) && types.includes(typeof v)) return v;
    const nested = findkey(v, keySet, types, exclude);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

/** Detecta a plataforma do dispositivo via análise do ID da mensagem. */
/** Detecta plataforma via análise do ID da mensagem. */
function detectPlatform(msgId: string): DevicePlatform {
  if (msgId === "") return 'unknown';
  if (/^3A.{18}$/.test(msgId))       return 'ios';
  if (/^3E.{20}$/.test(msgId))       return 'web';
  if (/^(.{21}|.{32})$/.test(msgId)) return 'android';
  if (/^(3F|.{18}$)/.test(msgId))    return 'desktop';
  return 'unknown';
}

/** Navega pelo `proto.IMessage` até encontrar o objeto de mensagem real. */
function resolveInnerMessage(raw: unknown): unknown {
  let current = raw;
  for (let pass = 0; pass < 4; pass++) {
    const found = findkey(
      current, MESSAGE_TYPES,
      ['object', 'string'],
      ['contextInfo', 'quotedMessage'],
    );
    if (found === undefined) break;
    current = found;
  }
  return current;
}

/** Extrai o body textual tentando múltiplas chaves em cascata. */
function extractBody(inner: unknown, outer: unknown, raw: unknown): string {
  for (const src of [inner, outer, raw]) {
    const v = findkey(src, BODY_KEYS, ['string', 'number'], ['contextInfo', 'quotedMessage']);
    if (v != null && v !== '') return stringify(v);
  }
  return '';
}

/** Resolve todos os flags de tipo de mídia e a `sendingKey`. */
function resolveMediaType(typeLower: string, mimetype: string): {
  isImage: boolean; isVideo: boolean; isAudio: boolean;
  isDocument: boolean; isSticker: boolean;
  isLocation: boolean; isLiveLocation: boolean;
  isContact: boolean; isContactArray: boolean;
  isReaction: boolean; isGif: boolean;
  sendingKey: string;
} {
  const mime         = mimetype.toLowerCase();
  // gifPlayback: detectado pelo tipo 'video' + presença de gifPlayback=true no objeto
  // A verificação real de gifPlayback acontece no body da mensagem, não aqui
  const isGif        = typeLower === 'gif' || (typeLower === 'video' && mime.includes('gif'));
  const isVideo      = !isGif && (typeLower === 'video' || VIDEO_MIMES.has(mime));
  const isImage      = typeLower === 'image' || IMAGE_MIMES.has(mime);
  const isAudio      = typeLower === 'audio' || typeLower === 'ptt' || mime.includes('audio');
  const isSticker    = typeLower === 'sticker';
  const isLiveLocation = typeLower === 'livelocation';
  const isLocation   = typeLower === 'location' || isLiveLocation;
  const isContact    = typeLower === 'contact' || mime.includes('contact');
  const isContactArray = typeLower === 'contactsarray';
  const isReaction   = typeLower === 'reaction';
  const isDocument   = (
    typeLower === 'document' ||
    typeLower === 'documentwithcaption' ||
    mime.includes('application') ||
    mime.includes('document') ||
    mime.includes('text')
  );

  // Prioridade de sendingKey
  let sendingKey = typeLower;
  if (isContact || isContactArray)  sendingKey = 'contact';
  else if (isLiveLocation)          sendingKey = 'location';
  else if (isDocument)              sendingKey = 'document';
  else if (isGif)                   sendingKey = 'gif';
  else if (isVideo)                 sendingKey = 'video';
  else if (isImage)                 sendingKey = 'image';
  else if (isAudio)                 sendingKey = 'audio';
  else if (typeLower === 'conversation') sendingKey = 'text';

  return {
    isImage, isVideo, isAudio, isDocument, isSticker,
    isLocation, isLiveLocation, isContact, isContactArray,
    isReaction, isGif, sendingKey,
  };
}

/** Constrói a lista de menções consolidada. */
function buildMentions(
  inner: unknown,
  senderJid: string,
  quotedParticipant: string | undefined,
): { mentions: string[]; mentionsNum: string[] } {
  const found   = findkey(inner, ['mentionedJid'], ['object', 'array'], []);
  const rawList = Array.isArray(found) ? [...found as string[]] : [];

  if (quotedParticipant != null) rawList.push(quotedParticipant);
  rawList.push(senderJid);

  const filtered = [...new Set(
    rawList.filter((j) => j.includes('@s.whatsapp.net') || j.includes('@lid')),
  )];
  const nums = [...new Set(
    filtered.map(stripJid).filter((n) => RE_HAS_DIGITS.test(n)),
  )];

  return { mentions: filtered, mentionsNum: nums };
}

/** Extrai os 8 campos de segurança em um único loop. */
function extractSecurityFields(inner: unknown): SecurityFields {
  const EXCLUDE = ['contextInfo', 'quotedMessage'] as const;
  const pick = (key: string): string =>
    stringify(findkey(inner, [key], ['string'], EXCLUDE) ?? '');

  return {
    content:      pick('content'),
    caption:      pick('caption'),
    comment:      pick('comment'),
    filename:     pick('filename'),
    matchedText:  pick('matchedText'),
    text:         pick('text'),
    descriptionT: pick('description'),
    titleT:       pick('title'),
  };
}

/** Garante que o inner message seja sempre um objeto com `fileLength`. */
function normalizeRecMessage(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) {
    return { content: raw, fileLength: { low: 1000, high: 0, unsigned: false } };
  }
  const obj = raw as Record<string, unknown>;
  const fl  = obj['fileLength'];
  // fileLength pode ser string (Long proto) ou number - normalizar para objeto
  if (typeof fl === 'string' || typeof fl === 'number') {
    obj['fileLength'] = { low: Number(fl), high: 0, unsigned: false };
  }
  obj['fileLength'] ??= { low: 1000, high: 0, unsigned: false };
  return obj;
}

const DEDUP_LIMIT = 500;
const seenIds     = new Set<string>();

/** O(1) - verifica e registra. */
function isDuplicate(id: string): boolean {
  if (seenIds.has(id)) return true;
  if (seenIds.size >= DEDUP_LIMIT) seenIds.clear();
  seenIds.add(id);
  return false;
}

/**
 * Constrói um `MessageContext` a partir de uma mensagem bruta do Baileys (`proto.IWebMessageInfo`)
 * recebida no evento `messages.upsert`.
 */
export async function buildMessageContext(
  rawMessage: unknown,
  opts: MessageContextOptions,
  mediaDownloader?: (msg: unknown) => Promise<Buffer>,
  quotedDownloader?: (msgObj: unknown, type: string) => Promise<Buffer>,
): Promise<MessageContext | null> {
  const raw = rawMessage as Record<string, unknown>;

  // Estágio 1A: Validação da estrutura Baileys
  // proto.IWebMessageInfo deve ter `key` e `message`
  const key = raw['key'] as Record<string, unknown> | undefined;
  if (key == null || !Boolean(raw['message'])) return null;

  const msgId  = (key['id'] as string | undefined) ?? `${Date.now()}`;
  const fromMe = Boolean(key['fromMe']);

  if (fromMe && !opts.botCommands) return null;
  if (isDuplicate(msgId)) return null;

  // Estágio 1B: Normalização de wrappers Baileys
  // Baileys pode envolver mensagens em: ephemeralMessage, viewOnceMessage,
  // viewOnceMessageV2. Desembrulha para chegar ao tipo real.
  // Fonte: docs/socket/handling-messages.md + MessageTypes/viewOnceMessageV2.json
  let msgObj = raw['message'] as Record<string, unknown>;
  // rawType capturado ANTES do unwrap - garante que retornamos o tipo real da mensagem,
  // não um campo interno do wrapper (ex: 'fileLength', 'mimetype', etc.)
  const originalMsgKeys = Object.keys(msgObj);
  const topKeys = originalMsgKeys;

  if (
    topKeys.includes('ephemeralMessage') ||
    topKeys.some((k) => k.startsWith('viewOnce'))
  ) {
    msgObj = (
      (msgObj['ephemeralMessage'] as Record<string, unknown> | undefined)?.['message'] ??
      (msgObj['viewOnceMessageV2'] as Record<string, unknown> | undefined)?.['message'] ??
      (msgObj['viewOnceMessage']  as Record<string, unknown> | undefined)?.['message'] ??
      msgObj['viewOnceMessageV2'] ??
      msgObj['ephemeralMessage'] ??
      msgObj
    ) as Record<string, unknown>;
  }

  // Estágio 1C: Inner message (até 4 passes)
  let innerRaw = resolveInnerMessage(msgObj);
  try {
    innerRaw = normalizeRecMessage(innerRaw);
  } catch {
    // Estrutura corrompida (futureProofMessage) - ignorar
    return null;
  }

  const inner = innerRaw as Record<string, unknown>;

  // Estágio 1D: Tipo, mídia, sender, chat
  const rawType       = originalMsgKeys[0] ?? 'conversation';
  const typeFormatted = rawType.replace('Message', '');
  const typeLower     = typeFormatted.toLowerCase();
  const mimetype      = (inner['mimetype'] as string | undefined) ?? '';

  // gifPlayback vem do objeto original, não do inner.
  const originalMsg = msgObj[rawType] as Record<string, unknown> | undefined;
  const gifPlayback = Boolean(originalMsg?.['gifPlayback']);

  const mediaTypeData  = resolveMediaType(
    gifPlayback ? 'gif' : typeLower,
    mimetype,
  );
  const isMedia    = Boolean(inner['mimetype']);
  const isViewOnce = Boolean(
    msgObj['viewOnceMessageV2'] ??
    msgObj['viewOnceMessage']  ??
    inner['viewOnce'],
  );
  const isAnimated = inner['isAnimated'] === true;

  // Sender - fonte: key.participant (grupos) ou key.remoteJid (privado)
  // Documentado: groups → participant contém o JID do remetente real
  const chatId    = (key['remoteJid'] as string | undefined) ?? '';
  const senderJid = ((key['participant'] ?? key['participantLid'] ?? key['remoteJid']) ?? '') as string;
  const isLid     = senderJid.includes('@lid');
  const senderNum = stripJid(senderJid);
  const isGroup   = chatId.endsWith('@g.us');
  const isBot     = fromMe || opts.botJid === senderJid;

  const rawPushname    = (raw['pushName'] as string | undefined) ?? senderNum;
  const originalPushname = rawPushname !== '' ? rawPushname : 'Censored by Government';
  const pushname       = opts.fixEscape
    ? originalPushname.replace(RE_SPECIAL_CHARS, '')
    : originalPushname;

  // Timestamps - messageTimestamp do Baileys é UNIX em SEGUNDOS
  const now         = Date.now();
  const readDate    = now / 1_000;
  const msgTsSec    = (raw['messageTimestamp'] as number | undefined) ?? 0;
  const procTime    = Math.max(0, readDate - msgTsSec);
  const pingTime    = `${procTime.toFixed(3)}s`;
  const debugExec   = Math.max(0, now / 1_000 - readDate);
  const time        = new Date(msgTsSec * 1_000).toLocaleString();
  const dateOfDay   = new Date().getHours();

  // Estágio 1E: Body e detecção de isCmd
  let rawBody = extractBody(inner, msgObj, raw);

  // Stickers e mídias sem legenda não têm body textual.
  if (typeLower === 'sticker' || (isMedia && !Boolean(inner['caption']))) rawBody = '';

  // Preserva o body do comando quando há quoted (evita sobrescrever com o quoted)
  const parts   = rawBody.trim().split(RE_SPACES).filter(Boolean);
  const emojis  = [...(rawBody.match(RE_EMOJI) ?? [])];
  const urlData = [...(rawBody.match(RE_URL) ?? [])];
  const isInvite = RE_INVITE.test(rawBody);

  // Prefixos do grupo sobrepõem os globais
  const validPrefixes = (opts.groupPrefixes?.length != null ? opts.groupPrefixes : opts.prefixes);
  const matchedPrefix = validPrefixes.find((p) => rawBody.startsWith(p));

  // autoSticker: qualquer mídia compatível vira sticker
  const autoStickerEnabled = opts.autoSticker != null && (mediaTypeData.isImage || mediaTypeData.isVideo);

  let isCmd   = Boolean(matchedPrefix);
  let prefix  = matchedPrefix ?? opts.prefixes[0] ?? '/';
  let command = '';
  let cmdArgs = parts.slice(1);

  if (matchedPrefix != null) {
    command = removeAccents(parts[0]?.slice(matchedPrefix.length).toLowerCase() ?? '');
  }

  // A menção ao bot precisa ser detectada antes do download, senão a mídia não é baixada.
  const botNameNorm = removeAccents(opts.botName.toLowerCase());
  const botNumClean = stripJid(opts.botJid);
  const firstWordN  = removeAccents((parts[0] ?? '').toLowerCase());

  const isBotMention = (
    parts.length >= 2 &&
    (
      firstWordN === botNameNorm ||
      firstWordN.startsWith(botNameNorm) ||
      firstWordN === `@${botNumClean}` ||
      firstWordN.startsWith(`@${botNameNorm}`)
    )
  );

  let botMentionProcessed = false;

  if (isBotMention) {
    isCmd   = true;
    prefix  = '';
    command = removeAccents((parts[1] ?? 'gpt').toLowerCase());
    cmdArgs = parts.slice(2);

    // Redireciona para chatbot se o comando não é reconhecido
    const cmdSet = new Set(opts.commandList);
    if (!cmdSet.has(command)) command = 'gpt';

    // BETA: detecta comando embutido nos argumentos
    const aliasValues = opts.aliasMap ?? {};
    const embedded    = cmdArgs
      .map((w) => removeAccents(w.toLowerCase()))
      .find((w) => Object.values(aliasValues).some((arr) => arr.includes(w)));
    if (embedded != null) command = embedded;

    // Remove menção e comando do body
    rawBody = rawBody
      .replace(new RegExp(opts.botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '')
      .replace(new RegExp(command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '')
      .replace(`@${botNumClean}`, '')
      .trim();

    botMentionProcessed = true;
  }

  // autoSticker substitui o comando pelo sticker
  const autoSticker = autoStickerEnabled;
  if (autoSticker && !isCmd) {
    isCmd   = true;
    command = 'sticker';
    cmdArgs = [];
  }

  // Extrai comando quando não foi via menção (padrão de prefixo)
  if (!botMentionProcessed && !autoSticker && matchedPrefix != null) {
    command = removeAccents((parts[0] ?? '').slice(matchedPrefix.length).toLowerCase());
    cmdArgs = parts.slice(1);
  }

  // Estágio 2: Download de mídia (apenas isCmd=true)

  const fileLen    = inner['fileLength'] as Record<string, unknown> | undefined;
  const fileSizeKb = (Number(fileLen?.['low'] ?? fileLen?.['high'] ?? 1000)) / 1024;
  const canDecrypt = (
    isCmd &&
    DECRYPT_TYPES.has(mediaTypeData.sendingKey) &&
    fileSizeKb <= opts.maxDecryptKb
  );

  let decryptedBuffer: Buffer | undefined;
  if (canDecrypt && mediaDownloader != null) {
    try {
      decryptedBuffer = await mediaDownloader(rawMessage);
    } catch { /* best-effort - mídia expirada ou indisponível */ }
  }

  // Mensagem citada (quoted)
  // Fonte Baileys: contextInfo.quotedMessage dentro de qualquer mensagem
  // com contextInfo. Veja MessageTypes/extendedTextMessage.json e viewOnceMessageV2.json
  const contextInfo       = findkey(inner, ['contextInfo'], ['object'], []) as Record<string, unknown> | undefined;
  const quotedRaw         = contextInfo?.['quotedMessage'] as Record<string, unknown> | undefined;
  const quotedType        = quotedRaw != null ? (Object.keys(quotedRaw)[0] ?? 'conversation') : 'conversation';
  const quotedFormatted   = quotedType.replace('Message', '');
  const quotedTypeLower   = quotedFormatted.toLowerCase();
  const quotedInner       = quotedRaw?.[quotedType] as Record<string, unknown> | undefined;
  // A presença de `quotedMessage` é o único sinal confiável de citação.
  const isQuoted           = quotedRaw != null;
  const quotedParticipant = contextInfo?.['participant'] as string | undefined;

  // ViewOnce da msg citada (aninhamento adicional)
  const quotedViewOnceInner = quotedInner?.['message'];
  let quotedEffective: Record<string, unknown> | undefined = quotedInner;
  if (
    quotedViewOnceInner != null &&
    typeof quotedViewOnceInner === 'object' &&
    !Array.isArray(quotedViewOnceInner)
  ) {
    const innerAsRec = quotedViewOnceInner as Record<string, unknown>;
    const firstKey = Object.keys(innerAsRec)[0];
    if (firstKey !== undefined) {
      quotedEffective = innerAsRec[firstKey] as Record<string, unknown> | undefined;
    }
  }

  // Download da mídia citada
  let quotedBuffer: Buffer | undefined;
  if (isCmd && quotedEffective != null && DECRYPT_TYPES.has(quotedTypeLower) && quotedDownloader != null) {
    const qfl  = quotedEffective['fileLength'] as Record<string, unknown> | undefined;
    const qKb  = Number(qfl?.['low'] ?? qfl?.['high'] ?? 1000) / 1024;
    if (qKb <= opts.maxDecryptKb) {
      try {
        quotedBuffer = await quotedDownloader(quotedEffective, quotedTypeLower);
      } catch { /* best-effort */ }
    }
  }

  // encryptMedia e flags de mídia - atualiza quando há mídia citada (sem mídia na msg principal)
  let encryptMedia:   unknown = inner;
  let finalIsMedia            = isMedia;
  let finalMimetype           = mimetype;
  let finalIsVideo            = mediaTypeData.isVideo;
  let finalIsImage            = mediaTypeData.isImage;
  let finalCanSticker         = mediaTypeData.isImage || mediaTypeData.isVideo;

  if (isCmd && quotedEffective?.['mimetype'] != null && !isMedia) {
    const qMime     = stringify(quotedEffective['mimetype']);
    finalIsMedia    = true;
    finalMimetype   = qMime;
    finalIsVideo    = VIDEO_MIMES.has(qMime);
    finalIsImage    = IMAGE_MIMES.has(qMime);
    finalCanSticker = finalIsImage || finalIsVideo;
    encryptMedia    = quotedEffective;
  }

  const quotedData: QuotedData = {
    isQuoted,
    quotedMessage:      quotedEffective,
    quotedType,
    quotedTypeFormatted: quotedFormatted,
    quotedTypeLower,
    isQuotedMedia:      Boolean(quotedEffective?.['mimetype']),
    isQuotedSticker:    quotedTypeLower === 'sticker',
    isQuotedViewOnce:   Boolean(contextInfo?.['isViewOnce'] ?? quotedInner?.['viewOnce']),
    isQuotedAnimated:   Boolean(quotedEffective?.['isAnimated']),
    quotedBaseMsg:      quotedRaw,
    quotedBuffer,
    quotedParticipant,
    quotedStanzaId: contextInfo?.['stanzaId'] as string | undefined,
  };

  // Dados de grupo
  // Fonte Baileys: sock.groupMetadata(jid) - ver GroupMetadata.json
  // participants[].admin = 'admin' | 'superadmin' | null
  const groupMeta    = opts.groupMetadata;
  const participants = (groupMeta?.participants ?? []);

  const membersJid   = participants.map((p) => p.id);
  const adminsJid    = participants.filter((p) => p.admin != null).map((p) => p.id);
  const creatorJid   = participants.find((p) => p.admin === 'superadmin')?.id;

  const originalName = groupMeta?.subject ?? '';
  const groupName    = opts.fixEscape
    ? originalName.replace(RE_SPECIAL_CHARS, '')
    : originalName;

  const groupData: GroupData = {
    isGroup,
    isGroupMsg:       isGroup,
    groupId:          isGroup ? chatId : '',
    groupName,
    originalName,
    membersJid,
    membersFormatted: membersJid.map(stripJid),
    adminsJid,
    adminsFormatted:  adminsJid.map(stripJid),
    creatorJid,
  };

  // Menções
  const { mentions, mentionsNum } = buildMentions(inner, senderJid, quotedParticipant);

  // Permissões
  const hasSecretKey   = opts.secretKey != null && rawBody.includes(opts.secretKey);
  const isOwner        = opts.ownerJids.includes(senderJid) || isBot || hasSecretKey;
  const isGroupAdmin   = adminsJid.includes(senderJid);
  const isBotAdmin     = adminsJid.includes(opts.botJid);
  const isGroupCreator = creatorJid === senderJid;
  const isBlocked      = (opts.blocklist ?? []).includes(senderJid);
  const isAllowed      = isOwner || isGroupAdmin;

  const perms: MessagePermissions = {
    isOwner,
    isGroupAdmin,
    isBotAdmin,
    isGroupCreator,
    isVip:       false,   // preenchido pelo PermissionsPlugin
    isModerator: isGroupAdmin || isOwner,
    isBanned:    false,   // preenchido pelo PermissionsPlugin
    isBlocked,
    isAllowed,
  };

  // Argumentos finais
  const argl = cmdArgs.map((a) => a.toLowerCase());
  const argc = cmdArgs.map((a) => a.toUpperCase());

  let bodyWithoutCmd = rawBody;
  if (isCmd && !botMentionProcessed && !autoSticker && matchedPrefix != null) {
    const removeRe = new RegExp(`^${command}`, 'gi');
    bodyWithoutCmd = rawBody.slice(prefix.length).replace(removeRe, '').trim();
  }

  const cmdArgsData: MessageArgs = {
    body:     bodyWithoutCmd,
    rawBody,
    parts:    parts,
    args:     cmdArgs,
    argl,
    argc,
    arg:      cmdArgs.join(' '),
    arks:     argl.join(' '),
    arqc:     argc.join(' '),
    emojis,
    urlData,
    isInvite,
    oldbody:  stringify((raw['message'] as Record<string, unknown>)['conversation'] ?? ''),
  };

  // Campos de segurança
  const security = extractSecurityFields(inner);

  // Sticker config
  const chatName = isGroup ? groupName : pushname;
  let stickerAuthor = opts.stickerAuthor;
  if (stickerAuthor.includes('DONTEDITUSER')) {
    stickerAuthor = removeAccents(stickerAuthor
      .replace(/DONTEDITFROM/g,   chatName)
      .replace(/DONTEDITUSER/g,   pushname)
      .replace(/DONTEDITBY/g,     opts.botName)
      .replace(/DONTEDITMADEAS/g, new Date().toLocaleString()));
  }

  const stickerConfig = {
    author:     stickerAuthor,
    pack:       orElse(removeAccents(opts.stickerPack), '🔰 Íris'),
    quality:    100,
    background: 'transparent',
    id:         opts.botName,
    categories: emojis.length > 0 ? (emojis as readonly string[]) : undefined,
  } as const;

  // Poll
  // Poll: detecta V1 até V5 (WAMessageType tem todas as variantes)
  const rawMsgForPoll = raw['message'] as Record<string, unknown>;
  const pollMsg = (
    rawMsgForPoll['pollCreationMessage']   ??
    rawMsgForPoll['pollCreationMessageV2'] ??
    rawMsgForPoll['pollCreationMessageV3'] ??
    rawMsgForPoll['pollCreationMessageV5']
  ) as Record<string, unknown> | undefined;
  const pollName    = pollMsg?.['name'] as string | undefined;
  const pollOptions = (pollMsg?.['options'] as Array<Record<string, unknown>> | undefined)
    ?.map((o) => (o['optionName'] ?? o['name'] ?? '') as string)
    .filter(Boolean);

  // Misc
  const platform     = detectPlatform(msgId);
  const side         = Math.ceil(Math.random() * 2);
  const lvpc         = Math.ceil(Math.random() * 100);
  const suggestCmd   = opts.commandList[Math.floor(Math.random() * opts.commandList.length)] ?? 'ping';
  const upperCommand = command.charAt(0).toUpperCase() + command.slice(1);
  const alias        = opts.aliasMap?.[command] ?? [];
  const randomMember = membersJid.length > 0
    ? (membersJid[Math.floor(Math.random() * membersJid.length)] ?? senderJid)
    : senderJid;

  const typeChat: 'groups' | 'private' = isGroup ? 'groups' : 'private';
  const typeId    = stripJid(isGroup ? chatId : senderJid);
  const typeName  = isGroup ? chatName : pushname;

  // status@broadcast usa senderJid como chatId.
  const resolvedChatId = chatId === 'status@broadcast' ? senderJid : chatId;

  const messageKey: MessageKey = {
    remoteJid:   resolvedChatId,
    id:          msgId,
    fromMe,
    participant: isGroup ? senderJid : undefined,
  };

  // reply: formato esperado pelo Baileys sendMessage como 3º argumento
  const reply = { quoted: rawMessage };

  // MediaData final - pode ter sido atualizado pela mídia citada
  const mediaData: MediaData = {
    isMedia:        finalIsMedia,
    mimetype:       finalMimetype,
    isAnimated,
    isGif:          mediaTypeData.isGif,
    isImage:        finalIsImage,
    isVideo:        finalIsVideo,
    isAudio:        mediaTypeData.isAudio,
    isDocument:     mediaTypeData.isDocument,
    isSticker:      mediaTypeData.isSticker,
    isLocation:     mediaTypeData.isLocation,
    isLiveLocation: mediaTypeData.isLiveLocation,
    isContact:      mediaTypeData.isContact,
    isContactArray: mediaTypeData.isContactArray,
    isReaction:     mediaTypeData.isReaction,
    isViewOnce,
    canSticker:     finalCanSticker,
    sendingKey:     mediaTypeData.sendingKey,
    typeDecrypt:    mediaTypeData.sendingKey,
    decryptedBuffer,
  };

  // Montagem final - Object.freeze para imutabilidade
  return Object.freeze({
    messageId:     msgId,
    messageKey,
    id:            msgId,
    timestamp:     msgTsSec * 1_000,
    procTime,
    pingTime,
    debugExec,
    readDate,
    actualMoment:  now,
    time,
    dateOfDay,
    platform,
    side,
    lvpc,

    senderJid,
    senderNum,
    pushname,
    originalPushname,
    isBot,
    isLid,

    chatId:    resolvedChatId,
    chatName:  isGroup ? chatName : 'PV',
    typeName,
    typeId,
    typeChat,
    group:     groupData,

    type:          rawType,
    typeFormatted,
    typeLower,

    isCmd,
    prefix,
    command,
    upperCommand,
    autoSticker,
    args:          cmdArgsData,
    suggestCmd,
    alias,

    mentions,
    mentionsNum,
    randomMember,

    media:          mediaData,
    decryptFormats: DECRYPT_FORMATS,
    encryptMedia,
    recMessage:     inner,

    quoted:         quotedData,
    reply,

    stickerConfig,
    perms,
    security,
    pollName,
    pollOptions,
    rawMessage,
    meta:           Object.freeze({}) as Readonly<Record<string, unknown>>,
  }) satisfies MessageContext;
}

/** Adiciona dados ao `meta` de um `MessageContext` existente. */
export function withMeta(
  ctx: MessageContext,
  meta: Record<string, unknown>,
): MessageContext {
  return { ...ctx, meta: Object.freeze({ ...ctx.meta, ...meta }) };
}

/** Atualiza permissões no contexto imutavelmente. */
export function withPerms(
  ctx: MessageContext,
  perms: Partial<MessagePermissions>,
): MessageContext {
  return { ...ctx, perms: Object.freeze({ ...ctx.perms, ...perms }) };
}