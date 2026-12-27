// Ranking do grupo.
// Subcomandos:
// !rank                         → perfil do usuário atual no grupo
// !rank @user                   → perfil de outro usuário

import type { CommandModule, CommandContext } from '../contracts.js';
import type { QueryParam }                    from '../../../contracts/database.js';
import { stringify } from '../../../utils/stringify.js';

const RANK_EMOJIS = [
  '🪨', '🥉', '🥈', '🥇', '💎', '💠', '🔷', '🔵',
  '🟣', '🟤', '⭕', '🔴', '🟠', '🟡', '🟢', '✅',
  '🌟', '⭐', '🌠', '🎖️', '🏅', '🏆', '👑', '🎯',
] as const;

const MEDAL: Record<number, string> = { 1: '🏆', 2: '🥇', 3: '🥈', 4: '🥉' };

const STAT_EMOJI: Record<string, string> = {
  xp: '📈', coin: '💰', coins: '💰', diamond: '💎', gold: '🟡',
  iron: '⚙️', stone: '🪨', wood: '🌲', rubi: '🔴', messages: '💬',
  level: '🎓', bank: '🏦',
};

const VALID_STATS = ['xp', 'coin', 'coins', 'diamond', 'gold', 'iron', 'stone', 'wood', 'rubi', 'messages', 'level', 'bank'] as const;
type StatKey = typeof VALID_STATS[number];

/** Stats que só existem no wallet global, nunca por grupo. */
const MATERIAL_STATS = ['diamond', 'gold', 'iron', 'stone', 'wood', 'rubi'] as const;

function getPatenteLabel(level: number): string {
  const idx = Math.min(Math.floor(level / 5), RANK_EMOJIS.length - 1);
  return `${RANK_EMOJIS[idx] ?? '🪨'} Rank ${level}`;
}

function resolveUserName(metaJson: string, jid: string): string {
  try {
    const meta = JSON.parse(metaJson) as Record<string, unknown>;
    const name = meta['name'] as Record<string, unknown> | undefined;
    const text = stringify(name?.['text'] ?? '');
    if (text !== "" && text !== 'default') return text;
    const num = stringify(name?.['number'] ?? '');
    if (num !== "") return num;
  } catch { /* ignore */ }
  return jid.replace(/@.*/, '');
}

function buildBar(current: number, total: number, size = 10): string {
  const pct  = total > 0 ? Math.min(100, Math.floor((current / total) * 100)) : 0;
  const fill = Math.floor((pct / 100) * size);
  return '█'.repeat(fill) + '░'.repeat(size - fill) + ` ${pct}%`;
}

function extractStat(args: readonly string[]): StatKey {
  for (const arg of args) {
    const clean = arg.replace(/^-+/, '') as StatKey;
    if ((VALID_STATS as readonly string[]).includes(clean)) return clean;
  }
  return 'xp';
}

function extractLimit(args: readonly string[]): number {
  for (const arg of args) {
    if (/^-\d+$/.test(arg)) {
      const n = parseInt(arg.slice(1), 10);
      if (!isNaN(n) && n > 0) return Math.min(25, n);
    }
  }
  return 10;
}

/** Grupo sentinela do wallet global de materiais. */
const GLOBAL_MATERIALS_GROUP = 'global';

