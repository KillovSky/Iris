// Contexto simulado para testar comandos sem WhatsApp.

import type { CommandContext } from '../../src/modules/commands/contracts.js';
import { readFileSync } from 'node:fs';

const locale = JSON.parse(readFileSync(new URL('../../locales/pt-BR.json', import.meta.url), 'utf-8')) as Record<string, unknown>;

export function translate(key: string, vars: Record<string, unknown> = {}): string {
  const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale);
  const text = typeof value === 'string' ? value : key;
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, name: string) => String(vars[name] ?? ''));
}

export interface Sent {
  readonly kind: 'reply' | 'media' | 'sound' | 'react';
  readonly text?: string;
  readonly buffer?: Buffer;
  readonly options?: Record<string, unknown>;
  readonly sound?: { webp: Buffer; opus: Buffer; seconds: number };
}

export interface HarnessOptions {
  readonly args?: readonly string[];
  readonly command?: string;
  readonly media?: { buffer: Buffer; type: 'image' | 'video' | 'audio' | 'sticker'; mimetype: string };
  readonly quoted?: { buffer: Buffer; type: 'image' | 'video' | 'audio' | 'sticker'; mimetype: string };
  readonly pushName?: string;
  readonly services?: Record<string, unknown>;
}

const RAW_KEY = { image: 'imageMessage', video: 'videoMessage', audio: 'audioMessage', sticker: 'stickerMessage' } as const;

export function makeContext(options: HarnessOptions = {}): { ctx: CommandContext; sent: Sent[] } {
  const sent: Sent[] = [];
  const args = [...(options.args ?? [])];
  const quotedMessage = options.quoted != null ? {
    id: 'Q1', body: '', mediaBuffer: options.quoted.buffer, mimetype: options.quoted.mimetype,
    raw: { message: { [RAW_KEY[options.quoted.type]]: { mimetype: options.quoted.mimetype } } },
  } : undefined;

  const message = {
    id: 'M1', body: args.join(' '), args, command: options.command ?? '', prefix: '!',
    chat: { id: '5511@g.us', isGroup: true },
    sender: { id: '5511999@s.whatsapp.net', displayName: options.pushName ?? 'Ana', platform: 'whatsapp' },
    hasMedia: options.media != null, mediaType: options.media?.type, quotedMessage,
    mediaBuffer: options.media?.buffer,
    raw: options.media != null ? { message: { [RAW_KEY[options.media.type]]: { mimetype: options.media.mimetype } } } : {},
  };

  const session = {
    reply: async (_m: unknown, text: string) => { sent.push({ kind: 'reply', text }); return 'id'; },
    reactWork: async (_m: unknown, emoji: string) => { sent.push({ kind: 'react', text: emoji }); },
    sendText: async (_c: string, text: string) => { sent.push({ kind: 'reply', text }); return 'id'; },
    sendMedia: async (_c: string, buffer: Buffer, opts?: Record<string, unknown>) => { sent.push({ kind: 'media', buffer, options: opts ?? {} }); return 'id'; },
    sendSoundSticker: async (_c: string, sound: { webp: Buffer; opus: Buffer; seconds: number }) => { sent.push({ kind: 'sound', sound }); return 'id'; },
    downloadMedia: async () => null,
  };

  const services: Record<string, unknown> = { 'iris/config': { get: (k: string) => (k === 'botName' ? 'Íris' : undefined) }, ...(options.services ?? {}) };
  const ctx = {
    message, args, argl: args.map((a) => a.toLowerCase()), session,
    media: { buffer: options.media?.buffer ?? null, mimetype: options.media?.mimetype ?? '' },
    sender: { id: message.sender.id, name: options.pushName ?? 'Ana' },
    i18n: { t: translate, locale: 'pt-BR' },
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    sql: { dialogues: { getPluginDialogue: async () => null } },
    indexer: { serviceOrNull: (id: string) => services[id] ?? null, service: (id: string) => services[id] },
  } as unknown as CommandContext;
  return { ctx, sent };
}
