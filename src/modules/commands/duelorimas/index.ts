// `!duelorimas` - batalha de rimas entre dois membros.
//
// Uso:
//   !duelorimas iniciar @oponente   → abre o duelo (2 versos cada um)
//   !duelorimas <verso>              → envia seu verso (uma vez por rodada)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const ROUNDS_PER_PLAYER = 2;

interface Duel {
  readonly players: [string, string];
  readonly verses: Record<string, string[]>;
  readonly startedAt: number;
}

const DUELS = new Map<string, Duel>();

function lastSyllableKey(line: string): string {
  const clean = line.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s]/g, '');
  const lastWord = clean.trim().split(/\s+/).pop() ?? '';
  return lastWord.slice(-3);
}

function scoreVerses(verses: string[]): { total: number } {
  if (verses.length < 2) return { total: verses.length > 0 ? 1 : 0 };

  const keys = verses.map(lastSyllableKey);
  const rhymePairs = keys.slice(1).filter((k, i) => k === keys[i] && k !== '').length;
  const rhymeScore = rhymePairs * 3;

  const allWords = verses.join(' ').toLowerCase().split(/\s+/).filter(Boolean);
  const uniqueWords = new Set(allWords);
  const varietyScore = allWords.length > 0 ? Math.round((uniqueWords.size / allWords.length) * 5) : 0;

  return { total: rhymeScore + varietyScore };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, arg, session, i18n, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.duelorimas.help', { rounds: String(ROUNDS_PER_PLAYER) }));
    return;
  }

  if (sub === 'iniciar' || sub === 'start') {
    const opponent = message.mentions?.[0];
    if (opponent == null || opponent === sender.id) {
      await session.reply(message, usageTip('!duelorimas iniciar @oponente', 'Ex: !duelorimas iniciar @fulano'));
      return;
    }
    if (DUELS.has(chatId)) {
      await session.reply(message, i18n.t('command.duelorimas.already_running'));
      return;
    }
    DUELS.set(chatId, { players: [sender.id, opponent], verses: { [sender.id]: [], [opponent]: [] }, startedAt: Date.now() });
    await session.replyWithMentions(
      message,
      i18n.t('command.duelorimas.started', {
        p1: `@${shortJid(sender.id)}`, p2: `@${shortJid(opponent)}`, rounds: String(ROUNDS_PER_PLAYER),
      }),
      [sender.id, opponent],
    );
    return;
  }

  const duel = DUELS.get(chatId);
  if (duel == null) {
    await session.reply(message, usageTip('!duelorimas iniciar @oponente', 'Depois mande versos com !duelorimas <verso>'));
    return;
  }
  if (!duel.players.includes(sender.id)) {
    await session.reply(message, i18n.t('command.duelorimas.not_a_player'));
    return;
  }

  const verse = arg.trim();
  if (verse === '' || sub === 'iniciar') {
    await session.reply(message, usageTip('!duelorimas <verso>', 'Mande seu próximo verso da batalha.'));
    return;
  }

  const myVerses = duel.verses[sender.id]!;
  if (myVerses.length >= ROUNDS_PER_PLAYER) {
    await session.reply(message, i18n.t('command.duelorimas.rounds_done'));
    return;
  }

  myVerses.push(verse);
  const [p1, p2] = duel.players;
  const p1Done = duel.verses[p1]!.length >= ROUNDS_PER_PLAYER;
  const p2Done = duel.verses[p2]!.length >= ROUNDS_PER_PLAYER;

  if (!p1Done || !p2Done) {
    await session.reply(message, i18n.t('command.duelorimas.verse_added', {
      round: String(myVerses.length), total: String(ROUNDS_PER_PLAYER),
    }));
    return;
  }

  const s1 = scoreVerses(duel.verses[p1]!);
  const s2 = scoreVerses(duel.verses[p2]!);
  DUELS.delete(chatId);

  const winner = s1.total === s2.total ? null : s1.total > s2.total ? p1 : p2;

  await session.replyWithMentions(
    message,
    i18n.t(winner != null ? 'command.duelorimas.result' : 'command.duelorimas.tie', {
      p1: `@${shortJid(p1)}`, score1: String(s1.total),
      p2: `@${shortJid(p2)}`, score2: String(s2.total),
      winner: winner != null ? `@${shortJid(winner)}` : '',
    }),
    [p1, p2],
  );
}

export const meta = {
  name:          'duelorimas',
  aliases:       ['duelorimas', 'batalharimas', 'rapbattle'],
  description:   'Batalha de rimas entre dois membros — pontuação por métrica (rima final + variedade), não por IA.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!duelorimas iniciar @oponente | <verso>',
  category:      'games',
} as const;

export default { handler, meta };
export { handler };
