// `!votarban @user` - democracia de grupo.
//
// Uso:
//   !votarban @pessoa     → abre ou adiciona voto a uma votação existente
//   !votarban status      → mostra votação ativa
//   !votarban cancelar    → cancela a votação atual (mod+)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const MIN_VOTES     = 5;
const VOTE_WINDOW_MS = 10 * 60_000;

interface BanVote {
  readonly target: string;
  readonly voters: Set<string>;
  readonly openedAt: number;
  readonly openedBy: string;
}

const VOTES = new Map<string, BanVote>();

function isExpired(vote: BanVote): boolean {
  return Date.now() - vote.openedAt > VOTE_WINDOW_MS;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, groups, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  if (args[0]?.toLowerCase() === '--help') {
    await session.reply(message, i18n.t('command.votarban.help', {
      min: String(MIN_VOTES), minutes: String(VOTE_WINDOW_MS / 60_000),
    }));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  const existing = VOTES.get(chatId);
  if (existing != null && isExpired(existing)) {
    VOTES.delete(chatId);
  }

  if (sub === 'status') {
    const vote = VOTES.get(chatId);
    if (vote == null) {
      await session.reply(message, i18n.t('command.votarban.no_active'));
      return;
    }
    const remainingMs = VOTE_WINDOW_MS - (Date.now() - vote.openedAt);
    await session.reply(message, i18n.t('command.votarban.status', {
      target: shortJid(vote.target), count: String(vote.voters.size), min: String(MIN_VOTES),
      minutes: String(Math.max(1, Math.round(remainingMs / 60_000))),
    }));
    return;
  }

  if (sub === 'cancelar' || sub === 'cancel') {
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    VOTES.delete(chatId);
    await session.reply(message, i18n.t('command.votarban.cancelled'));
    return;
  }

  // votar (padrão: !votarban @pessoa)
  const target = message.mentions?.[0];
  if (target == null) {
    await session.reply(message, usageTip('!votarban @pessoa', 'Ex: !votarban @fulano | !votarban status | !votarban cancelar'));
    return;
  }

  if (target === sender.id) {
    await session.reply(message, i18n.t('command.votarban.self'));
    return;
  }

  const targetIsStaff = await perms.hasLevel(target, 'moderator');
  if (targetIsStaff) {
    await session.reply(message, i18n.t('command.votarban.protected'));
    return;
  }

  let vote = VOTES.get(chatId);
  if (vote != null && vote.target !== target) {
    await session.reply(message, i18n.t('command.votarban.different_target', { target: shortJid(vote.target) }));
    return;
  }

  if (vote == null) {
    vote = { target, voters: new Set(), openedAt: Date.now(), openedBy: sender.id };
    VOTES.set(chatId, vote);
  }

  if (vote.voters.has(sender.id)) {
    await session.reply(message, i18n.t('command.votarban.already_voted', { count: String(vote.voters.size), min: String(MIN_VOTES) }));
    return;
  }

  vote.voters.add(sender.id);

  if (vote.voters.size >= MIN_VOTES) {
    VOTES.delete(chatId);
    try {
      await groups.updateParticipants(chatId, [target], 'remove');
      await session.replyWithMentions(message, i18n.t('command.votarban.executed', { target: `@${shortJid(target)}` }), [target]);
    } catch {
      await session.reply(message, i18n.t('command.votarban.execute_failed'));
    }
    return;
  }

  await session.replyWithMentions(
    message,
    i18n.t('command.votarban.vote_registered', { target: `@${shortJid(target)}`, count: String(vote.voters.size), min: String(MIN_VOTES) }),
    [target],
  );
}

export const meta = {
  name:          'votarban',
  aliases:       ['votarban', 'votekick', 'banirvotacao'],
  description:   `Votação de grupo pra remover alguém — ${MIN_VOTES} votos de membros diferentes executam automaticamente.`,
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!votarban @pessoa | status | cancelar',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };
