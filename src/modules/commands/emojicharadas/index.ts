// `!emojicharadas` - charadas de emoji.
//
// Uso:
//   !emojicharadas iniciar     → sorteia uma charada
//   !emojicharadas <resposta>  → tenta adivinhar (ou só digite a resposta solta)
//   !emojicharadas dica        → revela a primeira letra (só uma vez)
//   !emojicharadas cancelar    → cancela e revela a resposta (mod+ ou quem iniciou)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { ACTIVE_GAME_HANDLERS } from '../../../plugins/game-listener/index.js';
import { formatMention }       from '../../../utils/jid.js';
import { randomFloat } from '../../../utils/numbers.js';

interface Charade { readonly emoji: string; readonly answers: string[] }

// Banco pequeno de propósito - crescer é só adicionar linhas, sem tocar em mais nada.
const BANK: Charade[] = [
  { emoji: '🦁👑', answers: ['rei leao', 'o rei leao', 'rei leão'] },
  { emoji: '🕷️👨', answers: ['homem aranha', 'homem-aranha'] },
  { emoji: '🧊👸', answers: ['frozen', 'frozen 2'] },
  { emoji: '🦈', answers: ['tubarao', 'tubarão'] },
  { emoji: '🏠🎈', answers: ['up altas aventuras', 'up'] },
  { emoji: '🐟🔍', answers: ['procurando nemo'] },
  { emoji: '🍫🏭', answers: ['a fantastica fabrica de chocolate', 'charlie e a fabrica de chocolate'] },
  { emoji: '🧙‍♂️💍', answers: ['senhor dos aneis', 'o senhor dos aneis'] },
  { emoji: '🚗⚡', answers: ['carros', 'relampago mcqueen'] },
  { emoji: '👻🚫', answers: ['caça-fantasmas', 'caca fantasmas', 'ghostbusters'] },
  { emoji: '🦖🏝️', answers: ['jurassic park', 'parque dos dinossauros'] },
  { emoji: '🐝🎬', answers: ['bee movie'] },
];

interface Round { readonly charade: Charade; readonly startedBy: string; hintUsed: boolean }
const ROUNDS = new Map<string, Round>();

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/**
 * Resposta "solta" (sem `!emojicharadas` na frente) - registrada em `ACTIVE_GAME_HANDLERS` enquanto há
 * charada ativa no grupo.
 */
async function handleRawAnswer(
  chatId: string, userId: string, answer: string, extras: Record<string, unknown>,
): Promise<boolean> {
  const round = ROUNDS.get(chatId);
  if (round == null) return false;
  const guess = normalize(answer);
  if (!round.charade.answers.some((a) => normalize(a) === guess)) return false;

  const session = extras['session'] as CommandContext['session'];
  const sql     = extras['sql']     as CommandContext['sql'];
  const i18n    = extras['i18n']    as CommandContext['i18n'];

  ROUNDS.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);
  const reward = round.hintUsed ? 50 : 100;
  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, 'default', reward);

  await session.sendText(chatId, i18n.t('command.emojicharadas.correct_raw', {
    user: formatMention(userId), answer: round.charade.answers[0] ?? '?', reward: String(reward),
  }), { mentions: [userId] }).catch(() => void 0);
  return true;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, arg, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.emojicharadas.help'));
    return;
  }

  if (sub === 'iniciar' || sub === 'start') {
    if (ROUNDS.has(chatId)) {
      await session.reply(message, i18n.t('command.emojicharadas.already_running'));
      return;
    }
    const charade = BANK[Math.floor(randomFloat() * BANK.length)]!;
    ROUNDS.set(chatId, { charade, startedBy: sender.id, hintUsed: false });
    ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);
    await session.reply(message, i18n.t('command.emojicharadas.started', { emoji: charade.emoji }));
    return;
  }

  if (sub === 'dica' || sub === 'hint') {
    const round = ROUNDS.get(chatId);
    if (round == null) {
      await session.reply(message, i18n.t('command.emojicharadas.not_running'));
      return;
    }
    if (round.hintUsed) {
      await session.reply(message, i18n.t('command.emojicharadas.hint_used'));
      return;
    }
    round.hintUsed = true;
    const firstLetter = (round.charade.answers[0] ?? '?')[0]?.toUpperCase() ?? '?';
    await session.reply(message, i18n.t('command.emojicharadas.hint', { letter: firstLetter }));
    return;
  }

  if (sub === 'cancelar' || sub === 'cancel') {
    const round = ROUNDS.get(chatId);
    if (round == null) {
      await session.reply(message, i18n.t('command.emojicharadas.not_running'));
      return;
    }
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (sender.id !== round.startedBy && !isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    ROUNDS.delete(chatId);
    ACTIVE_GAME_HANDLERS.delete(chatId);
    await session.reply(message, i18n.t('command.emojicharadas.cancelled', { answer: round.charade.answers[0] ?? '?' }));
    return;
  }

  const round = ROUNDS.get(chatId);
  if (round == null) {
    await session.reply(message, usageTip('!emojicharadas iniciar', 'Depois tente adivinhar com !emojicharadas <resposta>'));
    return;
  }

  const guess = normalize(arg);
  if (!round.charade.answers.some((a) => normalize(a) === guess)) {
    await session.reply(message, i18n.t('command.emojicharadas.wrong'));
    return;
  }

  ROUNDS.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);
  const reward = round.hintUsed ? 50 : 100;
  await sql.users.upsert(sender.id);
  await sql.users.addCoins(sender.id, 'default', reward);

  await session.reply(message, i18n.t('command.emojicharadas.correct', {
    answer: round.charade.answers[0] ?? '?', reward: String(reward),
  }));
}

export const meta = {
  name:          'emojicharadas',
  aliases:       ['emojicharadas', 'emojiquiz', 'charadaemoji'],
  description:   'A Íris sorteia uma charada de emoji (filme/expressão) — o primeiro a adivinhar ganha coins.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!emojicharadas iniciar | <resposta> | dica | cancelar',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
