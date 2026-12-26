import type { IncomingMessage } from 'node:http';

export interface LegacySendRequest {
  readonly username?: string;
  readonly password?: string;
  readonly chatId?: string;
  readonly message?: unknown;
  readonly quoted?: unknown;
  readonly code?: string;
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function parseJsonBody<T = unknown>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function readHeader(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  if (Array.isArray(v)) return v[0];
  return v;
}

export function isLegacyChatId(chatId: string | undefined): chatId is string {
  if (chatId == null) return false;
  return chatId.endsWith('@g.us') || chatId.endsWith('@s.whatsapp.net') || chatId.endsWith('@lid');
}
