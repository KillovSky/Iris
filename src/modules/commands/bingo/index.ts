// `!bingo` - bingo de números entre membros do grupo.
//
// Uso:
//   !bingo iniciar        → abre a sala (janela de entrada)
//   !bingo entrar         → recebe sua cartela (uma vez)
//   !bingo sortear         → sorteia o próximo número (mod+ ou quem abriu)
//   !bingo cartela         → mostra sua cartela e quais já foram marcados
//   !bingo bingo           → declara vitória (só funciona se realmente completou)
import type { CommandContext } from '../contracts.js';
import { shortJid }            from '../../../utils/jid.js';
import { randomFloat } from '../../../utils/numbers.js';

const CARD_SIZE = 9;
const NUMBER_RANGE = 50;
const REWARD_COINS = 300;

interface BingoGame {
  readonly cards: Map<string, number[]>;
  readonly drawn: number[];
  readonly startedBy: string;
  started: boolean;
}

const GAMES = new Map<string, BingoGame>();

function generateCard(): number[] {
  const pool = Array.from({ length: NUMBER_RANGE }, (_, i) => i + 1);
  const card: number[] = [];
  for (let i = 0; i < CARD_SIZE; i++) {
    const idx = Math.floor(randomFloat() * pool.length);
    card.push(pool.splice(idx, 1)[0]!);
  }
  return card.sort((a, b) => a - b);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.bingo.help', { reward: String(REWARD_COINS) }));
    return;
  }

  if (sub === 'iniciar' || sub === 'start') {
    if (GAMES.has(chatId)) {
      await session.reply(message, i18n.t('command.bingo.already_running'));
      return;
    }
    GAMES.set(chatId, { cards: new Map(), drawn: [], startedBy: sender.id, started: false });
    await session.reply(message, i18n.t('command.bingo.room_opened'));
    return;
  }

  const game = GAMES.get(chatId);
  if (game == null) {
    await session.reply(message, i18n.t('command.bingo.no_room'));
    return;
  }

  if (sub === 'entrar' || sub === 'join') {
    if (game.started) {
      await session.reply(message, i18n.t('command.bingo.already_started'));
      return;
    }
    if (game.cards.has(sender.id)) {
      await session.reply(message, i18n.t('command.bingo.already_joined'));
      return;
    }
    game.cards.set(sender.id, generateCard());
    await session.reply(message, i18n.t('command.bingo.joined', { card: game.cards.get(sender.id)!.join(' - ') }));
    return;
  }

  if (sub === 'cartela' || sub === 'card') {
    const card = game.cards.get(sender.id);
    if (card == null) {
      await session.reply(message, i18n.t('command.bingo.not_joined'));
      return;
    }
    const marked = card.map((n) => (game.drawn.includes(n) ? `[${n}]` : `${n}`));
    await session.reply(message, i18n.t('command.bingo.card', { card: marked.join(' - ') }));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');

  if (sub === 'sortear' || sub === 'draw') {
    if (sender.id !== game.startedBy && !isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    if (game.cards.size < 1) {
      await session.reply(message, i18n.t('command.bingo.no_players'));
      return;
    }
    game.started = true;

    const remaining = Array.from({ length: NUMBER_RANGE }, (_, i) => i + 1).filter((n) => !game.drawn.includes(n));
    if (remaining.length === 0) {
      await session.reply(message, i18n.t('command.bingo.deck_exhausted'));
      return;
    }
    const drawn = remaining[Math.floor(randomFloat() * remaining.length)]!;
    game.drawn.push(drawn);

    await session.reply(message, i18n.t('command.bingo.drawn', { number: String(drawn), count: String(game.drawn.length) }));
    return;
  }

  if (sub === 'bingo') {
    const card = game.cards.get(sender.id);
    if (card == null) {
      await session.reply(message, i18n.t('command.bingo.not_joined'));
      return;
    }
    const complete = card.every((n) => game.drawn.includes(n));
    if (!complete) {
      await session.reply(message, i18n.t('command.bingo.false_alarm'));
      return;
    }

    GAMES.delete(chatId);
    await sql.users.upsert(sender.id);
    await sql.users.addCoins(sender.id, 'default', REWARD_COINS);

    await session.replyWithMentions(message, i18n.t('command.bingo.winner', {
      winner: `@${shortJid(sender.id)}`, reward: String(REWARD_COINS), draws: String(game.drawn.length),
    }), [sender.id]);
    return;
  }

  await session.reply(message, i18n.t('command.bingo.help'));
}

export const meta = {
  name:          'bingo',
  aliases:       ['bingo'],
  description:   'Bingo de números entre membros do grupo — quem completar a cartela primeiro ganha coins.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!bingo iniciar | entrar | cartela | sortear | bingo',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
