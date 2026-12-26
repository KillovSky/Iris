// Quiz Verdadeiro/Falso em tempo real para grupos.
//
// Subcomandos:
//   !quiz            → inicia nova pergunta (90s para responder)
//   !quiz v | true   → responde Verdadeiro
//   !quiz f | false  → responde Falso
//   !quiz placar     → placar do grupo
//   !quiz help       → ajuda

import type { CommandModule, CommandContext } from '../contracts.js';
import { groupOnlyReply, getAllDialogues, pickRandom } from '../../../utils/dialogue.js';
import type { QueryParam }                    from '../../../contracts/database.js';
import { formatMention }                      from '../../../utils/jid.js';
import { ACTIVE_GAME_HANDLERS }               from '../../../plugins/game-listener/index.js';

interface ParsedQuestion {
  readonly q:        string;
  readonly answer:   boolean;
  readonly category: string;
}

interface ActiveQuiz {
  readonly question:  ParsedQuestion;
  readonly chatId:    string;
  readonly startedAt: number;
  answered:           boolean;
}

const ACTIVE_QUIZZES = new Map<string, ActiveQuiz>();
const QUIZ_TTL       = 90_000;

const QUIZ_TRUE_TOKENS  = new Set(['v', 'verdadeiro', 'true', 'sim', 'yes']);
const QUIZ_FALSE_TOKENS = new Set(['f', 'falso', 'false', 'nao', 'não', 'no']);

// Parser de resposta do banco
//   "Texto|||V|||categoria" ou "Texto|||F|||categoria"

function parseQuestion(response: string): ParsedQuestion | null {
  const parts = response.split('|||');
  if (parts.length < 2) return null;
  const q        = parts[0]?.trim() ?? '';
  const ans      = parts[1]?.trim().toUpperCase();
  const category = parts[2]?.trim() ?? 'geral';
  if (q === "" || (ans !== 'V' && ans !== 'F')) return null;
  return { q, answer: ans === 'V', category };
}

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS quiz_scores (
      uid      TEXT NOT NULL,
      group_id TEXT NOT NULL,
      score    INTEGER NOT NULL DEFAULT 0,
      correct  INTEGER NOT NULL DEFAULT 0,
      wrong    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, group_id)
    )
  `).catch(() => void 0);
}

async function updateScore(uid: string, groupId: string, delta: number, correct: boolean, sql: CommandContext['sql']): Promise<void> {
  const c = correct ? 1 : 0;
  const w = correct ? 0 : 1;
  await sql.general.execute(
    `INSERT INTO quiz_scores(uid,group_id,score,correct,wrong) VALUES(?,?,?,?,?)
     ON CONFLICT(uid,group_id) DO UPDATE SET
       score   = MAX(0, score + ?),
       correct = correct + ?,
       wrong   = wrong   + ?`,
    [
      uid as QueryParam, groupId as QueryParam,
      Math.max(0, delta) as QueryParam, c as QueryParam, w as QueryParam,
      delta as QueryParam, c as QueryParam, w as QueryParam,
    ],
  ).catch(() => void 0);
}

async function getScoreboard(groupId: string, ctx: CommandContext): Promise<{ uid: string; score: number; correct: number; wrong: number }[]> {
  const rows = await ctx.sql.general.query(
    'SELECT uid, score, correct, wrong FROM quiz_scores WHERE group_id=? ORDER BY score DESC LIMIT 10',
    [groupId as QueryParam],
  ).catch(() => []);
  return rows as { uid: string; score: number; correct: number; wrong: number }[];
}

async function startQuiz(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, sql } = ctx;
  const chatId = message.chat.id;
  const lang   = i18n.defaultLocale;

  if (ACTIVE_QUIZZES.has(chatId)) {
    const cur = ACTIVE_QUIZZES.get(chatId)!;
    await session.reply(message, i18n.t('command.quiz.already_active', { q: cur.question.q }));
    return;
  }

  await initTable(ctx);

  // Busca pergunta aleatória do banco
  const rows = await getAllDialogues(sql, 'quiz', 'question', lang);
  const picked = pickRandom(rows);
  if (picked == null) {
    await session.reply(message, i18n.t('messaging.error'));
    return;
  }
  const question = parseQuestion(picked.response);
  if (question == null) {
    await session.reply(message, i18n.t('messaging.error'));
    return;
  }

  const quiz: ActiveQuiz = { question, chatId, startedAt: Date.now(), answered: false };
  ACTIVE_QUIZZES.set(chatId, quiz);
  ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);

  const cat = question.category !== "" ? ` [${question.category}]` : '';
  await session.reply(message, i18n.t('command.quiz.question', { q: question.q, cat }));

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  setTimeout(async () => {
    const cur = ACTIVE_QUIZZES.get(chatId);
    if (cur?.startedAt === quiz.startedAt && !cur.answered) {
      ACTIVE_QUIZZES.delete(chatId);
      ACTIVE_GAME_HANDLERS.delete(chatId);
      const emoji = question.answer ? '✅' : '❌';
      await session.sendText(chatId,
        i18n.t('command.quiz.timeout', { answer: `${emoji} ${question.answer ? 'Verdadeiro' : 'Falso'}` })
      ).catch(() => null);
    }
  }, QUIZ_TTL);
}

/**
 * Núcleo de resolução da resposta - compartilhado entre o comando `!quiz v|f` e a resposta "solta" sem
 * prefixo (`handleRawAnswer`, via `ACTIVE_GAME_HANDLERS`).
 */
async function resolveQuizAnswer(
  chatId: string, userId: string, userAnswer: boolean,
  session: CommandContext['session'], i18n: CommandContext['i18n'], sql: CommandContext['sql'],
): Promise<boolean> {
  const quiz = ACTIVE_QUIZZES.get(chatId);
  if (quiz == null || quiz.answered) return false;

  quiz.answered = true;
  ACTIVE_QUIZZES.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);

  const correct = userAnswer === quiz.question.answer;
  const delta   = correct ? 2 : -1;
  await updateScore(userId, chatId, delta, correct, sql);

  const emoji      = quiz.question.answer ? '✅' : '❌';
  const realAnswer = `${emoji} ${quiz.question.answer ? 'Verdadeiro' : 'Falso'}`;

  await session.sendText(chatId,
    i18n.t(correct ? 'command.quiz.correct' : 'command.quiz.wrong', {
      user: formatMention(userId), answer: realAnswer, pts: correct ? '+2' : '-1',
    }),
    { mentions: [userId] },
  ).catch(() => void 0);
  return true;
}

async function answerQuiz(ctx: CommandContext, userAnswer: boolean): Promise<void> {
  const { message, session, i18n, sql } = ctx;
  const handled = await resolveQuizAnswer(message.chat.id, message.sender.id, userAnswer, session, i18n, sql);
  if (!handled) await session.reply(message, i18n.t('command.quiz.no_active'));
}

/**
 * Resposta "solta" (sem `!quiz` na frente) - registrada em `ACTIVE_GAME_HANDLERS` enquanto há pergunta
 * ativa no grupo.
 */
async function handleRawAnswer(
  chatId: string, userId: string, answer: string, extras: Record<string, unknown>,
): Promise<boolean> {
  const norm = answer.trim().toLowerCase();
  const userAnswer = QUIZ_TRUE_TOKENS.has(norm) ? true : QUIZ_FALSE_TOKENS.has(norm) ? false : null;
  if (userAnswer == null) return false;

  const session = extras['session'] as CommandContext['session'];
  const i18n    = extras['i18n']    as CommandContext['i18n'];
  const sql     = extras['sql']     as CommandContext['sql'];
  return resolveQuizAnswer(chatId, userId, userAnswer, session, i18n, sql);
}

async function showScoreboard(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  await initTable(ctx);
  const rows = await getScoreboard(message.chat.id, ctx);
  if (rows.length === 0) { await session.reply(message, i18n.t('command.quiz.scoreboard_empty')); return; }

  const MEDAL: Record<number, string> = { 1: '🏆', 2: '🥇', 3: '🥈' };
  const lines = rows.map((r, i) =>
    `${MEDAL[i + 1] ?? `${i + 1}.`} ${formatMention(r.uid)} — *${r.score}pts* ✅${r.correct} ❌${r.wrong}`
  );
  await session.replyWithMentions(message,
    i18n.t('command.quiz.scoreboard_header', { entries: lines.join('\n') }),
    rows.map((r) => r.uid),
  );
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, await groupOnlyReply(ctx.sql, i18n)); return;
  }

  const sub = args[0]?.toLowerCase();

  switch (sub) {
    case 'v': case 'verdadeiro': case 'true':  case 'sim': case 'yes':
      await answerQuiz(ctx, true);  break;
    case 'f': case 'falso':     case 'false': case 'nao': case 'no':
      await answerQuiz(ctx, false); break;
    case 'placar': case 'score': case 'ranking':
      await showScoreboard(ctx);    break;
    case '--help': case 'help':
      await session.reply(message, i18n.t('command.quiz.help')); break;
    default:
      await startQuiz(ctx);
  }
}

export const meta = {
  name:          'quiz',
  aliases:       ['quiz', 'trivia', 'pergunta', 'vof'],
  description:   'Quiz Verdadeiro/Falso em tempo real — responda antes que o tempo acabe.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!quiz | !quiz v | !quiz f | !quiz placar',
  category:      'games',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
