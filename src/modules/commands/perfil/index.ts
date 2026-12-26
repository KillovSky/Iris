// Cartão de perfil completo do usuário: leveling, economy, mining, casamento, rank no grupo, e
// estatísticas sociais.
//
// Subcomandos:
//   !perfil              → seu perfil
//   !perfil @user        → perfil de outro usuário
//   !perfil -img         → cartão em imagem (com a foto do perfil, se houver)
//   !perfil --help       → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue } from '../../../utils/dialogue.js';
import { shortJid }    from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';
import { getActiveEffects, EFFECT_LABELS, EFFECT_KINDS, vipBadgeLabel } from '../../../utils/modules/effects.js';
import { getUnlockedAchievements, ACHIEVEMENTS } from '../../../utils/modules/achievements.js';
import { isDefaulted } from '../emprestimo/index.js';
import { renderProfileCard } from '../../../utils/profile-card.js';

const IMAGE_FLAGS = new Set(['-img', '-imagem', '-card', '--img', '--card']);

/** Baixa a foto do perfil. */
async function fetchAvatar(ctx: CommandContext, jid: string): Promise<Buffer | undefined> {
  try {
    const url = await ctx.session.getProfilePictureUrl(jid, 'low');
    if (url == null || url === '') return undefined;
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : undefined;
  } catch {
    return undefined;
  }
}

function buildXpBar(xp: number, required: number, len = 12): string {
  const pct    = Math.min(1, xp / Math.max(required, 1));
  const filled = Math.round(pct * len);
  return `[${'█'.repeat(filled)}${'░'.repeat(len - filled)}] ${Math.round(pct * 100)}%`;
}

const RANKS = [
  { min: 0,   label:'🌱 Iniciante' },
  { min: 5,   label:'🔰 Aprendiz' },
  { min: 10,  label:'⚔️ Aventureiro' },
  { min: 20,  label:'🛡️ Guerreiro' },
  { min: 35,  label:'🏹 Caçador' },
  { min: 50,  label:'🔮 Mago' },
  { min: 70,  label:'🦅 Patrulheiro' },
  { min: 90,  label:'🌟 Lendário' },
  { min: 110, label:'💎 Diamante' },
  { min: 150, label:'👑 Rei/Rainha' },
];

