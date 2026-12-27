// Pedra, papel e tesoura contra o bot.
//
// Uso:
//   !pedra         → joga pedra
//   !papel         → joga papel
//   !tesoura       → joga tesoura
//   !jokenpo       → escolhe aleatório (modo sorte)
//   !jokenpo pedra → joga pedra
import type { CommandModule, CommandContext } from '../contracts.js';
import { getAllDialogues, pickRandom }         from '../../../utils/dialogue.js';
import { randomFloat } from '../../../utils/numbers.js';

type Move = 'pedra' | 'papel' | 'tesoura';
const MOVES: Move[] = ['pedra', 'papel', 'tesoura'];

const EMOJIS: Record<Move, string> = {
  pedra: '🪨', papel: '📄', tesoura: '✂️',
};

const ALIASES: Record<string, Move> = {
  pedra: 'pedra', rock: 'pedra', stone: 'pedra', p: 'pedra',
  papel: 'papel', paper: 'papel', pa: 'papel',
  tesoura: 'tesoura', scissors: 'tesoura', t: 'tesoura', tesora: 'tesoura',
};

function beats(a: Move, b: Move): boolean {
  return (a === 'pedra' && b === 'tesoura') ||
         (a === 'papel' && b === 'pedra')   ||
         (a === 'tesoura' && b === 'papel');
}

function pick<T>(arr: T[]): T { return arr[Math.floor(randomFloat() * arr.length)]!; }

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n } = ctx;
  const userId = message.sender.id;
  const lang   = i18n.defaultLocale;

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.jokenpo.help'));
    return;
  }

  const cmdUsed     = message.body?.split(' ')[0]?.replace(/^[!/]/, '').toLowerCase() ?? '';
  const fromCmd     = ALIASES[cmdUsed];
  const fromArg     = ALIASES[ctx.argl[0]?.toLowerCase() ?? ''];
  const playerMove: Move = fromCmd ?? fromArg ?? pick(MOVES);
  const botMove: Move    = pick(MOVES);

  const pEmoji = EMOJIS[playerMove];
  const bEmoji = EMOJIS[botMove];

  let result: 'win' | 'lose' | 'draw';
  let coinsDelta = 0;
  let suffix = '';

  if (playerMove === botMove) {
    result = 'draw';
  } else if (beats(playerMove, botMove)) {
    result = 'win';
    coinsDelta = 5;
    suffix = ' *+5 coins* 💰';
  } else {
    result = 'lose';
    coinsDelta = -2;
    suffix = ' *-2 coins* 😬';
  }

  // Busca mensagem de resultado no banco
  const rows       = await getAllDialogues(sql, 'jokenpo', result, lang);
  const resultLine = (pickRandom(rows)?.response ?? '...') + suffix;

  // Aplica coins
  if (coinsDelta !== 0) {
    try {
      await sql.users.upsert(userId, 'default');
      await sql.general.execute(
        `UPDATE users SET coins = MAX(0, coins + ?), updated_at = strftime('%s','now') WHERE id = ? AND server = ?`,
        [coinsDelta, userId, 'default'],
      );
    } catch { /* não bloqueia o jogo */ }
  }

  await session.reply(message, i18n.t('command.jokenpo.result', {
    p_emoji: pEmoji, b_emoji: bEmoji, player: playerMove, bot: botMove, result_line: resultLine,
  }));
}

export const meta = {
  name:        'Jokenpô',
  aliases:     ['jokenpo','jokenpô','janken','rps','pedra','papel','tesoura',
                'scissors'],
  description: 'Pedra, papel e tesoura! !pedra / !papel / !tesoura ou !jokenpo.',
  usage:       '!pedra | !papel | !tesoura | !jokenpo [jogada]',
  requiredLevel: 'user' as const,
  category:    'games',
} as const;

export default { handler, meta } satisfies CommandModule;
