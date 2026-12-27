// Sistema AFK (Away From Keyboard) para grupos WhatsApp.
//
// Subcomandos:
//   !afk [motivo]      → ativa AFK com motivo opcional
//   !afk off           → desativa AFK manualmente
//   !afk list          → lista usuários AFK no grupo
//   !afk help          → ajuda

import type { CommandModule, CommandContext } from '../contracts.js';
import type { QueryParam }                    from '../../../contracts/database.js';
import { formatMention }                      from '../../../utils/jid.js';
import { orElse } from '../../../utils/or-else.js';

interface AfkEntry {
  readonly uid:      string;
  readonly reason:   string;
  readonly since:    number;
  readonly groupId:  string;
}

// Cache rápido: uid → entry (cross-group por design)
const AFK_CACHE = new Map<string, AfkEntry>();

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS afk_users (
      uid      TEXT    NOT NULL PRIMARY KEY,
      group_id TEXT    NOT NULL,
      reason   TEXT    NOT NULL DEFAULT '',
      since    INTEGER NOT NULL
    )
  `).catch(() => void 0);
}

async function setAfk(uid: string, groupId: string, reason: string, ctx: CommandContext): Promise<void> {
  const now = Date.now();
  await ctx.sql.general.execute(
    'INSERT OR REPLACE INTO afk_users(uid,group_id,reason,since) VALUES(?,?,?,?)',
    [uid as QueryParam, groupId as QueryParam, reason as QueryParam, now as QueryParam],
  ).catch(() => void 0);
  AFK_CACHE.set(uid, { uid, reason, since: now, groupId });
}

async function clearAfk(uid: string, ctx: CommandContext): Promise<AfkEntry | null> {
  const entry = AFK_CACHE.get(uid) ?? null;
  AFK_CACHE.delete(uid);
  await ctx.sql.general.execute('DELETE FROM afk_users WHERE uid=?', [uid as QueryParam]).catch(() => void 0);
  return entry;
}

async function loadAfkFromDb(ctx: CommandContext): Promise<void> {
  // Pré-carrega em memória (chamada no init, lazy)
  if (AFK_CACHE.size > 0) return;
  try {
    const rows = await ctx.sql.general.query<AfkEntry>(
      'SELECT uid, group_id as groupId, reason, since FROM afk_users',
    ).catch(() => []);
    for (const r of rows) AFK_CACHE.set(r.uid, r);
  } catch { /* silencioso */ }
}

async function listAfkInGroup(groupId: string, ctx: CommandContext): Promise<AfkEntry[]> {
  await loadAfkFromDb(ctx);
  return [...AFK_CACHE.values()].filter((e) => e.groupId === groupId);
}

function formatDuration(since: number): string {
  const diff  = Date.now() - since;
  const min   = Math.floor(diff / 60_000);
  const hours = Math.floor(min / 60);
  const days  = Math.floor(hours / 24);
  if (days > 0)   return `${days}d ${hours % 24}h`;
  if (hours > 0)  return `${hours}h ${min % 60}min`;
  if (min > 0)    return `${min}min`;
  return 'agora há pouco';
}

async function activateAfk(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId  = message.sender.id;
  const chatId  = message.chat.id;

  await initTable(ctx);

  // Verificar se já está AFK
  if (AFK_CACHE.has(userId)) {
    await session.reply(message, i18n.t('command.afk.already_afk')); return;
  }

  // Aliases de motivos rápidos - !afk dormir, !afk comer, etc.
  const QUICK_REASONS: Record<string, string> = {
    dormir: '😴 Dormindo', comer: '🍽️ Comendo', banho: '🚿 No banho',
    trabalho: '💼 Trabalhando', estudar: '📚 Estudando', ocupado: '⏳ Ocupado',
    gym: '🏋️ Na academia', academia: '🏋️ Na academia', jogando: '🎮 Jogando',
    aula: '🎓 Em aula', reuniao: '📋 Em reunião', reunião: '📋 Em reunião',
    saindo: '🚪 Saindo', viagem: '✈️ Viajando', medico: '🏥 No médico',
    médico: '🏥 No médico',
  };
  const firstArg = args[0]?.toLowerCase() ?? '';
  const quickReason = QUICK_REASONS[firstArg];
  const reasonArgs  = quickReason != null ? args.slice(1) : args.slice(1);
  const reason = quickReason != null
    ? ([quickReason, ...reasonArgs].join(' ').trim())
    : (orElse(args.slice(1).join(' ').trim(), i18n.t('command.afk.default_reason')));

  await setAfk(userId, chatId, reason, ctx);
  await session.reply(message, i18n.t('command.afk.activated', { reason }));
}

async function deactivateAfk(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const entry = await clearAfk(message.sender.id, ctx);
  if (entry == null) {
    await session.reply(message, i18n.t('command.afk.not_afk')); return;
  }
  await session.reply(message, i18n.t('command.afk.deactivated',
    { duration: formatDuration(entry.since) }
  ));
}

async function listAfk(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  await loadAfkFromDb(ctx);
  const entries = await listAfkInGroup(message.chat.id, ctx);
  if (entries.length === 0) {
    await session.reply(message, i18n.t('command.afk.list_empty')); return;
  }
  const lines = entries.map((e) =>
    `👤 ${formatMention(e.uid)}\n   💤 ${e.reason} (${formatDuration(e.since)})`
  );
  await session.replyWithMentions(message,
    i18n.t('command.afk.list_header', { list: lines.join('\n\n') }),
    entries.map((e) => e.uid),
  );
}

/** Chamada pelo MessagingDispatcher ao receber qualquer mensagem. */
export async function checkAfkOnMessage(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const userId  = message.sender.id;
  const chatId  = message.chat.id;

  await loadAfkFromDb(ctx);

  // Retorno automático
  if (AFK_CACHE.has(userId)) {
    const entry = await clearAfk(userId, ctx);
    if (entry != null) {
      await session.sendWithMentions(chatId,
        i18n.t('command.afk.returned', {
          user:     formatMention(userId),
          duration: formatDuration(entry.since),
          reason:   entry.reason,
        }),
        [userId],
      ).catch(() => null);
    }
    return; // não processa menções no mesmo tick
  }

  // Verificar menções de usuários AFK
  const mentions = (message.mentions ?? []).filter((j) => j !== userId);
  for (const jid of mentions) {
    const afk = AFK_CACHE.get(jid);
    if (afk != null) {
      await session.sendWithMentions(chatId,
        i18n.t('command.afk.mention_notify', {
          mentioned: formatMention(jid),
          reason:    afk.reason,
          duration:  formatDuration(afk.since),
        }),
        [jid],
      ).catch(() => null);
    }
  }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const sub = args[0]?.toLowerCase();

  switch (sub) {
    case 'off': case 'voltar': case 'back': case 'retornar':
      await deactivateAfk(ctx); break;
    case 'list': case 'lista': case 'ver':
      await listAfk(ctx); break;
    case '--help': case 'help': case 'ajuda':
      await session.reply(message, i18n.t('command.afk.help')); break;
    default:
      await activateAfk(ctx);
  }
}

export const meta = {
  name:          'afk',
  aliases:       ['afk', 'ausente', 'away', 'ocupado'],
  description:   'Marca você como AFK — a Íris avisa quem te mencionar e notifica seu retorno.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!afk [motivo] | !afk off | !afk list',
  category:      'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
