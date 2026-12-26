// Silencia e desmuta um usuário no grupo (restringe mensagens).
//
// Uso:
//   !mute @user [motivo]        → silencia por 1h (padrão)
//   !mute @user 10m [motivo]    → silencia por 10 minutos
//   !mute @user 2h [motivo]     → silencia por 2 horas
//   !unmute @user               → remove o silêncio
//   !mute lista                 → lista usuários mutados no grupo
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid }     from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';

interface MuteEntry {
  until:  number;
  reason: string;
  by:     string;
}

// Mute store em memória (não persiste entre restarts)
const muteStore = new Map<string, Map<string, MuteEntry>>();

/**
 * Silencia um usuário programaticamente (usado por outros plugins, como o antispam, para aplicar a
 * ação 'mute' sem duplicar o mecanismo de storage).
 */
export function muteUser(chatId: string, userId: string, durationMs: number, reason: string, by: string): void {
  let groupStore = muteStore.get(chatId);
  if (groupStore == null) { groupStore = new Map(); muteStore.set(chatId, groupStore); }
  groupStore.set(userId, { until: Date.now() + durationMs, reason, by });
}

/** Verifica se um usuário está silenciado no grupo (e limpa a entrada se já expirou). */
export function isUserMuted(chatId: string, userId: string): boolean {
  const entry = muteStore.get(chatId)?.get(userId);
  if (entry == null) return false;
  if (entry.until <= Date.now()) {
    muteStore.get(chatId)?.delete(userId);
    return false;
  }
  return true;
}

function parseDuration(str: string): number | null {
  const m = /^(\d+)(s|m|h|d)$/i.exec(str.trim());
  if (m == null) return null;
  const n = parseInt(m[1]!, 10);
  const u = m[2]!.toLowerCase();
  return n * (u === 's' ? 1_000 : u === 'm' ? 60_000 : u === 'h' ? 3_600_000 : 86_400_000);
}

function fmtDuration(ms: number): string {
  if (ms < 60_000)    return `${Math.round(ms / 1_000)}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}min`;
  if (ms < 86_400_000) return `${(ms / 3_600_000).toFixed(1)}h`;
  return `${(ms / 86_400_000).toFixed(1)}d`;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, chat, perms, i18n } = ctx;
  const chatId  = message.chat.id;
  const selfId  = message.sender.id;
  const isGroup = message.chat.isGroup;

  if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
  if (!chat.isBotAdmin) { await session.reply(message, i18n.t('extras.bot_not_admin')); return; }

  const isMod   = (await perms.getLevel(selfId)).isModerator;
  const isOwner = perms.isOwner(selfId);
  if (!isMod && !isOwner && !chat.admins.includes(selfId)) {
    await session.reply(message, i18n.t('extras.no_permission'));
    return;
  }

  // Lista de mutados
  if (argl[0]?.toLowerCase() === 'lista' || argl[0]?.toLowerCase() === 'list') {
    const groupStore = muteStore.get(chatId);
    const now = Date.now();
    if (groupStore == null || groupStore.size === 0) {
      await session.reply(message, i18n.t('command.mute.no_muted'));
      return;
    }
    const active = [...groupStore.entries()].filter(([, e]) => e.until > now);
    if (active.length === 0) {
      await session.reply(message, i18n.t('command.mute.no_muted'));
      return;
    }
    const lines = active.map(([jid, e]) => {
      const left = fmtDuration(e.until - now);
      return `  • @${shortJid(jid)} — ${left} restante(s)${e.reason !== "" ? ` — ${e.reason}` : ''}`;
    });
    await session.sendText(chatId,
      i18n.t('command.mute.list', { list: lines.join('\n') }),
      { mentions: active.map(([jid]) => jid), quotedMessage: message },
    );
    return;
  }

  // Unmute / Mute
  const isUnmute = ctx.message.body?.toLowerCase().startsWith('!unmute') ??
                   ctx.message.body?.toLowerCase().startsWith('/unmute');

  // Aceita: @menção, reply, número, JID, LID, -me
  const targetInfo = resolveTarget(ctx);
  const target     = targetInfo.origin !== 'self' ? targetInfo.jid : undefined;

  if (target == null) {
    await session.reply(message, i18n.t('command.mute.usage'));
    return;
  }

  if (isUnmute === true) {
    muteStore.get(chatId)?.delete(target);
    await session.sendText(chatId,
      i18n.t('command.mute.unmuted', { target: shortJid(target) }),
      { mentions: [target], quotedMessage: message },
    );
    return;
  }

  // Mute
  // Parse: !mute @user [10m] [motivo]
  const nonMentionArgs = argl.filter((a) => !a.startsWith('@') && !/^\d+$/.test(a));
  const durationStr    = nonMentionArgs.find((a) => parseDuration(a) !== null) ?? '1h';
  const durationMs     = parseDuration(durationStr) ?? 3_600_000;
  const reason         = nonMentionArgs.filter((a) => parseDuration(a) === null).join(' ');

  let groupStore = muteStore.get(chatId);
  if (groupStore == null) { groupStore = new Map(); muteStore.set(chatId, groupStore); }

  const mutedUntil = Date.now() + durationMs;
  groupStore.set(target, {
    until:  mutedUntil,
    reason: reason !== '' ? reason : '',
    by:     selfId,
  });

  // Auto-unmute após o tempo
  setTimeout(() => {
    // Só age se esta ainda for a mute "vigente" (evita apagar um mute mais
    // recente se o usuário foi mutado de novo antes deste timer disparar).
    if (muteStore.get(chatId)?.get(target)?.until !== mutedUntil) return;
    muteStore.get(chatId)?.delete(target);
    session.sendText(chatId,
      i18n.t('command.mute.expired', { target: shortJid(target) }),
      { mentions: [target] },
    ).catch(() => {});
  }, durationMs);

  await session.sendText(chatId,
    i18n.t('command.mute.muted', {
      target: shortJid(target),
      duration: fmtDuration(durationMs),
      reason_line: reason !== "" ? i18n.t('command.mute.reason_line', { reason }) : '',
    }),
    { mentions: [target, selfId], quotedMessage: message },
  );
}

export const meta = {
  name:        'Mute',
  aliases:     ['mute','mutar','silenciar','unmute','desmutar','dessilenciar'],
  description: 'Silencia/desmuta um usuário no grupo por tempo determinado.',
  usage:       '!mute @user [tempo] [motivo] | !unmute @user | !mute lista',
  requiredLevel: 'moderator' as const,
  category:    'moderation',
} as const;

export default { handler, meta } satisfies CommandModule;
