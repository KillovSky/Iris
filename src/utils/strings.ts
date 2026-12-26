// Utilitários de string da Íris.

import { createHash, randomBytes } from 'node:crypto';

/** Resultado da validação e decodificação de uma string Base64. */
export interface Base64Result {
  readonly valid:       boolean;
  /** String Base64 limpa (sem prefixo data URI). */
  readonly base64:      string;
  readonly buffer:      Buffer | null;
  /** Conteúdo decodificado como string UTF-8. */
  readonly string:      string | null;
  /** Conteúdo decodificado parseado como JSON, ou `null`. */
  readonly json:        unknown | null;
  /** MIME type extraído do prefixo data URI, ou `null`. */
  readonly mimeType:    string | null;
  /** Tamanho da string Base64 em bytes. */
  readonly size:        number;
  /** Tamanho do conteúdo decodificado em bytes. */
  readonly decodedSize: number;
}

const RE_BASE64 = /^[\s]*([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{2}==)?[\s]*$/;

/** Valida, analisa e decodifica uma string Base64. */
export function formatBase64(input: string): Base64Result {
  const empty: Base64Result = {
    valid: false, base64: input, buffer: null,
    string: null, json: null, mimeType: null,
    size: 0, decodedSize: 0,
  };

  if (typeof input !== 'string' || input.trim() === "") return empty;

  const hasPrefix = input.startsWith('data:') && input.includes('base64,');
  const [prefix, raw = input] = hasPrefix ? input.split('base64,') as [string, string] : [null, input];
  const mimeType = prefix != null ? prefix.replace(/^data:([^;]+).*/, '$1') : null;
  const clean    = raw.trim();

  if (!RE_BASE64.test(clean)) return { ...empty, base64: clean };

  try {
    const buffer      = Buffer.from(clean, 'base64');
    const string      = buffer.toString('utf8');
    let   json: unknown = null;
    try { json = JSON.parse(string); } catch { /* non-JSON content */ }

    return {
      valid: true, base64: clean, buffer,
      string, json, mimeType,
      size: clean.length,
      decodedSize: buffer.byteLength,
    };
  } catch {
    return { ...empty, base64: clean };
  }
}

/** Converte um Buffer para data URI. */
export function bufferToDataURI(buffer: Buffer, mimeType: string): string {
  return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

/** Capitaliza a primeira letra de cada palavra na string. */
export function capitalizeWords(text: string): string {
  if (text === "") return '';
  return text.replace(/(?:^|[\s\-_])(\S)/g, (match, char: string) =>
    match.replace(char, char.toUpperCase()),
  );
}

/** Capitaliza apenas a primeira letra da string. */
export function capitalizeFirst(text: string): string {
  if (text === "") return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const ALPHA_NUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Gera uma string aleatória criptograficamente segura. */
export function randomString(length = 16, charset: string = ALPHA_NUM): string {
  const bytes  = randomBytes(length);
  const result = new Array<string>(length);
  for (let i = 0; i < length; i++) {
    result[i] = charset[bytes[i]! % charset.length]!;
  }
  return result.join('');
}

/** Gera um token hexadecimal de `byteLength` bytes (string de `byteLength * 2` chars). */
export function randomHex(byteLength = 16): string {
  return randomBytes(byteLength).toString('hex');
}

/** Gera hash SHA-256 de uma string. */
export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Gera hash MD5 de uma string (não use para segurança - apenas para checksums). */
export function md5(text: string): string {
  return createHash('md5').update(text, 'utf8').digest('hex');
}

/** Resultado de `countOccurrences`. */
export interface OccurrenceResult {
  readonly count:    number;
  readonly positions: number[];
}

/** Conta ocorrências de uma substring ou padrão em uma string. */
export function countOccurrences(text: string, pattern: string | RegExp): OccurrenceResult {
  const positions: number[] = [];

  if (typeof pattern === 'string') {
    let idx = 0;
    while ((idx = text.indexOf(pattern, idx)) !== -1) {
      positions.push(idx);
      idx += pattern.length;
    }
  } else {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      positions.push(m.index);
    }
  }

  return { count: positions.length, positions };
}

/** Encontra a posição (linha e coluna) de um padrão em um texto multilinha. */
export function findPosition(text: string, pattern: string | RegExp): { line: number; column: number } | null {
  const idx = text.search(pattern);
  if (idx === -1) return null;

  const before = text.slice(0, idx);
  const line   = before.split('\n').length;
  const column = idx - before.lastIndexOf('\n');
  return { line, column };
}

/** Embaralha os caracteres de uma string usando Fisher-Yates. */
export function shuffleChars(text: string): string {
  const arr    = Array.from(text);
  const bytes  = randomBytes(arr.length);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = bytes[i]! % (i + 1);
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr.join('');
}

/** Trunca uma string para `maxLength` caracteres, adicionando `ellipsis` se truncada. */
export function truncate(text: string, maxLength: number, ellipsis = '…'): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - ellipsis.length) + ellipsis;
}

/** Remove diacríticos (acentos) de uma string. */
export function removeDiacritics(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '');
}

/** Converte uma string para slug (URL-friendly). */
export function toSlug(text: string): string {
  return removeDiacritics(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Escapa caracteres especiais de Markdown/WhatsApp. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[_*~`\[\]()>#+\-=|{}.!\\]/g, '\\$&');
}

/** Formata bytes em string legível (KB, MB, GB…). */
export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 B';
  const k     = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i     = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(decimals)} ${sizes[i] ?? 'B'}`;
}

/** Verifica se uma string é um ID válido do WhatsApp. */
export function isValidWhatsAppId(id: string, type: 'user' | 'group' | 'any' = 'any'): boolean {
  const patterns: Record<string, RegExp> = {
    user:  /@s\.whatsapp\.net|@lid/i,
    group: /@g\.us/i,
    any:   /@s\.whatsapp\.net|@g\.us|@lid/i,
  };
  return patterns[type]?.test(id) ?? false;
}

/** Extrai o número de telefone de um JID do WhatsApp. */
export function jidToPhone(jid: string): string {
  return jid.replace(/@.*$/, '');
}

/** Preenche uma string com zeros à esquerda. */
export function zeroPad(n: number | string, width: number): string {
  return String(n).padStart(width, '0');
}
