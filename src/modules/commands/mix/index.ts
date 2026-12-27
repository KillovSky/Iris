// Jogo de palavras completo com resposta sem prefixo.
//
// Modos:
//   !mix / !scramble     → palavra embaralhada
//   !forca               → forca clássica (letra a letra)
//   !guess / !advinha    → dica visual (primeiras letras + tamanho)
//   !inverse / !back     → palavra ao contrário
//
// Subcomandos:
//   !mix start [modo]    → inicia jogo
//   !mix dica            → pede uma dica (revela +1 letra, reduz a pontuação pela metade)
//   !mix stop            → encerra jogo atual
//   !mix placar          → placar do grupo (vitórias, sequência, dicas usadas, recorde)
//   !mix stats [@user]   → estatísticas pessoais (ou de quem for mencionado)
//   !mix tipos           → categorias disponíveis
//   <resposta>           → aceita SEM prefixo via GameListenerPlugin

import type { CommandModule, CommandContext } from '../contracts.js';
import { groupOnlyReply }                     from '../../../utils/dialogue.js';
import type { QueryParam }                    from '../../../contracts/database.js';
import { ACTIVE_GAME_HANDLERS }               from '../../../plugins/game-listener/index.js';
import { formatMention }                      from '../../../utils/jid.js';
import { resolveTarget }                      from '../../../utils/target.js';
import { randomFloat } from '../../../utils/numbers.js';
import { orElse } from '../../../utils/or-else.js';
import { background } from '../../../utils/background.js';

const WORD_BANK: Record<string, string[]> = {
  tecnologia: [
    'typescript','javascript','python','algoritmo','programa','variavel','funcao',
    'objeto','classe','heranca','interface','abstrato','compilar','depurar',
    'servidor','protocolo','internet','banco','dados','nuvem','sistema',
    'pipeline','microservico','kubernetes','container','docker','framework',
    'recursao','iteracao','polimorfismo','encapsulamento','repositorio',
  ],
  animais: [
    'borboleta','cachorro','elefante','tartaruga','capivara','jacare','arara',
    'pinguim','gorila','leopardo','camaleao','ornitorrinco','axolote','rinoceronte',
    'chimpanze','hipopotamo','anaconda','koala','canguru','morcego','piranha',
    'tubarao','baleia','golfinho','lontra',
  ],
  paises: [
    'brasil','portugal','argentina','australia','japao','alemanha','franca',
    'canada','mexico','colombia','noruega','suecia','tailandia','islandia',
    'finlandia','holanda','singapura','nigeria','etiopia','uruguai','paraguai',
    'equador','venezuela','chile','peru','bolivia','cuba',
  ],
  frutas: [
    'abacaxi','morango','banana','cereja','pitanga','jabuticaba','maracuja',
    'carambola','acerola','goiaba','framboesa','mirtilo','lichia',
    'cupuacu','buriti','bacuri','mangaba','murici','jaca','caju','umbu',
    'graviola','siriguela','cambuci',
  ],
  sentimentos: [
    'amizade','felicidade','saudade','aventura','descoberta','coragem','esperanca',
    'paciencia','gratidao','empatia','alegria','tristeza','ansiedade','nostalgia',
    'serenidade','curiosidade','determinacao','entusiasmo','compaixao','lealdade',
    'resiliencia','dignidade','generosidade','humildade','admiracao','melancolia',
  ],
  profissoes: [
    'programador','medico','engenheiro','professor','advogado','arquiteto',
    'bombeiro','policial','piloto','astronauta','filosofo','economista',
    'nutricionista','veterinario','enfermeiro','fisioterapeuta','pedagogo',
    'jornalista','fotografo','musico',
  ],
  esportes: [
    'futebol','basquete','voleibol','tenis','natacao','ginastica','atletismo',
    'esgrima','badminton','handebol','beisebol','hoquei','canoagem','remo',
    'triatlo','judô','carate','taekwondo','boxe','surf','escalada','ciclismo',
  ],
  culinaria: [
    'feijoada','coxinha','brigadeiro','pudim','mousse','lasanha','risoto',
    'paella','sushi','tempura','ramen','croissant','crepe','waffle','panqueca',
    'carbonara','bolognese','tiramisu','baklava','hummus','guacamole',
  ],
};

