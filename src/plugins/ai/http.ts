// Chamadas HTTP dos provedores de IA: timeout, erros sem vazar chaves e leitura segura.

import { ProviderError } from './types.js';

/** Esconde trechos que parecem chaves de API em mensagens de erro e logs. */
export function redact(text: string): string {
  return text.replace(/[A-Za-z0-9_-]{24,}/g, '***');
}

export interface HttpInit extends RequestInit {
  readonly timeoutMs?: number;
}

export async function http(provider: string, url: string, init: HttpInit = {}): Promise<Response> {
  const { timeoutMs = 60_000, ...rest } = init;
  try {
    return await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const timeout = err instanceof Error && err.name === 'TimeoutError';
    throw new ProviderError(`${provider}: ${timeout ? 'tempo esgotado' : 'sem conexão'}`, true);
  }
}

export async function expectOk(provider: string, res: Response): Promise<Response> {
  if (res.ok) return res;
  const body = redact((await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200));
  throw new ProviderError(`${provider}: HTTP ${String(res.status)} ${body}`.trim(), res.status === 429 || res.status >= 500, res.status);
}

export async function readJson<T>(provider: string, res: Response): Promise<T> {
  try { return await res.json() as T; }
  catch { throw new ProviderError(`${provider}: resposta inválida`, false); }
}

export async function readBytes(provider: string, res: Response): Promise<Buffer> {
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0) throw new ProviderError(`${provider}: resposta vazia`, true);
  return bytes;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
