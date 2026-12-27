// Menciona todos os membros do grupo com controle avançado de anti-abuse.
//
// Modos:
//   !everyone [mensagem]          → menciona todos com mensagem opcional
//   !everyone -admins [msg]       → menciona apenas admins
//   !everyone -online [msg]       → menciona ativos recentes (requer DB de atividade)
//   !everyone -list               → lista simples de números sem marcação
//   !everyone --show              → lista formatada com @número (sem menção real de grupo)
//   !everyone --pin [msg]         → menciona todos + fixa a mensagem (admin)
//   !everyone --cooldown <s>      → exibe ou define cooldown do grupo (owner)

import type { CommandContext } from '../contracts.js';
import { chunk }                              from '../../../utils/arrays.js';

const GROUP_COOLDOWN  = new Map<string, number>();
const DEFAULT_COOLDOWN_MS = 60_000;

/** Cache de metadados por grupo - TTL de 30s para evitar getGroupMetadata repetido. */
const META_CACHE = new Map<string, { meta: Awaited<ReturnType<CommandContext['groups']['getGroupMetadata']>>; expiresAt: number }>();

function shortJid(jid: string): string {
  return jid.replace(/@.*/, '');
}

async function getCooldownMs(chatId: string, ctx: CommandContext): Promise<number> {
  try {
    const meta = await ctx.sql.groups.getMeta(chatId, 'default');
    const secs = meta.everyoneCooldownSec;
    return secs != null && secs >= 5 ? secs * 1_000 : DEFAULT_COOLDOWN_MS;
  } catch {
    return DEFAULT_COOLDOWN_MS;
  }
}

async function getDndUsers(_chatId: string, ctx: CommandContext): Promise<Set<string>> {
  try {
    const rows = await ctx.sql.general.query<{ uid: string }>(
      'SELECT uid FROM users WHERE dnd=1',
    );
    return new Set(rows.map((r: { uid: string }) => r.uid));
  } catch {
    return new Set();
  }
}

