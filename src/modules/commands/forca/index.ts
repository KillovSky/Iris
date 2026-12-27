// Jogo da Forca com palavras carregadas do banco de diálogos. category=forca;
// trigger=nome_da_categoria; response=palavra
//
// Uso:
//   !forca             → inicia jogo (categoria aleatória)
//   !forca animais     → categoria específica
//   !forca a           → tenta a letra "a"
//   !forca sair        → abandona o jogo atual
//   !forca status      → mostra o estado atual
import type { CommandModule, CommandContext } from '../contracts.js';
import { getAllDialogues, getCategoryTriggers, pickRandom } from '../../../utils/dialogue.js';
import { orElse } from '../../../utils/or-else.js';

const STAGES = [
  '```\n  +---+\n  |   |\n      |\n      |\n      |\n      |\n=========```',
  '```\n  +---+\n  |   |\n  O   |\n      |\n      |\n      |\n=========```',
  '```\n  +---+\n  |   |\n  O   |\n  |   |\n      |\n      |\n=========```',
  '```\n  +---+\n  |   |\n  O   |\n /|   |\n      |\n      |\n=========```',
  '```\n  +---+\n  |   |\n  O   |\n /|\\  |\n      |\n      |\n=========```',
  '```\n  +---+\n  |   |\n  O   |\n /|\\  |\n /    |\n      |\n=========```',
  '```\n  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n      |\n=========```',
];

const MAX_ERRORS = STAGES.length - 1;

interface GameState {
  word:      string;
  hidden:    string[];
  guessed:   Set<string>;
  errors:    number;
  chatId:    string;
  startedBy: string;
  category:  string;
}

const games = new Map<string, GameState>();

function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function buildHidden(word: string, guessed: Set<string>): string {
  return word.split('').map((c) => (guessed.has(normalize(c)) ? c : '_')).join(' ');
}

function isComplete(word: string, guessed: Set<string>): boolean {
  return word.split('').every((c) => guessed.has(normalize(c)));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, sql } = ctx;
  const chatId = message.chat.id;
  const userId = message.sender.id;
  const sub    = ctx.argl[0]?.toLowerCase() ?? '';
  const lang   = i18n.defaultLocale;

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.forca.help'));
    return;
  }

  // Ver status
  if (sub === 'status' || sub === 'estado' || sub === 'ver') {
    const g = games.get(chatId);
    if (g == null) {
      await session.reply(message, i18n.t('command.forca.no_game'));
      return;
    }
    await session.reply(message, i18n.t('command.forca.status', {
      stage: STAGES[g.errors] ?? '', hidden: g.hidden.join(''), errors: g.errors, max: MAX_ERRORS,
      tried: orElse([...g.guessed].join(', '), i18n.t('command.forca.none')),
    }));
    return;
  }

  // Sair
  if (sub === 'sair' || sub === 'quit' || sub === 'desistir' || sub === 'cancelar') {
    const g = games.get(chatId);
    if (g == null) {
      await session.reply(message, i18n.t('command.forca.no_game'));
      return;
    }
    games.delete(chatId);
    await session.reply(message, i18n.t('command.forca.quit', { word: g.word }));
    return;
  }

  // Adivinhar letra
  const g = games.get(chatId);
  if (g != null && sub.length === 1 && /[a-záéíóúâêîôûãõç]/.test(sub)) {
    const letter = normalize(sub);

    if (g.guessed.has(letter)) {
      await session.reply(message, i18n.t('command.forca.already_tried', { letter: sub }));
      return;
    }

    g.guessed.add(letter);
    const wordNorm = normalize(g.word);
    if (!wordNorm.includes(letter)) g.errors++;
    g.hidden = buildHidden(g.word, g.guessed).split(' ');

    if (g.errors >= MAX_ERRORS) {
      games.delete(chatId);
      await session.reply(message, i18n.t('command.forca.game_over_full', {
        stage: STAGES[MAX_ERRORS] ?? '', word: g.word,
      }));
      return;
    }

    if (isComplete(g.word, g.guessed)) {
      games.delete(chatId);
      await session.reply(message, i18n.t('command.forca.win', { word: g.word, errors: String(g.errors), max: String(MAX_ERRORS) }));
      return;
    }

    const hint = wordNorm.includes(letter)
      ? i18n.t('command.forca.letter_correct', { letter: sub })
      : i18n.t('command.forca.letter_wrong',   { letter: sub });

    await session.reply(message, i18n.t('command.forca.letter_result', {
      hint, stage: STAGES[g.errors] ?? '', hidden: g.hidden.join(''), errors: g.errors, max: MAX_ERRORS,
      tried: [...g.guessed].join(', '),
    }));
    return;
  }

  // Tentar palavra completa
  if (g != null && sub.length > 1 && !['sair','status'].includes(sub)) {
    if (normalize(sub) === normalize(g.word)) {
      games.delete(chatId);
      await session.reply(message, i18n.t('command.forca.word_correct', { word: g.word }));
    } else {
      g.errors = Math.min(g.errors + 2, MAX_ERRORS);
      if (g.errors >= MAX_ERRORS) {
        games.delete(chatId);
        await session.reply(message, i18n.t('command.forca.game_over_short', { stage: STAGES[MAX_ERRORS] ?? '', word: g.word }));
      } else {
        await session.reply(message, i18n.t('command.forca.word_wrong_result', {
          stage: STAGES[g.errors] ?? '', hidden: g.hidden.join(''),
        }));
      }
    }
    return;
  }

  // Já existe jogo
  if (g != null) {
    await session.reply(message, i18n.t('command.forca.already_running', { hidden: g.hidden.join('') }));
    return;
  }

  // Iniciar jogo
  // Busca categorias disponíveis no banco
  const availableCats = await getCategoryTriggers(sql, 'forca', lang);
  const cat           = availableCats.includes(sub) ? sub : (pickRandom(availableCats) ?? 'aleatorio');
  const pool          = await getAllDialogues(sql, 'forca', cat, lang);

  if (pool.length === 0) {
    await session.reply(message, i18n.t('messaging.error'));
    return;
  }

  const word    = pickRandom(pool)?.response ?? 'saudade';
  const guessed = new Set<string>();

  const newGame: GameState = {
    word, hidden: buildHidden(word, guessed).split(' '),
    guessed, errors: 0, chatId, startedBy: userId, category: cat,
  };
  games.set(chatId, newGame);

  const catList = availableCats.join(', ');
  await session.reply(message,
    `${STAGES[0]}\n\n` +
    i18n.t('command.forca.started', {
      category: cat,
      hidden:   newGame.hidden.join(''),
      length:   String(word.length),
      cats:     catList,
    }),
  );
}

export const meta = {
  name:        'Forca',
  aliases:     ['forca','hangman','adivinhar'],
  description: 'Jogo da Forca! !forca para começar, !forca <letra> para tentar.',
  usage:       '!forca [categoria] | !forca <letra> | !forca status | !forca sair',
  requiredLevel: 'user' as const,
  category:    'games',
} as const;

export default { handler, meta } satisfies CommandModule;