/** Exibe o perfil completo de um usuário com todos os seus stats. */
async function showProfile(ctx: CommandContext, targetJid: string): Promise<void> {
  const { message, session, sql, i18n } = ctx;
  const groupId = message.chat.id;
  const server  = 'default';

  const [userRow, levelingRow, materialsRow] = await Promise.all([
    sql.users.findById(targetJid, server).catch(() => null),
    sql.leveling.findByUserAndGroup(targetJid, groupId, server).catch(() => null),
    // MESMA fonte que !eco/!mine/!shop/!steal usam para coins soltos e materiais —
    // NÃO a linha de XP por grupo (que é uma tabela/linha totalmente separada,
    // mesmo estando na mesma tabela `leveling`). Ver economia/index.ts.
    sql.leveling.findByUserAndGroup(targetJid, GLOBAL_MATERIALS_GROUP, server).catch(() => null),
  ]);

  const us = userRow     ?? await sql.users.upsert(targetJid, server).catch(() => null);
  const lv = levelingRow ?? await sql.leveling.upsert(targetJid, groupId, server).catch(() => null);
  const mat = materialsRow ?? await sql.leveling.upsert(targetJid, GLOBAL_MATERIALS_GROUP, server).catch(() => null);

  if (us == null || lv == null || mat == null) {
    await session.reply(message, i18n.t('command.rank.no_data'));
    return;
  }

  // XP e patente
  const xpPerLevel = 100;
  const requiredXP = Math.floor((lv.level + 1) * xpPerLevel);
  const patente    = getPatenteLabel(lv.level);
  const xpInLevel  = lv.xp - lv.level * xpPerLevel;
  const bar        = buildBar(Math.max(0, xpInLevel), xpPerLevel);

  // Nome
  const userName = resolveUserName(us.meta, targetJid);

  // Posição no grupo
  const topRows = await sql.leveling.topByGroup(groupId, server, 100).catch(() => []);
  const rankPos = topRows.findIndex((r) => r.user_id === targetJid) + 1;

  const text = i18n.t('command.rank.profile', {
    name:     userName,
    patente,
    level:    String(lv.level),
    xp:       lv.xp.toLocaleString('pt-BR'),
    required: requiredXP.toLocaleString('pt-BR'),
    bar,
    messages: lv.messages.toLocaleString('pt-BR'),
    // coins soltos (mesmo valor de !eco) + saldo seguro do banco (mesmo de !banco)
    coins:    us.coins.toLocaleString('pt-BR'),
    bank:     us.bank.toLocaleString('pt-BR'),
    diamond:  mat.diamond.toLocaleString('pt-BR'),
    rubi:     mat.rubi.toLocaleString('pt-BR'),
    gold:     mat.gold.toLocaleString('pt-BR'),
    iron:     mat.iron.toLocaleString('pt-BR'),
    stone:    mat.stone.toLocaleString('pt-BR'),
    wood:     mat.wood.toLocaleString('pt-BR'),
    rankPos:  rankPos > 0 ? String(rankPos) : '?',
  });

  await session.reply(message, text);
}