async function getRecentActiveUsers(
  chatId: string,
  ctx: CommandContext,
  minsSince: number = 60,
): Promise<string[]> {
  try {
    const since = Date.now() - minsSince * 60_000;
    const rows = await ctx.sql.general.query<{ uid: string }>(
      'SELECT uid FROM user_message_stats WHERE chat_id=? AND last_seen>=?',
      [chatId, since],
    );
    return rows.map((r: { uid: string }) => r.uid);
  } catch {
    return [];
  }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, groups, sql, perms, i18n, logger } = ctx;

  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const isOwner = perms.isOwner(userId);

  if (args.includes('--help')) {
    await session.reply(message, i18n.t('command.everyone.help'));
    return;
  }

  // Apenas grupos
  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  // Permissão mínima: moderador
  const isMod = await perms.hasLevel(userId, 'moderator');
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  // Configurar cooldown (owner)
  if (args.includes('--cooldown') && isOwner) {
    const valArg = args[args.indexOf('--cooldown') + 1];
    const secs   = valArg != null ? parseInt(valArg, 10) : NaN;
    if (!isNaN(secs) && secs >= 5) {
      await sql.groups.upsert(chatId);
      await sql.groups.updateMeta(chatId, 'default', { everyoneCooldownSec: secs });
      await session.reply(message, i18n.t('command.everyone.cooldown_set', { seconds: secs }));
    } else {
      const current = Math.floor((await getCooldownMs(chatId, ctx)) / 1_000);
      await session.reply(message, i18n.t('command.everyone.cooldown_current', { seconds: current }));
    }
    return;
  }

  // Cooldown
  const lastUsed  = GROUP_COOLDOWN.get(chatId) ?? 0;
  const remaining = (await getCooldownMs(chatId, ctx)) - (Date.now() - lastUsed);
  if (remaining > 0) {
    await session.reply(message, i18n.t('command.everyone.cooldown', {
      seconds: String(Math.ceil(remaining / 1_000)),
    }));
    return;
  }

  // Verifica muteall
  const grpData = await sql.groups.findById(chatId);
  if (grpData?.muteall === 1) {
    await session.reply(message, i18n.t('command.everyone.muted'));
    return;
  }

  // Metadados do grupo - cached 30s para não sobrecarregar o Baileys
  let metadata: Awaited<ReturnType<typeof groups.getGroupMetadata>> | null = null;
  try {
    const cached = META_CACHE.get(chatId);
    if (cached != null && Date.now() < cached.expiresAt) {
      metadata = cached.meta;
    } else {
      metadata = await groups.getGroupMetadata(chatId);
      META_CACHE.set(chatId, { meta: metadata, expiresAt: Date.now() + 30_000 });
    }
  } catch (err) {
    logger.warn('everyone: falha ao obter metadados', { error: String(err) });
    await session.reply(message, i18n.t('command.everyone.metadata_error'));
    return;
  }

  if (metadata.participants.length === 0) {
    await session.reply(message, i18n.t('command.everyone.no_participants'));
    return;
  }

  const botId   = session.botId ?? '';
  const dndSet  = await getDndUsers(chatId, ctx);

  // Modo -admins
  const adminsOnly = args.includes('-admins');
  // Modo -online
  const onlineOnly = args.includes('-online');

  let members = metadata.participants
    .map((p) => p.id)
    .filter((id) => id !== botId && !dndSet.has(id));

  const skippedDnd = metadata.participants.length - members.length - 1; // -1 pelo bot

  if (adminsOnly) {
    const adminIds = new Set(
      metadata.participants.filter((p) => p.admin != null && (p.admin as unknown) !== false && (p.admin as unknown) !== '').map((p) => p.id),
    );
    members = members.filter((id) => adminIds.has(id));
  }

  if (onlineOnly) {
    const active = new Set(await getRecentActiveUsers(chatId, ctx, 60));
    members = members.filter((id) => active.has(id));
  }

  if (members.length === 0) {
    await session.reply(message, i18n.t('command.everyone.no_eligible', { dnd: skippedDnd }));
    return;
  }

  // Extrai mensagem (remove flags)
  const skipFlags = ['-admins', '-online', '-list', '--show', '--pin', '--cooldown'];
  const customMsg = args
    .filter((a) => !skipFlags.includes(a) && !a.startsWith('--'))
    .join(' ')
    .trim();

  // Modo --show: lista formatada sem menção real
  if (args.includes('--show')) {
    const listText = members.map((id) => `@${shortJid(id)}`).join('\n');
    const dndNote  = skippedDnd > 0 ? i18n.t('command.everyone.dnd_note', { count: skippedDnd }) : '';
    await session.reply(message, i18n.t('command.everyone.show_list', {
      count: members.length, list: listText, dnd_note: dndNote,
    }));
    return;
  }

  // Modo -list
  if (args.includes('-list')) {
    const nums = members.map(shortJid).join('\n');
    await session.reply(message, i18n.t('command.everyone.numbers_list', { count: members.length, list: nums }));
    return;
  }

  // Modos de menção real
  GROUP_COOLDOWN.set(chatId, Date.now());

  const prefix = adminsOnly
    ? `📢 *Atenção, admins!*\n`
    : onlineOnly
      ? `🟢 *Atenção, membros ativos!*\n`
      : `📢 *Atenção, pessoal!*\n`;

  const msgText = customMsg !== ""
    ? `${prefix}${customMsg}`
    : prefix.trimEnd();

  const pin = args.includes('--pin');

  // Divide em chunks de 20 (limite WhatsApp)
  const memberChunks = chunk(members, 20);
  let firstMsgObj: Awaited<ReturnType<typeof session.sendText>> | null = null;

  logger.info('everyone', {
    members:    members.length,
    chunks:     memberChunks.length,
    adminsOnly,
    onlineOnly,
    dndSkipped: skippedDnd,
    chatId,
    userId:     shortJid(userId),
  });

  for (let i = 0; i < memberChunks.length; i++) {
    const currentChunk = memberChunks[i]!;
    const mentions     = currentChunk.map((id) => `@${shortJid(id)}`).join(' ');
    const isFirst      = i === 0;

    const sendText = isFirst
      ? `${msgText}\n\n${mentions}${skippedDnd > 0 ? `\n\n_${skippedDnd} com DND omitidos_` : ''}`
      : mentions;

    const msgId = await session.sendText(chatId, sendText, {
      mentions:      currentChunk,
      quotedMessage: isFirst ? message : undefined,
    });

    if (isFirst && pin) {
      firstMsgObj = msgId;
    }

    // Delay entre chunks para evitar flood
    if (i < memberChunks.length - 1) {
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  // Fixa a mensagem se --pin e é admin
  if (pin && firstMsgObj != null) {
    try {
      await session.pinMessage(message, 86_400); // 24h
    } catch {
      // Não é admin - ignora silenciosamente
    }
  }
}

export const meta = {
  name:          'everyone',
  aliases:       ['everyone', 'all', 'todos'],
  description:   'Menciona todos os membros do grupo com controles avançados de anti-abuse.',
  requiredLevel: 'moderator' as const,
  groupOnly:     true,
  usage:         '!everyone [msg] | -admins | -online | -list | --show | --pin | --cooldown <s>',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };