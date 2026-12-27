// `!speedrunmath` - corrida de matemática.
//
// Uso:
//   !speedrunmath iniciar [facil|medio|dificil]   → gera a conta
//   !speedrunmath <numero>                         → tenta responder (ou só digite o número solto)
//   !speedrunmath cancelar                          → cancela (mod+ ou quem iniciou)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { ACTIVE_GAME_HANDLERS } from '../../../plugins/game-listener/index.js';
import { formatMention }       from '../../../utils/jid.js';
import { randomFloat } from '../../../utils/numbers.js';

type Difficulty = 'facil' | 'medio' | 'dificil';

interface Round { readonly answer: number; readonly expression: string; readonly reward: number; readonly startedBy: string; readonly startedAt: number }

const ROUNDS = new Map<string, Round>();
const ROUND_TIMEOUT_MS = 60_000;

function randInt(min: number, max: number): number {
  return Math.floor(randomFloat() * (max - min + 1)) + min;
}

/**
 * Resposta "solta" (sem `!speedrunmath` na frente) - registrada em `ACTIVE_GAME_HANDLERS` enquanto há
 * conta ativa no grupo.
 */
async function handleRawAnswer(
  chatId: string, userId: string, answer: string, extras: Record<string, unknown>,
): Promise<boolean> {
  const round = ROUNDS.get(chatId);
  if (round == null) return false;
  if (!/^-?\d+$/.test(answer.trim())) return false; // não parece nem tentativa de número — ignora
  const guess = Number(answer.trim());
  if (guess !== round.answer) return true; // errou — não reage (evita spam), mas era claramente uma tentativa

  const session = extras['session'] as CommandContext['session'];
  const sql     = extras['sql']     as CommandContext['sql'];
  const i18n    = extras['i18n']    as CommandContext['i18n'];

  ROUNDS.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);
  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, 'default', round.reward);

  await session.sendText(chatId, i18n.t('command.speedrunmath.correct_raw', {
    user: formatMention(userId), expression: round.expression, answer: String(round.answer), reward: String(round.reward),
  }), { mentions: [userId] }).catch(() => void 0);
  return true;
}

function generate(difficulty: Difficulty): { expression: string; answer: number; reward: number } {
  if (difficulty === 'facil') {
    const a = randInt(1, 20), b = randInt(1, 20);
    const op = randomFloat() < 0.5 ? '+' : '-';
    return { expression: `${a} ${op} ${b}`, answer: op === '+' ? a + b : a - b, reward: 50 };
  }
  if (difficulty === 'dificil') {
    const a = randInt(2, 12), b = randInt(2, 12), c = randInt(1, 50);
    return { expression: `${a} * ${b} + ${c}`, answer: a * b + c, reward: 200 };
  }
  const a = randInt(2, 15), b = randInt(2, 15);
  const op = randomFloat() < 0.5 ? '*' : '+';
  return { expression: `${a} ${op} ${b}`, answer: op === '*' ? a * b : a + b, reward: 100 };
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
    await session.reply(message, i18n.t('command.speedrunmath.help', { seconds: String(ROUND_TIMEOUT_MS / 1000) }));
    return;
  }

  const existing = ROUNDS.get(chatId);
  if (existing != null && Date.now() - existing.startedAt > ROUND_TIMEOUT_MS) {
    ROUNDS.delete(chatId);
  }

  if (sub === 'iniciar' || sub === 'start') {
    if (ROUNDS.has(chatId)) {
      await session.reply(message, i18n.t('command.speedrunmath.already_running'));
      return;
    }
    const diffArg = (args[1] ?? 'medio').toLowerCase();
    const difficulty: Difficulty = diffArg === 'facil' || diffArg === 'dificil' ? diffArg : 'medio';
    const { expression, answer, reward } = generate(difficulty);

    ROUNDS.set(chatId, { answer, expression, reward, startedBy: sender.id, startedAt: Date.now() });
    ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);
    await session.reply(message, i18n.t('command.speedrunmath.started', {
      expression, reward: String(reward), seconds: String(ROUND_TIMEOUT_MS / 1000),
    }));
    return;
  }

  if (sub === 'cancelar' || sub === 'cancel') {
    const round = ROUNDS.get(chatId);
    if (round == null) {
      await session.reply(message, i18n.t('command.speedrunmath.not_running'));
      return;
    }
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (sender.id !== round.startedBy && !isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    ROUNDS.delete(chatId);
    ACTIVE_GAME_HANDLERS.delete(chatId);
    await session.reply(message, i18n.t('command.speedrunmath.cancelled', { answer: String(round.answer) }));
    return;
  }

  const round = ROUNDS.get(chatId);
  if (round == null) {
    await session.reply(message, usageTip('!speedrunmath iniciar [facil|medio|dificil]', 'Depois responda com !speedrunmath <numero>'));
    return;
  }

  const guess = Number(sub);
  if (!Number.isFinite(guess)) {
    await session.reply(message, i18n.t('command.speedrunmath.invalid_guess'));
    return;
  }

  if (guess !== round.answer) {
    await session.reply(message, i18n.t('command.speedrunmath.wrong'));
    return;
  }

  ROUNDS.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);
  await sql.users.upsert(sender.id);
  await sql.users.addCoins(sender.id, 'default', round.reward);

  await session.reply(message, i18n.t('command.speedrunmath.correct', {
    expression: round.expression, answer: String(round.answer), reward: String(round.reward),
  }));
}

export const meta = {
  name:          'speedrunmath',
  aliases:       ['speedrunmath', 'mathrace', 'contarapida'],
  description:   'Corrida de matemática — o primeiro a acertar a conta ganha coins.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!speedrunmath iniciar [facil|medio|dificil] | <numero> | cancelar',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
