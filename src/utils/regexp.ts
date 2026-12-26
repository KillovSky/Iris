// Utilitários de expressões regulares e detecção de URLs/conteúdo.

/** Detecta URLs HTTP/HTTPS, www, e bare-domain com path. */
const RE_URL = /(?:https?:\/\/|www\.)\S+|(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}(?:\/\S*)?/gi;

/** Detecta endereços IP v4 públicos com porta opcional. */
const RE_IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?::\d{1,5})?\b/g;

/** Links de convite do WhatsApp. */
const RE_WA_INVITE = /(?:https?:\/\/)?chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{20,})/gi;

/** Links de grupos do WhatsApp (formato antigo e novo). */
const RE_WA_GROUP = /(?:https?:\/\/)?(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=|wa\.link\/)(\S+)/gi;

/** Detecta menções @número no texto de mensagem. */
const RE_MENTION = /@(\d{5,15})/g;

/** Resultado da análise de URL em um texto. */
export interface UrlAnalysis {
  /** Se o texto contém ao menos uma URL. */
  readonly isURL:       boolean;
  /** Todas as URLs encontradas. */
  readonly urls:        string[];
  /** Se contém endereços IP. */
  readonly hasIP:       boolean;
  /** Endereços IP encontrados. */
  readonly ips:         string[];
  /** Links de convite do WhatsApp encontrados. */
  readonly waInvites:   string[];
  /** Links de grupo do WhatsApp encontrados. */
  readonly waGroups:    string[];
}

/** Analisa um texto e extrai todas as URLs, IPs e links WhatsApp. */
export function analyzeUrls(text: string): UrlAnalysis {
  const urls      = Array.from(new Set(text.match(RE_URL)      ?? []));
  const ips       = Array.from(new Set(text.match(RE_IPV4)     ?? []));
  const waInvites = Array.from(new Set(text.match(RE_WA_INVITE)?? []));
  const waGroups  = Array.from(new Set(text.match(RE_WA_GROUP) ?? []));

  return {
    isURL:     urls.length > 0 || ips.length > 0,
    hasIP:     ips.length > 0,
    urls, ips, waInvites, waGroups,
  };
}

/** Verifica se um texto contém ao menos uma URL. */
export function containsUrl(text: string): boolean {
  return RE_URL.test(text) || RE_IPV4.test(text);
}

/** Verifica se um texto contém um link de convite do WhatsApp. */
export function containsWaInvite(text: string): boolean {
  RE_WA_INVITE.lastIndex = 0;
  return RE_WA_INVITE.test(text);
}

/** Extrai o código de convite de um link WhatsApp. */
export function extractInviteCode(text: string): string | null {
  RE_WA_INVITE.lastIndex = 0;
  const m = RE_WA_INVITE.exec(text);
  return m?.[1] ?? null;
}

/** Cria uma RegExp a partir de uma string ou RegExp. */
export function createRegExp(input: string | RegExp, flagsOverride?: string): RegExp | null {
  try {
    if (input instanceof RegExp) {
      if (flagsOverride !== undefined) return new RegExp(input.source, flagsOverride);
      return input;
    }

    const literalMatch = input.match(/^\/(.+)\/([gimsuy]*)$/);
    if (literalMatch != null) {
      const [, source, flags] = literalMatch;
      return new RegExp(source!, flagsOverride ?? flags!);
    }

    return new RegExp(input, flagsOverride);
  } catch {
    return null;
  }
}

/** Escapa todos os caracteres especiais de RegExp em uma string. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Verifica se uma string é um caminho de diretório/arquivo válido (não é URL). */
export function isPath(text: string): boolean {
  return /^(?:\/|\.\.?\/|[a-zA-Z]:\\|\\\\)/.test(text);
}

/** Verifica se uma string é um JSON válido. */
export function isValidJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Verifica se uma string é um endereço de e-mail válido. */
export function isEmail(text: string): boolean {
  return /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(text);
}

/** Verifica se uma string é um número de telefone (E.164 ou formatos comuns). */
export function isPhoneNumber(text: string): boolean {
  return /^\+?[1-9]\d{6,14}$/.test(text.replace(/[\s\-().]/g, ''));
}

/** Extrai menções @número de um texto de mensagem. */
export function extractMentions(text: string): string[] {
  const results: string[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(RE_MENTION.source, RE_MENTION.flags);
  while ((m = re.exec(text)) !== null) {
    if (m[1] != null) results.push(m[1]);
  }
  return results;
}

/** Remove todas as URLs de um texto. */
export function stripUrls(text: string): string {
  return text.replace(new RegExp(RE_URL.source, 'gi'), '').replace(/\s+/g, ' ').trim();
}

/** Verifica se um texto é apenas números. */
export function isNumericString(text: string): boolean {
  return /^[0-9]+$/.test(text);
}

/** Verifica se uma string parece ser um JID do WhatsApp. */
export function isJid(text: string): boolean {
  return /@s\.whatsapp\.net$|@g\.us$|@lid$/.test(text);
}
