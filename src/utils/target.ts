// Resolução de usuário-alvo para comandos que precisam de uma marcação.

import type { CommandContext } from '../modules/commands/contracts.js';
import { normalizeJid } from './jid.js';

export interface TargetInfo {
  /** JID completo do alvo (ex: 5511999998888@s.whatsapp.net) */
  readonly jid:    string;
  /** Número limpo sem sufixo (ex: 5511999998888) */
  readonly number: string;
  /** De onde veio a resolução */
  readonly origin: 'flag-me' | 'mention' | 'quoted-author' | 'arg-jid' | 'arg-number' | 'self';
  /** true se o alvo é o próprio remetente */
  readonly isSelf: boolean;
}

const JID_SUFFIX_RE = /@.+$/;

/** Converte número, JID parcial ou LID em JID completo (sempre normalizado, sem sufixo de device). */
function toUserJid(raw: string): string {
  const trimmed = raw.trim();
  // Já é JID completo (inclui @) - normaliza para remover ":N" (device) e "_N" (agente)
  if (trimmed.includes('@')) return normalizeJid(trimmed);
  // Apenas os dígitos
  const digits = trimmed.replace(/\D/g, '');
  return `${digits}@s.whatsapp.net`;
}

function jidToNumber(jid: string): string {
  // Remove sufixo e device suffix (:12)
  return jid.replace(JID_SUFFIX_RE, '').split(':')[0] ?? jid;
}

/** Verifica se uma string é um argumento resolvível como alvo. */
function isTargetArg(s: string): boolean {
  if (s === "") return false;
  if (s.includes('@')) return true;
  const digits = s.replace(/\D/g, '');
  return digits.length >= 8;
}

/**
 * Resolve o JID do usuário-alvo de um comando.
 * @menção, número (≥ 8 dígitos), JID completo, JID com device, LID.
 */
export function resolveTarget(ctx: CommandContext, argIndex = 0): TargetInfo {
  const { message, argl, args } = ctx;
  const selfId = normalizeJid(message.sender.id);

  // 1. Flag -me - força o próprio remetente
  if (argl.includes('-me')) {
    return {
      jid:    selfId,
      number: jidToNumber(selfId),
      origin: 'flag-me',
      isSelf: true,
    };
  }

  // 2. Menção @tag na mensagem
  const mentionRaw = message.mentions?.[0];
  if (mentionRaw != null) {
    const mention = normalizeJid(mentionRaw);
    return {
      jid:    mention,
      number: jidToNumber(mention),
      origin: 'mention',
      isSelf: mention === selfId,
    };
  }

  // 3. Autor da mensagem citada (reply)
  const quotedSenderRaw = message.quotedMessage?.sender.id;
  if (quotedSenderRaw != null) {
    const quotedSender = normalizeJid(quotedSenderRaw);
    return {
      jid:    quotedSender,
      number: jidToNumber(quotedSender),
      origin: 'quoted-author',
      isSelf: quotedSender === selfId,
    };
  }

  // 4. Argumento textual (número / JID / LID)
  // Varre todos os args a partir de argIndex procurando o primeiro resolvível.
  // Isso permite "!cheat xp 5511999 100" (número em args[1], não args[0]).
  for (let i = argIndex; i < args.length; i++) {
    const raw = args[i] ?? '';
    if (raw.startsWith('-')) continue;     // Flags não são alvos
    if (!isTargetArg(raw)) continue;

    const jid = toUserJid(raw);
    return {
      jid,
      number: jidToNumber(jid),
      origin: raw.includes('@') ? 'arg-jid' : 'arg-number',
      isSelf: jid === selfId,
    };
  }

  // 5. Fallback: próprio remetente
  return {
    jid:    selfId,
    number: jidToNumber(selfId),
    origin: 'self',
    isSelf: true,
  };
}

/** Resolve múltiplos alvos para comandos como !ship (2 alvos). */
export function resolveTargets(ctx: CommandContext, count = 2): TargetInfo[] {
  const { message, args, argl } = ctx;
  const selfId   = normalizeJid(message.sender.id);
  const mentions = (message.mentions ?? []).map(normalizeJid);
  const results: TargetInfo[] = [];

  // -me: todos os slots → self
  if (argl.includes('-me')) {
    return Array.from({ length: count }, () => ({
      jid:    selfId,
      number: jidToNumber(selfId),
      origin: 'flag-me' as const,
      isSelf: true,
    }));
  }

  // Pool de args resolvíveis (exclui flags e não-alvos)
  const argPool = args.filter((a) => !a.startsWith('-') && isTargetArg(a));
  let argPoolIdx = 0;

  for (let i = 0; i < count; i++) {
    // Menções primeiro
    if (mentions[i] != null) {
      const m = mentions[i] as string;
      results.push({ jid: m, number: jidToNumber(m), origin: 'mention', isSelf: m === selfId });
      continue;
    }

    // Quoted author no 1º slot extra
    if (i === 0) {
      const qsRaw = message.quotedMessage?.sender.id;
      if (qsRaw != null) {
        const qs = normalizeJid(qsRaw);
        results.push({ jid: qs, number: jidToNumber(qs), origin: 'quoted-author', isSelf: qs === selfId });
        continue;
      }
    }

    // Argumentos numéricos/JID
    if (argPoolIdx < argPool.length) {
      const raw = argPool[argPoolIdx++] ?? '';
      const jid = toUserJid(raw);
      results.push({
        jid,
        number: jidToNumber(jid),
        origin: raw.includes('@') ? 'arg-jid' : 'arg-number',
        isSelf: jid === selfId,
      });
      continue;
    }

    // Fallback: self
    results.push({ jid: selfId, number: jidToNumber(selfId), origin: 'self', isSelf: true });
  }

  return results;
}
