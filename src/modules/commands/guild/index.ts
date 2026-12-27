// Sistema de guildas - comunidades globais (não por grupo) com um `type` que dá um bônus mecânico
// real aos membros.
//
// Subcomandos:
//   !guild                         → sua guilda atual
//   !guild info @user              → guilda de outro usuário
//   !guild criar <nome> <tipo>     → cria e entra numa guilda nova
//   !guild entrar <nome>           → entra numa guilda existente
//   !guild sair                    → sai da guilda atual
//   !guild membros [nome]          → lista membros
//   !guild listar                  → lista todas as guildas
//   !guild tipos                   → explica os tipos e seus bônus
//   !guild --help                  → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid }      from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';
import {
  initGuildTables, getUserGuild, findGuildByName, countMembers,
  isGuildType, GUILD_TYPE_LABELS, GUILD_STEAL_BONUS_PCT, GUILD_BET_MULTIPLIER,
  type GuildType,
} from '../../../utils/modules/guilds.js';
import { orElse } from '../../../utils/or-else.js';

const NAME_MAX = 24;
const NAME_RE  = /^[\p{L}0-9 _-]{3,24}$/u;

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, args, sql } = ctx;
  const selfId = message.sender.id;
  const chatId = message.chat.id;
  const db     = sql.general;

  await initGuildTables(db);

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.guild.help'));
    return;
  }

  const sub = argl[0] ?? '';

  // Tipos
  if (sub === 'tipos' || sub === 'types') {
    const lines = Object.values(GUILD_TYPE_LABELS).map((l) => `• ${l}`);
    await session.reply(message, i18n.t('command.guild.types', {
      list: lines.join('\n'), steal_bonus: GUILD_STEAL_BONUS_PCT,
      bet_bonus: Math.round((GUILD_BET_MULTIPLIER - 1) * 100),
    }));
    return;
  }

  // Criar
  if (sub === 'criar' || sub === 'create') {
    const existing = await getUserGuild(selfId, db);
    if (existing != null) {
      await session.reply(message, i18n.t('command.guild.already_in', { name: existing.name }));
      return;
    }

    const typeArg = args[args.length - 1]?.toLowerCase() ?? '';
    const type: GuildType = isGuildType(typeArg) ? typeArg : 'geral';
    const nameParts = isGuildType(typeArg) ? args.slice(1, -1) : args.slice(1);
    const name = nameParts.join(' ').trim();

    if (!NAME_RE.test(name)) {
      await session.reply(message, i18n.t('command.guild.invalid_name', { max: String(NAME_MAX) }));
      return;
    }
    if (await findGuildByName(name, db) != null) {
      await session.reply(message, i18n.t('command.guild.name_taken', { name }));
      return;
    }

    const now = Math.floor(Date.now() / 1000);
    await db.execute(
      `INSERT INTO guilds (name, type, owner_id, created_at) VALUES (?, ?, ?, ?)`,
      [name, type, selfId, now],
    );
    const created = await findGuildByName(name, db);
    if (created != null) {
      await db.execute(
        `INSERT OR REPLACE INTO guild_members (guild_id, user_id, joined_at) VALUES (?, ?, ?)`,
        [created.id, selfId, now],
      );
    }

    await session.sendText(chatId, i18n.t('command.guild.created', {
      name, type: GUILD_TYPE_LABELS[type],
    }), { quotedMessage: message });
    return;
  }

  // Entrar
  if (sub === 'entrar' || sub === 'join') {
    const name = args.slice(1).join(' ').trim();
    if (name === '') {
      await session.reply(message, i18n.t('command.guild.usage_join'));
      return;
    }
    const guild = await findGuildByName(name, db);
    if (guild == null) {
      await session.reply(message, i18n.t('command.guild.not_found', { name }));
      return;
    }
    const existing = await getUserGuild(selfId, db);
    if (existing?.id === guild.id) {
      await session.reply(message, i18n.t('command.guild.already_member', { name: guild.name }));
      return;
    }

    const now = Math.floor(Date.now() / 1000);
    await db.execute(
      `INSERT OR REPLACE INTO guild_members (guild_id, user_id, joined_at) VALUES (?, ?, ?)`,
      [guild.id, selfId, now],
    );
    await session.reply(message, i18n.t('command.guild.joined', {
      name: guild.name, type: GUILD_TYPE_LABELS[guild.type],
    }));
    return;
  }

  // Sair
  if (sub === 'sair' || sub === 'leave') {
    const existing = await getUserGuild(selfId, db);
    if (existing == null) {
      await session.reply(message, i18n.t('command.guild.not_in_any'));
      return;
    }
    await db.execute(`DELETE FROM guild_members WHERE user_id = ?`, [selfId]);
    await session.reply(message, i18n.t('command.guild.left', { name: existing.name }));
    return;
  }

  // Membros
  if (sub === 'membros' || sub === 'members') {
    const name  = args.slice(1).join(' ').trim();
    const guild = name !== '' ? await findGuildByName(name, db) : await getUserGuild(selfId, db);
    if (guild == null) {
      await session.reply(message, name !== ''
        ? i18n.t('command.guild.not_found', { name })
        : i18n.t('command.guild.not_in_any'));
      return;
    }
    const rows = await db.query<{ user_id: string }>(
      `SELECT user_id FROM guild_members WHERE guild_id = ? ORDER BY joined_at ASC LIMIT 30`,
      [guild.id],
    ).catch(() => []);

    const list = rows.map((r, i) => `${i + 1}. @${shortJid(r.user_id)}${r.user_id === guild.owner_id ? ' 👑' : ''}`);
    await session.sendText(chatId,
      i18n.t('command.guild.members', {
        name: guild.name, type: GUILD_TYPE_LABELS[guild.type],
        list: orElse(list.join('\n'), i18n.t('command.guild.no_members')),
      }),
      { mentions: rows.map((r) => r.user_id), quotedMessage: message },
    );
    return;
  }

  // Listar
  if (sub === 'listar' || sub === 'list') {
    const guilds = await db.query<{ id: number; name: string; type: GuildType }>(
      `SELECT id, name, type FROM guilds ORDER BY created_at DESC LIMIT 20`,
    ).catch(() => []);

    if (guilds.length === 0) {
      await session.reply(message, i18n.t('command.guild.none_exist'));
      return;
    }
    const lines = await Promise.all(guilds.map(async (g) => {
      const n = await countMembers(g.id, db);
      return `• *${g.name}* — ${GUILD_TYPE_LABELS[g.type]} (${n} membro${n === 1 ? '' : 's'})`;
    }));
    await session.reply(message, i18n.t('command.guild.active_list', { list: lines.join('\n') }));
    return;
  }

  // Painel (própria ou de outro usuário)
  const tInfo  = sub === 'info' ? resolveTarget(ctx, 1) : resolveTarget(ctx);
  const target = tInfo.jid;
  const guild  = await getUserGuild(target, db);
  const name   = tInfo.isSelf ? i18n.t('command.guild.you') : `@${shortJid(target)}`;

  if (guild == null) {
    await session.reply(message, tInfo.isSelf
      ? i18n.t('command.guild.not_in_any')
      : i18n.t('command.guild.target_not_in_any', { target: `@${shortJid(target)}` }));
    return;
  }

  const memberCount = await countMembers(guild.id, db);
  await session.sendText(chatId,
    i18n.t('command.guild.panel', {
      name, guild_name: guild.name, type: GUILD_TYPE_LABELS[guild.type],
      count: memberCount, owner: shortJid(guild.owner_id),
    }),
    { mentions: tInfo.isSelf ? [guild.owner_id] : [target, guild.owner_id], quotedMessage: message },
  );
}

export const meta = {
  name:        'Guild',
  aliases:     ['guild', 'guilda', 'guildas', 'clan'],
  description: 'Guildas comunitárias com bônus mecânico: roubo (+chance) e aposta (+ganhos).',
  usage:       '!guild | !guild criar <nome> <tipo> | !guild entrar <nome> | !guild sair | !guild listar',
  requiredLevel: 'user' as const,
  category:    'economy',
} as const;

export default { handler, meta } satisfies CommandModule;