/** Exibe ranking por qualquer stat, global ou por grupo. */
async function showTop(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, args } = ctx;
  const server   = 'default';
  const groupId  = message.chat.id;
  const isGlobal = args.includes('-global');
  const isBank   = args.includes('-bank');
  const stat     = extractStat(args);
  const limit    = extractLimit(args);

  // Resolve coluna SQL real
  const column  = stat === 'coins' ? 'coin' : stat === 'level' ? 'level' : stat;
  const statKey = stat === 'coins' ? 'coin' : stat;
  const emoji   = STAT_EMOJI[statKey] ?? '📊';

  let rows: Array<{ user_id?: string; id?: string; meta: string; [key: string]: unknown }> = [];

  if (isBank) {
    const bankRows = await sql.general.query<{ id: string; bank: number; meta: string }>(
      `SELECT id, bank, meta FROM users WHERE server=? ORDER BY bank DESC LIMIT ?`,
      [server as QueryParam, limit as QueryParam],
    ).catch(() => []);
    rows = bankRows.map((r) => ({ ...r, user_id: r.id }));

  } else if (stat === 'coin' || stat === 'coins') {
    const coinRows = await sql.general.query<{ id: string; coins: number; meta: string }>(
      `SELECT id, coins, meta FROM users WHERE server=? ORDER BY coins DESC LIMIT ?`,
      [server as QueryParam, limit as QueryParam],
    ).catch(() => []);
    rows = coinRows.map((r) => ({ ...r, user_id: r.id }));

  } else if ((MATERIAL_STATS as readonly string[]).includes(stat)) {
    // Materiais só existem no wallet global sentinela (mesma fonte de !eco/!mine/!shop/!steal),
    // nunca por grupo - ignora -global aqui, pois só existe UMA carteira de materiais.
    const raw = await sql.general.query<{ user_id: string; meta: string; [k: string]: unknown }>(
      `SELECT lv.user_id, lv.${column}, COALESCE(u.meta,'{}') as meta
       FROM leveling lv
       LEFT JOIN users u ON lv.user_id=u.id AND lv.server=u.server
       WHERE lv.server=? AND lv.group_id=? ORDER BY lv.${column} DESC LIMIT ?`,
      [server as QueryParam, GLOBAL_MATERIALS_GROUP as QueryParam, limit as QueryParam],
    ).catch(() => []);
    rows = raw;

  } else {
    // xp, level, messages - tabela leveling por grupo (ou agregado global via -global)
    if (isGlobal) {
      const raw = await sql.general.query<{ user_id: string; meta: string; [k: string]: unknown }>(
        `SELECT lv.user_id, lv.${column}, COALESCE(u.meta,'{}') as meta
         FROM leveling lv
         LEFT JOIN users u ON lv.user_id=u.id AND lv.server=u.server
         WHERE lv.server=? ORDER BY lv.${column} DESC LIMIT ?`,
        [server as QueryParam, limit as QueryParam],
      ).catch(() => []);
      rows = raw;
    } else {
      const lrows = await sql.leveling.topByGroup(groupId, server, limit).catch(() => []);
      const enriched = await Promise.all(
        lrows.map(async (r) => {
          const u = await sql.users.findById(r.user_id, server).catch(() => null);
          return { ...r, meta: u?.meta ?? '{}' };
        }),
      );
      rows = enriched;
    }
  }

  if (rows.length === 0) {
    await session.reply(message, i18n.t('command.rank.top_empty'));
    return;
  }

  const lines = rows.map((r, i) => {
    const pos  = i + 1;
    const jid  = r['user_id'] ?? r['id'] ?? '';
    const name = resolveUserName(r['meta'], jid);
    const val  = Number(r[column] ?? r[statKey] ?? 0).toLocaleString('pt-BR');
    const med  = MEDAL[pos] ?? `${pos}.`;
    return `${med} *${name}* — ${emoji} ${val}`;
  });

  const place = isGlobal
    ? i18n.t('command.rank.top_global')
    : i18n.t('command.rank.top_group', { group: message.chat.groupName ?? groupId });

  const header = i18n.t('command.rank.top_header', {
    limit: String(limit),
    stat:  (isBank ? 'banco' : stat).toUpperCase(),
    emoji,
    place,
  });

  await session.reply(message, i18n.t('command.rank.scoreboard', { header, entries: lines.join('\n') }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('command.rank.group_only'));
    return;
  }

  const joined = args.join(' ').toLowerCase();

  if (joined.includes('--help')) {
    await session.reply(message, i18n.t('command.rank.help'));
    return;
  }

  if (args[0]?.toLowerCase() === 'top') {
    await showTop(ctx);
    return;
  }

  // Perfil - próprio usuário ou mencionado / autor de reply
  const _rawMentions  = (message.mentions ?? []).filter((j) => j !== message.sender.id);
  const _quotedAuthor =
    message.quotedMessage?.sender.id;
  const targetJid = _rawMentions[0] ??
    (_quotedAuthor != null && _quotedAuthor !== message.sender.id ? _quotedAuthor : undefined) ??
    message.sender.id;

  try {
    await showProfile(ctx, targetJid);
  } catch (err) {
    logger.error('rank: erro ao exibir perfil', { err: String(err) });
    await session.reply(message, i18n.t('command.rank.error'));
  }
}

export const meta = {
  name:                 'rank',
  aliases:              ['rank', 'ranking', 'score', 'placar', 'xp'],
  description:          'Ranking completo: perfil, top por qualquer stat, global ou por grupo.',
  requiredLevel:        'user' as const,
  groupOnly:            true,
  usage:                '!rank [@user] | !rank top [-global] [-coin|-xp|-diamond...] [-N]',
  category:             'leveling',
  requiredGroupFeature: 'leveling' as const,
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };