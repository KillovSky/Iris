// `!conquistas [@pessoa]` - sistema de conquistas.
import type { CommandContext } from '../contracts.js';
import { shortJid }            from '../../../utils/jid.js';

type Tier = 'bronze' | 'prata' | 'ouro' | 'diamante';
const TIER_EMOJI: Record<Tier, string> = { bronze: '🥉', prata: '🥈', ouro: '🥇', diamante: '💎' };

interface AchievementDef {
  readonly id: string;
  readonly label: string;
  readonly tier: Tier;
  readonly check: (stats: Stats) => boolean;
}

interface Stats {
  level: number; coins: number; karma: number; godchildren: number; messages: number;
}

const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'nivel5',    label: 'Chegou ao nível 5',            tier: 'bronze',   check: (s) => s.level >= 5 },
  { id: 'nivel20',   label: 'Chegou ao nível 20',           tier: 'prata',    check: (s) => s.level >= 20 },
  { id: 'nivel50',   label: 'Chegou ao nível 50',           tier: 'ouro',     check: (s) => s.level >= 50 },
  { id: 'nivel100',  label: 'Chegou ao nível 100',          tier: 'diamante', check: (s) => s.level >= 100 },
  { id: 'coins1k',   label: 'Acumulou 1.000 coins',         tier: 'bronze',   check: (s) => s.coins >= 1_000 },
  { id: 'coins10k',  label: 'Acumulou 10.000 coins',        tier: 'prata',    check: (s) => s.coins >= 10_000 },
  { id: 'coins100k', label: 'Acumulou 100.000 coins',       tier: 'ouro',     check: (s) => s.coins >= 100_000 },
  { id: 'karma10',   label: 'Reputação positiva de 10+',    tier: 'bronze',   check: (s) => s.karma >= 10 },
  { id: 'karma50',   label: 'Reputação positiva de 50+',    tier: 'ouro',     check: (s) => s.karma >= 50 },
  { id: 'padrinho1', label: 'Apadrinhou alguém no grupo',   tier: 'bronze',   check: (s) => s.godchildren >= 1 },
  { id: 'padrinho5', label: 'Apadrinhou 5 pessoas',         tier: 'prata',    check: (s) => s.godchildren >= 5 },
  { id: 'msg1k',     label: 'Mandou 1.000 mensagens',       tier: 'bronze',   check: (s) => s.messages >= 1_000 },
  { id: 'msg10k',    label: 'Mandou 10.000 mensagens',      tier: 'ouro',     check: (s) => s.messages >= 10_000 },
];

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, sender, argl } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.conquistas.help'));
    return;
  }

  const target = message.mentions?.[0] ?? sender.id;

  const [user, meta] = await Promise.all([
    sql.users.findById(target, 'default'),
    sql.users.getMeta(target),
  ]);

  const stats: Stats = {
    level: user?.level ?? 0,
    coins: user?.coins ?? 0,
    karma: meta.karma ?? 0,
    godchildren: meta.godchildren?.length ?? 0,
    messages: user?.messages ?? 0,
  };

  const unlocked = ACHIEVEMENTS.filter((a) => a.check(stats));
  const locked   = ACHIEVEMENTS.filter((a) => !a.check(stats));

  if (unlocked.length === 0) {
    await session.replyWithMentions(message, i18n.t('command.conquistas.none', { target: `@${shortJid(target)}` }), [target]);
    return;
  }

  const unlockedLines = unlocked.map((a) => `${TIER_EMOJI[a.tier]} ${a.label}`).join('\n');
  const lockedCount = locked.length;

  await session.replyWithMentions(message, i18n.t('command.conquistas.list', {
    target: `@${shortJid(target)}`, unlocked: unlockedLines,
    count: String(unlocked.length), total: String(ACHIEVEMENTS.length), lockedCount: String(lockedCount),
  }), [target]);
}

export const meta = {
  name:          'conquistas',
  aliases:       ['conquistas', 'achievements', 'medalhas'],
  description:   'Mostra as conquistas desbloqueadas (nível, coins, reputação, apadrinhamentos e mais).',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!conquistas [@pessoa]',
  category:      'leveling',
} as const;

export default { handler, meta };
export { handler };
