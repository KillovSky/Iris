/** @module types/baileys Tipos do Baileys usados pela Íris, derivados direto do pacote instalado. */

import type {
  WASocket as BaileysSocket,
  WAMessage as BaileysMessage,
  ConnectionState,
  AnyRegularMessageContent,
} from 'baileys';

/** Socket retornado por `makeWASocket`. */
export type WASocket = BaileysSocket;

/** Mensagem do WhatsApp (`proto.IWebMessageInfo`). */
export type WAMessage = BaileysMessage;

/** Payload do evento `connection.update`. */
export type WAConnectionUpdate = Partial<ConnectionState>;

/** Conteúdo aceito por `sendMessage` (sem os tipos de encaminhamento/delete). */
export type WAAnyRegularMessageContent = AnyRegularMessageContent;