function getRankLabel(level: number): string {
  return [...RANKS].reverse().find((r) => level >= r.min)?.label ?? '🌱 Iniciante';
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, sql, argl } = ctx;
  const chatId = message.chat.id;
  const wantsImage = argl.some((a) => IMAGE_FLAGS.has(a));

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.perfil.help'));
    return;
  }

  const targetInfo = resolveTarget(ctx);
  const target  = targetInfo.jid;
  const isSelf  = targetInfo.isSelf;
  const row     = await sql.users.findById(target, 'default');

  if (row == null) {
    const who = isSelf ? i18n.t('command.perfil.who_you') : i18n.t('command.perfil.who_other', { target: shortJid(target) });
    await session.sendText(chatId,
      i18n.t('command.perfil.no_data', { who }),
      { mentions: isSelf ? [] : [target], quotedMessage: message }
    );
    return;
  }

  // Extrair campos
  const name     = isSelf ? (message.sender.displayName ?? shortJid(target)) : `@${shortJid(target)}`;
  const level    = row.level;
  const xp       = row.xp;
  const required = Math.round(100 * Math.pow(1.3, level - 1));
  const coin     = row.coins;
  const msgs     = row.messages;
  const warnsRec = await sql.warns.find(target, chatId, 'default').catch(() => undefined);
  const warns    = warnsRec?.amount ?? 0;
  const banned   = Boolean(row.ban);

  // Materiais de mineração
  const stone   = row.stone;
  const wood    = row.wood;
  const iron    = row.iron;
  const gold    = row.gold;
  const rubi    = row.rubi;
  const diamond = row.diamond;
  const matTotal = stone + wood + iron + gold + rubi + diamond;

  // Casamento
  const partner    = row.meta !== "" ? (() => { try { return (JSON.parse(row.meta) as Record<string,unknown>)['partner'] as string | null; } catch { return null; } })() : null;
  const partnerStr = partner != null
    ? i18n.t('command.perfil.partner_married', { partner: shortJid(partner) })
    : i18n.t('command.perfil.partner_single');

  // Aniversário
  const bday     = row.meta !== "" ? (() => { try { return (JSON.parse(row.meta) as Record<string,unknown>)['birthday'] as string | null; } catch { return null; } })() : null;
  const bdayStr  = bday != null ? i18n.t('command.perfil.birthday_line', { date: bday }) : '';

  const rankLabel = getRankLabel(level);
  const bar       = buildXpBar(xp, required);
  const statusStr = banned
    ? i18n.t('command.perfil.status_banned')
    : warns > 0 ? i18n.t('command.perfil.status_warns', { count: warns }) : i18n.t('command.perfil.status_ok');

  const intro = await getDialogue(sql, i18n, 'extras', 'wait', 'extras.wait');

  // Badges de itens de poder ativos (!shop poderes) - vip, protecao, sorte, seguro.
  const effects  = await getActiveEffects(target, 'default', sql.general).catch(() => ({} as Partial<Record<typeof EFFECT_KINDS[number], number>>));
  const badges   = EFFECT_KINDS
    .filter((k) => (effects[k] ?? 0) > 0)
    .map((k) => k === 'vip'
      ? vipBadgeLabel(effects.vip ?? 0)
      : k === 'protecao' ? EFFECT_LABELS[k] : `${EFFECT_LABELS[k]} ${effects[k]}`);
  const badgeStr = badges.length > 0 ? i18n.t('command.perfil.badges_line', { badges: badges.join(' · ') }) : '';

  // Badge de empréstimo em atraso.
  const defaulted = await isDefaulted(ctx, target).catch(() => false);
  const defaultedStr = defaulted ? i18n.t('command.perfil.defaulted_badge') : '';

  // Título customizado (!shop titulo) e progresso de conquistas (!shop conquistas).
  const customTitle = (await sql.users.getMeta(target, 'default').catch(() => ({} as Record<string, unknown>))).title as string | undefined ?? null;
  const titleStr    = customTitle != null ? i18n.t('command.perfil.title_line', { title: customTitle }) : '';
  const unlockedAch = await getUnlockedAchievements(target, 'default', sql.general).catch(() => []);
  const achStr      = i18n.t('command.perfil.achievements_line', { unlocked: unlockedAch.length, total: ACHIEVEMENTS.length });

  // Moldura de perfil (!shop moldura) - emoji(s) ao redor do nome.
  const frame    = (await sql.users.getMeta(target, 'default').catch(() => ({} as Record<string, unknown>))).frame as string | undefined ?? '';
  const framedName = frame !== '' ? `${frame} ${name} ${frame}` : name;

  const mentions = isSelf ? [] : [target];
  if (partner != null) mentions.push(partner);

  if (wantsImage) {
    const t = (key: string, vars: Record<string, string> = {}): string => i18n.t(`command.perfil.${key}`, vars);
    const png = await renderProfileCard({
      name:  isSelf ? (message.sender.displayName ?? shortJid(target)) : shortJid(target),
      ...(customTitle != null ? { title: customTitle } : {}),
      rank:  rankLabel, level, xp, required, coins: coin, messages: msgs, materials: matTotal,
      achievements: { unlocked: unlockedAch.length, total: ACHIEVEMENTS.length },
      relationship: partner != null ? t('img_married', { partner: shortJid(partner) }) : t('img_single'),
      status:       banned ? t('img_status_banned') : warns > 0 ? t('img_status_warns', { count: String(warns) }) : t('img_status_ok'),
      statusKind:   banned ? 'ban' : warns > 0 ? 'warn' : 'ok',
      labels: { level: t('img_level'), coins: t('img_coins'), messages: t('img_messages'), materials: t('img_materials'), achievements: t('img_achievements') },
      ...(await fetchAvatar(ctx, target).then((avatar) => (avatar != null ? { avatar } : {}))),
    });
    await session.sendMedia(chatId, png, { mimetype: 'image/png', quotedMessage: message, ...(mentions.length > 0 ? { mentions } : {}) });
    return;
  }

  const card = i18n.t('command.perfil.card', {
    intro, name: framedName, title: titleStr, rank: rankLabel, badges: badgeStr + defaultedStr,
    level, xp, required, bar,
    coins: coin.toLocaleString('pt-BR'), messages: msgs.toLocaleString('pt-BR'),
    mat_total: matTotal, stone, wood, iron, gold, rubi, diamond,
    achievements: achStr, partner: partnerStr, birthday: bdayStr !== '' ? `${bdayStr}\n` : '',
    status: statusStr,
  });

  await session.sendText(chatId, card, { mentions, quotedMessage: message });
}

export const meta = {
  name:        'Perfil',
  aliases:     ['perfil','profile','card','cartao','cartão'],
  description: 'Cartão de perfil completo: level, economy, mining, casamento e mais.',
  usage:       '!perfil | !perfil @user | !perfil -img',
  requiredLevel: 'user' as const,
  category:    'social',
} as const;

export default { handler, meta } satisfies CommandModule;
