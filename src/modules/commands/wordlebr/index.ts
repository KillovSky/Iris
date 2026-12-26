// `!wordlebr <palavra>` - clone do Wordle em português.
import type { CommandContext } from '../contracts.js';
import { ACTIVE_GAME_HANDLERS } from '../../../plugins/game-listener/index.js';

// Lista curada de palavras de 5 letras (sem acento, minúsculas) - pequena de
// propósito; crescer essa lista é trivial e não exige nenhuma outra mudança.
const WORDS = [
  'aroma', 'carta', 'dedos', 'fatia', 'gelar', 'harpa',
  'idade', 'jogar', 'manga', 'nariz', 'pomar', 'quero',
  'ratos', 'sabor', 'vazio', 'zebra', 'abrir',
  'couro', 'dobra', 'estar', 'feliz', 'girar',
].filter((w) => w.length === 5);

const MAX_ATTEMPTS = 6;

function normalize(word: string): string {
  return word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Hash simples e determinístico só pra escolher o índice da palavra do dia. */
function dailyIndex(seed: string, max: number): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % max;
}

function wordOfTheDay(chatId: string): string {
  return WORDS[dailyIndex(`${todayKey()}:${chatId}`, WORDS.length)] ?? 'aroma';
}

function feedback(guess: string, answer: string): string {
  const result = new Array<string>(guess.length).fill('⬜');
  const answerLetters = answer.split('');
  const used = new Array<boolean>(answer.length).fill(false);

  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === answerLetters[i]) { result[i] = '🟩'; used[i] = true; }
  }
  for (let i = 0; i < guess.length; i++) {
    if (result[i] === '🟩') continue;
    const idx = answerLetters.findIndex((l, j) => used[j] !== true && l === guess[i]);
    if (idx !== -1) { result[i] = '🟨'; used[idx] = true; }
  }
  return result.join('');
}

// Estado em memória: partidas de hoje por grupo (zera naturalmente quando o
// processo reinicia - pior caso, alguém ganha uma tentativa extra, sem risco real).
const attemptsToday = new Map<string, { date: string; attempts: Record<string, string[]> }>();

function getState(chatId: string): { date: string; attempts: Record<string, string[]> } {
  const today = todayKey();
  const state = attemptsToday.get(chatId);
  if (state?.date !== today) {
    const fresh = { date: today, attempts: {} };
    attemptsToday.set(chatId, fresh);
    return fresh;
  }
  return state;
}

type GuessResult =
  | { readonly ok: false; readonly reason: 'invalid_length' }
  | { readonly ok: false; readonly reason: 'no_attempts_left' }
  | { readonly ok: true;  readonly won: boolean; readonly history: string; readonly remaining: number; readonly answer: string; readonly tries: number };

/** Núcleo PURO de processamento de tentativa - sem I/O, sem enviar mensagem. */
function processGuess(chatId: string, userId: string, guessRaw: string): GuessResult {
  const answer = normalize(wordOfTheDay(chatId));
  const guess  = normalize(guessRaw);

  if (guess.length !== answer.length || !/^[a-z]+$/.test(guess)) {
    return { ok: false, reason: 'invalid_length' };
  }

  const state = getState(chatId);
  const userAttempts = state.attempts[userId] ?? [];
  if (userAttempts.length >= MAX_ATTEMPTS) {
    return { ok: false, reason: 'no_attempts_left' };
  }

  userAttempts.push(guess);
  state.attempts[userId] = userAttempts;

  const history = userAttempts.map((g) => `${feedback(g, answer)} ${g.toUpperCase()}`).join('\n');
  const won     = guess === answer;

  return { ok: true, won, history, remaining: MAX_ATTEMPTS - userAttempts.length, answer, tries: userAttempts.length };
}

/** Resposta sem prefixo, registrada em `ACTIVE_GAME_HANDLERS` após o primeiro jogo do dia. */
async function handleRawAnswer(
  chatId: string, userId: string, answer: string, extras: Record<string, unknown>,
): Promise<boolean> {
  if (!/^[a-zà-ú]{5}$/i.test(answer.trim())) return false; // não parece nem tentativa de palavra
  const result = processGuess(chatId, userId, answer);
  if (!result.ok) return result.reason === 'no_attempts_left'; // já esgotou tentativas — nada a fazer, mas era uma tentativa válida

  const session = extras['session'] as CommandContext['session'];
  const i18n    = extras['i18n']    as CommandContext['i18n'];

  if (result.won) {
    await session.sendText(chatId, i18n.t('command.wordlebr.won', {
      history: result.history, tries: String(result.tries),
    })).catch(() => void 0);
  } else if (result.remaining <= 0) {
    await session.sendText(chatId, i18n.t('command.wordlebr.lost', { history: result.history, answer: result.answer })).catch(() => void 0);
  } else {
    await session.sendText(chatId, i18n.t('command.wordlebr.attempt', {
      history: result.history, remaining: String(result.remaining),
    })).catch(() => void 0);
  }
  return true;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, arg, session, i18n, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const guessRaw = arg.trim();

  if (guessRaw === '' || guessRaw.toLowerCase() === 'ajuda' || guessRaw.toLowerCase() === '--help') {
    await session.reply(message, i18n.t('command.wordlebr.help', { length: '5', attempts: String(MAX_ATTEMPTS) }));
    return;
  }

  // Primeira tentativa do dia neste grupo - habilita responder solto (sem
  // !wordlebr) daqui pra frente, hoje, nesse grupo. Ver nota de escopo no
  // topo do arquivo.
  ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);

  const result = processGuess(chatId, sender.id, guessRaw);
  if (!result.ok) {
    if (result.reason === 'invalid_length') {
      await session.reply(message, i18n.t('command.wordlebr.invalid_length', { length: '5' }));
    } else {
      await session.reply(message, i18n.t('command.wordlebr.no_attempts_left', { answer: normalize(wordOfTheDay(chatId)) }));
    }
    return;
  }

  if (result.won) {
    await session.reply(message, i18n.t('command.wordlebr.won', {
      history: result.history, tries: String(result.tries),
    }));
    return;
  }

  if (result.remaining <= 0) {
    await session.reply(message, i18n.t('command.wordlebr.lost', { history: result.history, answer: result.answer }));
    return;
  }

  await session.reply(message, i18n.t('command.wordlebr.attempt', {
    history: result.history, remaining: String(result.remaining),
  }));
}

export const meta = {
  name:          'wordlebr',
  aliases:       ['wordlebr', 'wordle-br', 'termobr'],
  description:   'Clone do Wordle em português — palavra de 5 letras nova todo dia, 6 tentativas.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!wordlebr <palavra>',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
