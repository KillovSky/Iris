// `!simon` - jogo de memória "Simon diz" com emojis.
//
// Uso:
//   !simon iniciar          → começa com sequência de 1 emoji
//   !simon <sequência>      → ex: !simon 🔴🔵🟢 (repita exatamente igual)
//   !simon desistir         → encerra a partida atual
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { randomFloat } from '../../../utils/numbers.js';

const COLORS = ['🔴', '🔵', '🟢', '🟡', '🟣', '🟠'];
const MAX_ROUND_BONUS = 20; // coins por rodada, crescente até esse teto

interface GameState { sequence: string[] }
const GAMES = new Map<string, GameState>(); // key: `${chatId}:${userId}`

function key(chatId: string, userId: string): string {
  return `${chatId}:${userId}`;
}

function randomColor(): string {
  return COLORS[Math.floor(randomFloat() * COLORS.length)]!;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, arg, session, sql, i18n, sender } = ctx;
  const chatId = message.chat.id;
  const gameKey = key(chatId, sender.id);
  const sub = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.simon.help', { cap: String(MAX_ROUND_BONUS) }));
    return;
  }

  if (sub === 'iniciar' || sub === 'start') {
    const sequence = [randomColor()];
    GAMES.set(gameKey, { sequence });
    await session.reply(message, i18n.t('command.simon.started', { sequence: sequence.join(' ') }));
    return;
  }

  if (sub === 'desistir' || sub === 'give-up' || sub === 'quit') {
    if (!GAMES.has(gameKey)) {
      await session.reply(message, i18n.t('command.simon.not_running'));
      return;
    }
    const round = GAMES.get(gameKey)!.sequence.length;
    GAMES.delete(gameKey);
    await session.reply(message, i18n.t('command.simon.gave_up', { round: String(round) }));
    return;
  }

  const state = GAMES.get(gameKey);
  if (state == null) {
    await session.reply(message, usageTip('!simon iniciar', 'Depois repita a sequência mostrada com !simon 🔴🔵🟢'));
    return;
  }

  // Extrai só os emojis de cor válidos da resposta, na ordem em que aparecem.
  const guess = Array.from(arg).filter((ch) => COLORS.includes(ch));

  if (guess.length === 0) {
    await session.reply(message, usageTip('!simon <sequência>', 'Ex: !simon 🔴🔵🟢 — repita a sequência mostrada, na ordem certa.'));
    return;
  }

  const correct = guess.length === state.sequence.length && guess.every((c, i) => c === state.sequence[i]);

  if (!correct) {
    const round = state.sequence.length;
    GAMES.delete(gameKey);
    await session.reply(message, i18n.t('command.simon.wrong', { round: String(round), sequence: state.sequence.join(' ') }));
    return;
  }

  const reward = Math.min(state.sequence.length * 5, MAX_ROUND_BONUS);
  await sql.users.upsert(sender.id);
  await sql.users.addCoins(sender.id, 'default', reward);

  state.sequence.push(randomColor());

  await session.reply(message, i18n.t('command.simon.correct', {
    round: String(state.sequence.length - 1), reward: String(reward), sequence: state.sequence.join(' '),
  }));
}

export const meta = {
  name:          'simon',
  aliases:       ['simon', 'simondiz', 'memoria'],
  description:   'Jogo de memória — repita a sequência de emojis que cresce a cada rodada.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!simon iniciar | <sequência> | desistir',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
