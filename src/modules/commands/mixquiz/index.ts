// Jogo: "qual a mistura?".
//
//   !mixquiz [rodadas]    começa uma partida de 1 a 10 rodadas (padrão 3)
//   !mixquiz dica         revela um dos emojis (a rodada vale metade)
//   !mixquiz pular        pula a rodada
//   !mixquiz parar        encerra e mostra o placar
//   !mixquiz 😀🔥          palpite explícito, avisa quando erra

import type { CommandModule, CommandContext } from '../contracts.js';
import { ACTIVE_GAME_HANDLERS }               from '../../../plugins/game-listener/index.js';
import { formatMention }                      from '../../../utils/jid.js';
import {
  extractEmojis, fetchMix, fromKey, randomPair, resolveKey, type KitchenPair,
} from '../emojimix/kitchen.js';
import { orElse } from '../../../utils/or-else.js';
import { background } from '../../../utils/background.js';

const ROUND_TIMEOUT_MS = 90_000;
const REWARD           = 100;
const WINNER_BONUS     = 50;
const DEFAULT_ROUNDS   = 3;
const MAX_ROUNDS       = 10;

interface Quiz {
  readonly total:     number;
  readonly startedBy: string;
  round:              number;
  pair:               KitchenPair;
  hintUsed:           boolean;
  timer:              NodeJS.Timeout | null;
  readonly scores:    Map<string, number>;
}

const QUIZZES = new Map<string, Quiz>();

type Env = Pick<CommandContext, 'session' | 'sql' | 'i18n'> & { chatId: string };

function emojisOf(pair: KitchenPair): [string, string] {
  return [fromKey(pair.left), fromKey(pair.right)];
}

function guessMatches(pair: KitchenPair, text: string): boolean {
  const keys = new Set(extractEmojis(text).map((e) => resolveKey(e)).filter((k): k is string => k != null));
  return keys.has(pair.left) && keys.has(pair.right);
}

function clearTimer(quiz: Quiz): void {
  if (quiz.timer != null) { clearTimeout(quiz.timer); quiz.timer = null; }
}

function stop(chatId: string): Quiz | undefined {
  const quiz = QUIZZES.get(chatId);
  if (quiz != null) clearTimer(quiz);
  QUIZZES.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);
  return quiz;
}

async function scoreboard(env: Env, quiz: Quiz, headerKey: string): Promise<void> {
  const { session, i18n, chatId } = env;
  const ranking = [...quiz.scores.entries()].sort((a, b) => b[1] - a[1]);
  const lines   = ranking.map(([user, points], i) => `${['🥇', '🥈', '🥉'][i] ?? '▫️'} ${formatMention(user)}: ${String(points)}`);
  const text = `${i18n.t(headerKey)}\n\n${orElse(lines.join('\n'), i18n.t('command.mixquiz.nobody'))}`;
  await session.sendText(chatId, text, { mentions: ranking.map(([user]) => user) });

  const winner = ranking[0];
  if (winner != null && quiz.total >= 2 && (ranking[1] == null || winner[1] > ranking[1][1])) {
    await env.sql.users.upsert(winner[0]);
    await env.sql.users.addCoins(winner[0], 'default', WINNER_BONUS);
    await session.sendText(chatId, i18n.t('command.mixquiz.bonus', { user: formatMention(winner[0]), reward: String(WINNER_BONUS) }), { mentions: [winner[0]] });
  }
}

async function nextRound(env: Env, quiz: Quiz): Promise<void> {
  const { session, i18n, chatId } = env;
  if (quiz.round >= quiz.total) {
    stop(chatId);
    await scoreboard(env, quiz, 'command.mixquiz.final');
    return;
  }
  quiz.round++;
  quiz.pair     = randomPair();
  quiz.hintUsed = false;

  try {
    const image = await fetchMix(quiz.pair);
    await session.sendMedia(chatId, image, {
      mimetype: 'image/png',
      caption:  i18n.t('command.mixquiz.round', { n: String(quiz.round), total: String(quiz.total) }),
    });
  } catch {
    stop(chatId);
    await session.sendText(chatId, i18n.t('command.mixquiz.fetch_failed'));
    return;
  }

  clearTimer(quiz);
  quiz.timer = setTimeout(() => { background(timeout(env, quiz)); }, ROUND_TIMEOUT_MS);
  quiz.timer.unref();
}