const ALL_WORDS = Object.values(WORD_BANK).flat();

/** Retorna a categoria de uma palavra (para exibir no início do jogo e nas dicas). */
function categoryOf(word: string): string | null {
  for (const [cat, words] of Object.entries(WORD_BANK)) {
    if (words.includes(word)) return cat;
  }
  return null;
}

type GameMode = 'mix' | 'forca' | 'guess' | 'inverse';

interface GameState {
  readonly original:   string;
  readonly display:    string;
  readonly mode:       GameMode;
  readonly startedAt:  number;
  readonly chatId:     string;
  /** Se true, jogo foi iniciado com --force: sem ganhos de XP/coins */
  readonly forceMode:  boolean;
  revealed:            string;
  guessedLetters:      Set<string>;
  /** Quantas vezes !mix dica foi usado nesta rodada - reduz a pontuação. */
  hintsUsed:            number;
  /** Progresso de revelação de letras nos modos mix/guess/inverse (usado por !mix dica). */
  hintReveal?:          number;
}

/** Sequência de vitórias por grupo - chatId → { uid, streak }. */
const STREAKS = new Map<string, { uid: string; streak: number }>();

const GAMES    = new Map<string, GameState>();
const GAME_TTL = 90_000; // 90s

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS mix_scores (
      uid          TEXT NOT NULL,
      group_id     TEXT NOT NULL,
      score        INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      hints_used   INTEGER NOT NULL DEFAULT 0,
      streak       INTEGER NOT NULL DEFAULT 0,
      best_streak  INTEGER NOT NULL DEFAULT 0,
      fastest_ms   INTEGER,
      PRIMARY KEY (uid, group_id)
    )
  `).catch(() => void 0);

  // Migração aditiva - bases criadas antes destas colunas existirem.
  // ALTER TABLE ADD COLUMN falha silenciosamente se a coluna já existe.
  for (const col of [
    'games_played INTEGER NOT NULL DEFAULT 0',
    'hints_used INTEGER NOT NULL DEFAULT 0',
    'streak INTEGER NOT NULL DEFAULT 0',
    'best_streak INTEGER NOT NULL DEFAULT 0',
    'fastest_ms INTEGER',
  ]) {
    await ctx.sql.general.execute(`ALTER TABLE mix_scores ADD COLUMN ${col}`).catch(() => void 0);
  }
}

interface MixScoreRow {
  uid: string; score: number; games_played: number; hints_used: number;
  streak: number; best_streak: number; fastest_ms: number | null;
}

async function getScoreboard(groupId: string, ctx: CommandContext): Promise<MixScoreRow[]> {
  const rows = await ctx.sql.general.query(
    `SELECT uid, score, games_played, hints_used, streak, best_streak, fastest_ms
     FROM mix_scores WHERE group_id=? ORDER BY score DESC LIMIT 10`,
    [groupId as QueryParam],
  ).catch(() => []);
  return rows as MixScoreRow[];
}

async function getUserStats(uid: string, groupId: string, ctx: CommandContext): Promise<MixScoreRow | null> {
  const row = await ctx.sql.general.queryOne(
    `SELECT uid, score, games_played, hints_used, streak, best_streak, fastest_ms
     FROM mix_scores WHERE uid=? AND group_id=?`,
    [uid as QueryParam, groupId as QueryParam],
  ).catch(() => null);
  return (row as MixScoreRow | null) ?? null;
}

function pickWord(type?: string): string {
  const pool = type != null && WORD_BANK[type] != null ? WORD_BANK[type] : ALL_WORDS;
  return pool[Math.floor(randomFloat() * pool.length)]!;
}

function shuffleWord(word: string): string {
  const c = Array.from(word); let r = word, t = 0;
  while (r === word && t++ < 20) {
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(randomFloat() * (i + 1));
      [c[i], c[j]] = [c[j]!, c[i]!];
    }
    r = c.join('');
  }
  return r;
}

function makeForca(word: string, guessed: Set<string>): string {
  return Array.from(word).map((l) => (guessed.has(l) ? l : '_')).join(' ');
}

function makeGuessHint(word: string): string {
  const show = Math.max(1, Math.floor(word.length * 0.3));
  return word.slice(0, show) + '_'.repeat(word.length - show);
}

function buildDisplay(word: string, mode: GameMode, guessed: Set<string>): string {
  switch (mode) {
    case 'mix':     return shuffleWord(word);
    case 'forca':   return makeForca(word, guessed);
    case 'guess':   return makeGuessHint(word);
    case 'inverse': return Array.from(word).reverse().join('');
  }
}

/** Formata o placar como texto + lista de JIDs a mencionar. */
function fmtScores(rows: MixScoreRow[]): { text: string; mentions: string[] } {
  if (rows.length === 0) return { text: '_Ninguém pontuou ainda — seja o primeiro!_', mentions: [] };
  const MEDAL: Record<number, string> = { 1: '🥇', 2: '🥈', 3: '🥉' };
  const lines = rows.map((r, i) => {
    const rank      = MEDAL[i + 1] ?? `${i + 1}.`;
    const streakTag = r.best_streak >= 2 ? ` 🔥${String(r.best_streak)}` : '';
    return `${rank} ${formatMention(r.uid)} — *${String(r.score)} pts*  _(${String(r.games_played)} vitórias)_${streakTag}`;
  });
  return { text: lines.join('\n'), mentions: rows.map((r) => r.uid) };
}

/** Aplica uma dica ao jogo e retorna o novo texto de progresso a exibir. */
function applyHint(game: GameState): string {
  game.hintsUsed++;

  if (game.mode === 'forca') {
    const unrevealedVowels = [...new Set(game.original)]
      .filter((c) => 'aeiou'.includes(c) && !game.guessedLetters.has(c));
    const pick = unrevealedVowels[Math.floor(randomFloat() * unrevealedVowels.length)];
    if (pick != null) {
      game.guessedLetters.add(pick);
      game.revealed = makeForca(game.original, game.guessedLetters);
    }
    return game.revealed;
  }

  // mix / guess / inverse - revela +1 letra a partir do início da palavra real
  const floor = game.mode === 'guess' ? Math.max(1, Math.floor(game.original.length * 0.3)) : 0;
  const cur   = game.hintReveal ?? floor;
  const next  = Math.min(game.original.length - 1, cur + 1);
  game.hintReveal = next;
  return game.original.slice(0, next) + '_'.repeat(game.original.length - next);
}

function editDistance(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i]![j] = a[i - 1] === b[j - 1]
        ? dp[i - 1]![j - 1]!
        : 1 + Math.min(dp[i - 1]![j - 1]!, dp[i - 1]![j]!, dp[i]![j - 1]!);
    }
  }
  return dp[a.length]![b.length]!;
}

interface GeneralSql {
  execute: (q: string, p?: unknown[]) => Promise<unknown>;
  query:   (q: string, p?: unknown[]) => Promise<unknown[]>;
}

/** Calcula os pontos de uma rodada: palavras maiores valem mais, dica reduz, velocidade bonifica. */
function calcPoints(word: string, hintsUsed: number, elapsedMs: number): number {
  let pts = Math.max(1, Math.round(word.length / 4));
  if (hintsUsed > 0) pts = Math.max(1, Math.floor(pts / 2));
  if (hintsUsed === 0 && elapsedMs <= 20_000) pts += 1;
  return pts;
}

/** Registra a vitória: soma pontos, atualiza sequência (streak) e melhor tempo. */
async function recordWin(
  sql: GeneralSql, uid: string, chatId: string, pts: number, hintsUsed: number, elapsedMs: number,
): Promise<{ streak: number; isNewBest: boolean }> {
  await sql.execute(
    `INSERT OR IGNORE INTO mix_scores(uid,group_id) VALUES(?,?)`,
    [uid, chatId],
  ).catch(() => void 0);

  const rows = await sql.query(
    `SELECT best_streak, fastest_ms FROM mix_scores WHERE uid=? AND group_id=?`,
    [uid, chatId],
  ).catch(() => []) as { best_streak: number; fastest_ms: number | null }[];
  const prev = rows[0];

  const prevWinner = STREAKS.get(chatId);
  const streak = prevWinner?.uid === uid ? prevWinner.streak + 1 : 1;
  STREAKS.set(chatId, { uid, streak });

  const bestStreak = Math.max(prev?.best_streak ?? 0, streak);
  const fastest     = prev?.fastest_ms != null ? Math.min(prev.fastest_ms, elapsedMs) : elapsedMs;
  const isNewBest   = prev?.fastest_ms == null || elapsedMs < prev.fastest_ms;

  await sql.execute(
    `UPDATE mix_scores SET score=score+?, games_played=games_played+1, hints_used=hints_used+?,
     streak=?, best_streak=?, fastest_ms=? WHERE uid=? AND group_id=?`,
    [pts, hintsUsed, streak, bestStreak, fastest, uid, chatId],
  ).catch(() => void 0);

  return { streak, isNewBest };
}

async function isLevelingActive(ctx: CommandContext): Promise<boolean> {
  if (!ctx.message.chat.isGroup) return false;
  const group = ctx.db.group;
  // group.leveling vem como number (0/1) no schema
  return Boolean((group as unknown as Record<string, unknown> | null)?.['leveling']);
}

async function handleRawAnswer(
  chatId: string,
  userId: string,
  answer: string,
  extras: Record<string, unknown>,
): Promise<boolean> {
  const game = GAMES.get(chatId);
  if (game == null) return false;

  const session = extras['session'] as {
    reply: (m: unknown, t: string) => Promise<string>;
    replyWithMentions: (m: unknown, t: string, mentions: string[]) => Promise<string>;
    react: (m: unknown, e: string) => Promise<void>;
    sendText: (c: string, t: string) => Promise<string>;
  };
  const sql     = extras['sql'] as { general: GeneralSql };
  const message = extras['message'];
  const i18n    = extras['i18n'] as { t: (key: string, vars?: Record<string, string | number>) => string };

  // Modo forca: letra única
  if (game.mode === 'forca' && answer.length === 1) {
    if (game.guessedLetters.has(answer)) {
      // Não reage - evita atividade excessiva de bot
      return true;
    }
    game.guessedLetters.add(answer);
    game.revealed = makeForca(game.original, game.guessedLetters);

    if (game.revealed.includes('_')) {
      const wrongCount = [...game.guessedLetters].filter((l) => !game.original.includes(l)).length;
      const lives      = Math.max(0, 6 - wrongCount);
      const hangparts  = ['😵', '😖', '😢', '😟', '😕', '😐', '🙂'];
      await session.reply(message,
        i18n.t('command.mix.forca_progress', {
          face: hangparts[lives] ?? '😐',
          lives,
          revealed: game.revealed,
          wrong: orElse([...game.guessedLetters].filter((l) => !game.original.includes(l)).join(' '), '-'),
        }),
      );
      if (lives === 0) {
        GAMES.delete(chatId);
        ACTIVE_GAME_HANDLERS.delete(chatId);
        await session.sendText(chatId, i18n.t('command.mix.forca_gameover', { answer: game.original })).catch(() => null);
      }
      return true;
    }
    // Completou forca - cai no check de resposta completa abaixo
  }

  // Verifica resposta completa
  if (answer !== game.original.toLowerCase()) {
    // "Quase lá!" - reage (sem nova mensagem, evita spam/ban) quando a resposta
    // erra por só 1 caractere numa palavra com tamanho razoável.
    if (game.mode !== 'forca' && game.original.length >= 4 &&
        Math.abs(answer.length - game.original.length) <= 1 &&
        editDistance(answer, game.original.toLowerCase()) === 1) {
      await session.react(message, '👀').catch(() => void 0);
    }
    return true;
  }

  // ACERTOU!
  GAMES.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);

  const elapsedMs = Date.now() - game.startedAt;
  const pts       = calcPoints(game.original, game.hintsUsed, elapsedMs);

  let streakLine = '';
  // Salva pontuação apenas se não for --force
  if (!game.forceMode) {
    const { streak, isNewBest } = await recordWin(sql.general, userId, chatId, pts, game.hintsUsed, elapsedMs);
    if (streak >= 3) streakLine += i18n.t('command.mix.streak_line', { streak });
    if (isNewBest)   streakLine += i18n.t('command.mix.record_line', { seconds: (elapsedMs / 1_000).toFixed(1) });
  }

  const suffix   = game.forceMode ? i18n.t('command.mix.train_mode_suffix') : '';
  const speedTag = game.hintsUsed === 0 && elapsedMs <= 20_000 && !game.forceMode ? i18n.t('command.mix.speed_bonus') : '';

  await session.replyWithMentions(message,
    i18n.t('command.mix.won', {
      user: formatMention(userId), answer: game.original, suffix,
      pts, seconds: (elapsedMs / 1_000).toFixed(1), speed_tag: speedTag, extra: streakLine,
    }),
    [userId],
  );
  return true;
}

async function startGame(ctx: CommandContext, forceMode?: GameMode): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;
  const chatId = message.chat.id;

  if (GAMES.has(chatId)) {
    const g = GAMES.get(chatId)!;
    await session.reply(message,
      i18n.t('command.mix.already_running', { mode: g.mode, display: g.display }),
    );
    return;
  }

  // Verifica leveling (a menos que --force)
  const isForced = args.includes('--force');
  if (!isForced && !await isLevelingActive(ctx)) {
    await session.reply(message, i18n.t('command.mix.leveling_disabled'));
    return;
  }

  const modeAlias: Record<string, GameMode> = {
    mix: 'mix', scramble: 'mix', embaralhar: 'mix', embaralhada: 'mix',
    forca: 'forca', hang: 'forca', hangman: 'forca',
    guess: 'guess', advinha: 'guess', adivinhe: 'guess',
    inverse: 'inverse', back: 'inverse', inverso: 'inverse', contrario: 'inverse',
  };
  const cmdMode = forceMode
    ?? modeAlias[args.filter((a) => a !== '--force')[0]?.toLowerCase() ?? '']
    ?? 'mix';
  const typeArg = args.find((a) => WORD_BANK[a] != null);

  const word    = pickWord(typeArg);
  const guessed = new Set<string>();
  const display = buildDisplay(word, cmdMode, guessed);

  const state: GameState = {
    original: word, display, mode: cmdMode, startedAt: Date.now(),
    chatId, forceMode: isForced,
    revealed: makeForca(word, guessed), guessedLetters: guessed,
    hintsUsed: 0,
  };
  GAMES.set(chatId, state);

  // Registra handler no GameListenerPlugin para respostas sem prefixo
  ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);

  await initTable(ctx);

  const modeEmoji: Record<GameMode, string> = { mix: '🔀', forca: '💀', guess: '🔍', inverse: '🔄' };
  const forceLabel = isForced ? i18n.t('command.mix.train_mode_label') : '';
  const catMeta     = categoryOf(word);
  const catLabel    = catMeta != null ? i18n.t('command.mix.category_tag', { category: catMeta }) : '';
  const prefix      = message.prefix ?? '!';

  await session.reply(message, i18n.t('command.mix.started', {
    emoji: modeEmoji[cmdMode], mode: cmdMode.toUpperCase(),
    display: cmdMode === 'forca' ? state.revealed : display,
    length: word.length, force_label: forceLabel, category_tag: catLabel,
    hint_tip: i18n.t('command.mix.hint_tip', { prefix }),
  }));

  // Auto-expirar
  setTimeout(() => { background((async () => {
    const cur = GAMES.get(chatId);
    if (cur?.startedAt === state.startedAt) {
      GAMES.delete(chatId);
      ACTIVE_GAME_HANDLERS.delete(chatId);
      await session.sendText(chatId, i18n.t('command.mix.timeout', { answer: word })).catch(() => null);
    }
  })()); }, GAME_TTL);

  logger.debug('Mix: jogo iniciado.', { chatId, mode: cmdMode, word });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;
  const chatId = message.chat.id;

  if (!message.chat.isGroup) {
    await session.reply(message, await groupOnlyReply(ctx.sql, i18n));
    return;
  }

  const cmd = message.command?.toLowerCase() ?? '';
  const sub = args[0]?.toLowerCase();

  // Aliases de modo direto pelo nome do comando
  const directModes: Record<string, GameMode> = {
    forca: 'forca', hang: 'forca', hangman: 'forca',
    guess: 'guess', advinha: 'guess',
    inverse: 'inverse', back: 'inverse',
    scramble: 'mix', embaralhar: 'mix',
  };

  if (cmd in directModes) {
    await startGame(ctx, directModes[cmd]);
    return;
  }

  switch (sub) {
    case 'start': case 'iniciar': case 'new':
      await startGame(ctx); break;

    case 'stop': case 'fim': case 'encerrar': {
      const g = GAMES.get(chatId);
      if (g == null) { await session.reply(message, i18n.t('command.mix.not_running')); return; }
      GAMES.delete(chatId);
      ACTIVE_GAME_HANDLERS.delete(chatId);
      await session.reply(message, i18n.t('command.mix.stopped', { answer: g.original }));
      break;
    }

    case 'placar': case 'score': case 'ranking': {
      await initTable(ctx);
      const rows = await getScoreboard(chatId, ctx);
      const { text, mentions } = fmtScores(rows);
      await session.replyWithMentions(message, i18n.t('command.mix.placar', { scores: text }), mentions);
      break;
    }

    case 'dica': case 'hint': case 'dicas': {
      const g = GAMES.get(chatId);
      if (g == null) { await session.reply(message, i18n.t('command.mix.not_running')); return; }
      if (g.mode === 'forca') {
        const revealed = applyHint(g);
        await session.reply(message, i18n.t('command.mix.hint_forca', { revealed }));
      } else {
        const hint = applyHint(g);
        const cat  = categoryOf(g.original);
        await session.reply(message, i18n.t('command.mix.hint', {
          hint, category: cat != null ? i18n.t('command.mix.category_tag', { category: cat }) : '',
        }));
      }
      break;
    }

    case 'stats': case 'perfil': case 'estatisticas': {
      await initTable(ctx);
      const target = resolveTarget(ctx).jid;
      const row = await getUserStats(target, chatId, ctx);
      if (row == null) {
        await session.replyWithMentions(message, i18n.t('command.mix.stats_empty', { user: formatMention(target) }), [target]);
        break;
      }
      await session.replyWithMentions(message, i18n.t('command.mix.stats', {
        user: formatMention(target), score: row.score, games: row.games_played,
        hints: row.hints_used, best_streak: row.best_streak,
        fastest: row.fastest_ms != null ? `${(row.fastest_ms / 1_000).toFixed(1)}s` : '—',
      }), [target]);
      break;
    }

    case 'tipos': case 'categorias': case 'list':
      await session.reply(message, i18n.t('command.mix.categories', { list: Object.keys(WORD_BANK).join(', ') }));
      break;

    case '--help': case 'help':
      await session.reply(message, i18n.t('command.mix.help'));
      break;

    default:
      // Tenta como resposta direta (prefixo de comando)
      if (!GAMES.has(chatId)) {
        await startGame(ctx);
      } else if (sub != null) {
        // Resposta via prefixo - redireciona ao handler de resposta
        const game = GAMES.get(chatId)!;
        const answer = args.join(' ').trim().toLowerCase();
        if (game.mode === 'forca' && answer.length === 1) {
          // Deixa o handleRawAnswer cuidar
        }
        // Chama handler de resposta inline
        await handleRawAnswer(chatId, message.sender.id, answer, {
          message, session, sql: ctx.sql, ctx,
        });
      }
  }

  logger.debug('mix handler', { chatId, sub });
}

export const meta = {
  name:          'mix',
  aliases:       [
    'mix', 'palavramix', 'wordmix', 'scramble', 'embaralhar',
    'guess', 'advinha', 'inverse', 'back',
  ],
  description:   'Jogo de palavras: mix (embaralhar), adivinha e inverso. Respostas sem prefixo. Para forca, use !forca.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!mix [start|stop|placar|tipos] [--force]',
  category:      'games',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