async function timeout(env: Env, quiz: Quiz): Promise<void> {
  if (QUIZZES.get(env.chatId) !== quiz) return;
  const [a, b] = emojisOf(quiz.pair);
  await env.session.sendText(env.chatId, env.i18n.t('command.mixquiz.timeout', { a, b }));
  await nextRound(env, quiz);
}

async function award(env: Env, quiz: Quiz, userId: string): Promise<void> {
  const reward = quiz.hintUsed ? REWARD / 2 : REWARD;
  clearTimer(quiz);
  await env.sql.users.upsert(userId);
  await env.sql.users.addCoins(userId, 'default', reward);
  quiz.scores.set(userId, (quiz.scores.get(userId) ?? 0) + 1);
  const [a, b] = emojisOf(quiz.pair);
  await env.session.sendText(env.chatId, env.i18n.t('command.mixquiz.correct', { user: formatMention(userId), a, b, reward: String(reward) }), { mentions: [userId] });
  await nextRound(env, quiz);
}

/** Resposta sem prefixo: só reage a um palpite correto. */
async function handleRawAnswer(chatId: string, userId: string, answer: string, extras: Record<string, unknown>): Promise<boolean> {
  const quiz = QUIZZES.get(chatId);
  if (quiz == null || !guessMatches(quiz.pair, answer)) return false;
  await award({ chatId, session: extras['session'] as Env['session'], sql: extras['sql'] as Env['sql'], i18n: extras['i18n'] as Env['i18n'] }, quiz, userId);
  return true;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, sender } = ctx;
  const chatId = message.chat.id;
  const env: Env = { chatId, session, sql, i18n };
  const first = (args[0] ?? '').toLowerCase();

  if (!message.chat.isGroup) { await session.reply(message, i18n.t('command.mixquiz.group_only')); return; }

  if (first === 'help' || first === 'ajuda') { await session.reply(message, i18n.t('command.mixquiz.help', { reward: String(REWARD) })); return; }

  const quiz = QUIZZES.get(chatId);

  if (first === 'parar' || first === 'stop' || first === 'fim') {
    if (quiz == null) { await session.reply(message, i18n.t('command.mixquiz.not_running')); return; }
    stop(chatId);
    await scoreboard(env, quiz, 'command.mixquiz.stopped');
    return;
  }

  if (first === 'pular' || first === 'skip') {
    if (quiz == null) { await session.reply(message, i18n.t('command.mixquiz.not_running')); return; }
    const [a, b] = emojisOf(quiz.pair);
    await session.reply(message, i18n.t('command.mixquiz.skipped', { a, b }));
    clearTimer(quiz);
    await nextRound(env, quiz);
    return;
  }

  if (first === 'dica' || first === 'hint') {
    if (quiz == null) { await session.reply(message, i18n.t('command.mixquiz.not_running')); return; }
    quiz.hintUsed = true;
    const [a] = emojisOf(quiz.pair);
    await session.reply(message, i18n.t('command.mixquiz.hint', { a }));
    return;
  }

  // Palpite explícito
  if (extractEmojis(args.join(' ')).length > 0) {
    if (quiz == null) { await session.reply(message, i18n.t('command.mixquiz.not_running')); return; }
    if (guessMatches(quiz.pair, args.join(' '))) await award(env, quiz, sender.id);
    else await session.reply(message, i18n.t('command.mixquiz.wrong'));
    return;
  }

  if (quiz != null) { await session.reply(message, i18n.t('command.mixquiz.already_running')); return; }

  const requested = Number(first);
  const total = Number.isFinite(requested) && requested >= 1 ? Math.min(MAX_ROUNDS, Math.floor(requested)) : DEFAULT_ROUNDS;
  const created: Quiz = { total, startedBy: sender.id, round: 0, pair: randomPair(), hintUsed: false, timer: null, scores: new Map() };
  QUIZZES.set(chatId, created);
  ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);
  await session.reply(message, i18n.t('command.mixquiz.started', { total: String(total), seconds: String(ROUND_TIMEOUT_MS / 1000) }));
  await nextRound(env, created);
}

export const meta = {
  name:          'mixquiz',
  aliases:       ['mixquiz', 'quizmix', 'qualmix', 'adivinhamix'],
  description:   'Jogo: descubra os dois emojis que formam a mistura do Emoji Kitchen.',
  requiredLevel: 'user' as const,
  usage:         '!mixquiz [rodadas] | !mixquiz dica | !mixquiz pular | !mixquiz parar',
  category:      'games',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
