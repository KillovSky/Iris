// Blackjack completo com apostas em coins, divisão de aces (1 ou 11), double down, bust automático
// e dealer-AI seguindo regras de cassino.
//
// Subcomandos:
//   !blackjack <aposta>    → inicia nova rodada
//   !bj hit               → comprar carta
//   !bj stand             → parar (dealer joga)
//   !bj double            → dobrar aposta + comprar 1 carta + stand
//   !bj surrender         → desistir (recupera 50% da aposta)
//   !bj status            → estado da mesa atual
//   !bj help              → ajuda

import type { CommandModule, CommandContext } from '../contracts.js';
import { groupOnlyReply }                     from '../../../utils/dialogue.js';
import type { QueryParam }                    from '../../../contracts/database.js';
import { applyShield }                        from '../../../utils/modules/effects.js';
import { randomFloat } from '../../../utils/numbers.js';

type Suit = '♠' | '♥' | '♦' | '♣';
type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';

interface Card { rank: Rank; suit: Suit }

interface BjSession {
  readonly chatId:    string;
  readonly userId:    string;
  readonly bet:       number;
  doubled:            boolean;
  surrendered:        boolean;
  playerCards:        Card[];
  dealerCards:        Card[];
  deck:               Card[];
  startedAt:          number;
}

const TABLES = new Map<string, BjSession>();
const SESSION_TTL = 5 * 60_000; // 5 min

const SUITS: Suit[]  = ['♠', '♥', '♦', '♣'];
const RANKS: Rank[]  = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];

function buildDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) deck.push({ rank: r, suit: s });
  return deck;
}

function shuffleDeck(d: Card[]): Card[] {
  const a = [...d];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(randomFloat() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function dealCard(deck: Card[]): Card {
  return deck.pop() ?? { rank: 'A', suit: '♠' };
}

function cardValue(card: Card): number {
  if (['J', 'Q', 'K'].includes(card.rank)) return 10;
  if (card.rank === 'A') return 11; // Aces handled in handValue
  return parseInt(card.rank, 10);
}

function handValue(cards: Card[]): number {
  let total = 0;
  let aces  = 0;
  for (const c of cards) {
    if (c.rank === 'A') { aces++; total += 11; }
    else total += cardValue(c);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

function formatHand(cards: Card[], hideSecond = false): string {
  return cards.map((c, i) => (i === 1 && hideSecond) ? '🂠' : `${c.rank}${c.suit}`).join(' ');
}

function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handValue(cards) === 21;
}

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS blackjack_scores (
      uid       TEXT NOT NULL,
      group_id  TEXT NOT NULL,
      wins      INTEGER NOT NULL DEFAULT 0,
      losses    INTEGER NOT NULL DEFAULT 0,
      draws     INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (uid, group_id)
    )
  `).catch(() => void 0);
}

async function getUserCoins(uid: string, ctx: CommandContext): Promise<number> {
  const row = await ctx.sql.general.queryOne<{ coins: number }>(
    'SELECT coins FROM users WHERE id=?', [uid as QueryParam],
  ).catch(() => null);
  return row?.coins ?? 0;
}

async function adjustCoins(uid: string, delta: number, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    'UPDATE users SET coins = MAX(0, coins + ?) WHERE id=?',
    [delta as QueryParam, uid as QueryParam],
  ).catch(() => void 0);
}

/** Devolve parte da aposta perdida a quem tem o 🛡️ Seguro ativo. */
async function refundShield(uid: string, betLost: number, ctx: CommandContext): Promise<void> {
  if (betLost <= 0) return;
  const kept   = await applyShield(uid, 'default', betLost, ctx.sql.general);
  const refund = betLost - kept;
  if (refund > 0) await adjustCoins(uid, refund, ctx);
}

async function recordResult(uid: string, groupId: string, result: 'win' | 'loss' | 'draw', ctx: CommandContext): Promise<void> {
  const col = result === 'win' ? 'wins' : result === 'loss' ? 'losses' : 'draws';
  await ctx.sql.general.execute(
    `INSERT INTO blackjack_scores(uid,group_id,wins,losses,draws) VALUES(?,?,0,0,0)
     ON CONFLICT(uid,group_id) DO UPDATE SET ${col}=${col}+1`,
    [uid as QueryParam, groupId as QueryParam],
  ).catch(() => void 0);
}

function renderTable(sess: BjSession, revealDealer = false): string {
  const dv  = revealDealer ? handValue(sess.dealerCards) : '?';
  const pv  = handValue(sess.playerCards);
  const bet = sess.doubled ? `${sess.bet * 2} (dobrado)` : String(sess.bet);
  return [
    `🃏 *BLACKJACK* 🃏`,
    ``,
    `🤖 Dealer [${dv}]: ${formatHand(sess.dealerCards, !revealDealer)}`,
    ``,
    `👤 Você  [${pv}]: ${formatHand(sess.playerCards)}`,
    ``,
    `💰 Aposta: ${bet} coins`,
  ].join('\n');
}

async function startGame(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;
  const chatId = message.chat.id;
  const userId = message.sender.id;

  await initTable(ctx);

  // Expira sessões antigas
  const existing = TABLES.get(chatId);
  if (existing != null && Date.now() - existing.startedAt < SESSION_TTL) {
    if (existing.userId !== userId) {
      await session.reply(message, i18n.t('command.blackjack.table_busy'));
      return;
    }
    await session.reply(message, i18n.t('command.blackjack.already_playing'));
    return;
  }

  const betStr = args[0] ?? '0';
  const bet    = Math.abs(parseInt(betStr, 10));
  if (isNaN(bet) || bet < 10) {
    await session.reply(message, i18n.t('command.blackjack.min_bet'));
    return;
  }

  const coins = await getUserCoins(userId, ctx);
  if (coins < bet) {
    await session.reply(message, i18n.t('command.blackjack.no_coins', { coins: String(coins), bet: String(bet) }));
    return;
  }

  // Descontar aposta imediatamente (escrow)
  await adjustCoins(userId, -bet, ctx);

  const deck         = shuffleDeck(buildDeck());
  const playerCards  = [dealCard(deck), dealCard(deck)];
  const dealerCards  = [dealCard(deck), dealCard(deck)];

  const sess: BjSession = {
    chatId, userId, bet, doubled: false, surrendered: false,
    playerCards, dealerCards, deck, startedAt: Date.now(),
  };
  TABLES.set(chatId, sess);

  // Blackjack natural imediato?
  if (isBlackjack(playerCards)) {
    const payout = Math.floor(bet * 2.5); // 1.5× ganho + aposta de volta
    await adjustCoins(userId, payout, ctx);
    await recordResult(userId, chatId, 'win', ctx);
    TABLES.delete(chatId);
    await session.reply(message, i18n.t('command.blackjack.natural', { table: renderTable(sess, true), profit: payout - bet }));
    return;
  }

  logger.debug('blackjack started', { chatId, userId, bet });
  await session.reply(message, i18n.t('command.blackjack.table_started', { table: renderTable(sess) }));
}

async function hit(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const sess   = TABLES.get(chatId);
  if (sess?.userId !== message.sender.id) {
    await session.reply(message, i18n.t('command.blackjack.no_game')); return;
  }

  sess.playerCards.push(dealCard(sess.deck));
  const pv = handValue(sess.playerCards);

  if (pv > 21) {
    await recordResult(sess.userId, chatId, 'loss', ctx);
    await refundShield(sess.userId, sess.bet, ctx);
    TABLES.delete(chatId);
    await session.reply(message, i18n.t('command.blackjack.bust', { table: renderTable(sess, true), bet: sess.bet }));
    return;
  }
  if (pv === 21) {
    await stand(ctx);
    return;
  }
  await session.reply(message, i18n.t('command.blackjack.continue', { table: renderTable(sess) }));
}

async function stand(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const sess   = TABLES.get(chatId);
  if (sess?.userId !== message.sender.id) {
    await session.reply(message, i18n.t('command.blackjack.no_game')); return;
  }

  // Dealer joga
  while (handValue(sess.dealerCards) < 17) {
    sess.dealerCards.push(dealCard(sess.deck));
  }

  const pv = handValue(sess.playerCards);
  const dv = handValue(sess.dealerCards);
  const bet = sess.doubled ? sess.bet * 2 : sess.bet;

  let outcome: string;
  let result: 'win' | 'loss' | 'draw';
  let payout = 0;

  if (dv > 21 || pv > dv) {
    result  = 'win';
    payout  = bet * 2; // devolve aposta + lucro
    outcome = i18n.t('command.blackjack.win_outcome', { bet });
  } else if (pv === dv) {
    result  = 'draw';
    payout  = bet; // devolve aposta
    outcome = i18n.t('command.blackjack.draw_outcome');
  } else {
    result  = 'loss';
    outcome = i18n.t('command.blackjack.loss_outcome', { dealer: dv, player: pv, bet });
  }

  if (payout > 0) await adjustCoins(sess.userId, payout, ctx);
  if (result === 'loss') await refundShield(sess.userId, bet, ctx);
  await recordResult(sess.userId, chatId, result, ctx);
  TABLES.delete(chatId);
  await session.reply(message, i18n.t('command.blackjack.round_result', { table: renderTable(sess, true), outcome }));
}

async function doDouble(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const sess   = TABLES.get(chatId);
  if (sess?.userId !== message.sender.id) {
    await session.reply(message, i18n.t('command.blackjack.no_game')); return;
  }
  if (sess.playerCards.length !== 2) {
    await session.reply(message, i18n.t('command.blackjack.double_only_start')); return;
  }

  const coins = await getUserCoins(sess.userId, ctx);
  if (coins < sess.bet) {
    await session.reply(message, i18n.t('command.blackjack.no_coins_double')); return;
  }

  await adjustCoins(sess.userId, -sess.bet, ctx);
  sess.doubled = true;
  sess.playerCards.push(dealCard(sess.deck));

  if (handValue(sess.playerCards) > 21) {
    await recordResult(sess.userId, chatId, 'loss', ctx);
    await refundShield(sess.userId, sess.bet * 2, ctx);
    TABLES.delete(chatId);
    await session.reply(message, i18n.t('command.blackjack.double_bust', { table: renderTable(sess, true), bet: sess.bet * 2 }));
    return;
  }

  // Stand automático após double
  await stand(ctx);
}

async function doSurrender(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const sess   = TABLES.get(chatId);
  if (sess?.userId !== message.sender.id) {
    await session.reply(message, i18n.t('command.blackjack.no_game')); return;
  }

  const refund = Math.floor(sess.bet / 2);
  await adjustCoins(sess.userId, refund, ctx);
  await recordResult(sess.userId, chatId, 'loss', ctx);
  TABLES.delete(chatId);
  await session.reply(message,
    i18n.t('command.blackjack.surrender', { refund: String(refund) })
  );
}

async function showStatus(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const sess   = TABLES.get(chatId);
  if (sess == null) {
    await session.reply(message, i18n.t('command.blackjack.no_game')); return;
  }
  await session.reply(message, renderTable(sess));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, await groupOnlyReply(ctx.sql, i18n)); return;
  }

  const sub = args[0]?.toLowerCase();

  if (sub == null || /^\d+$/.test(sub)) { await startGame(ctx); return; }

  switch (sub) {
    case 'hit':       case 'h':   await hit(ctx);       break;
    case 'stand':     case 's':   await stand(ctx);     break;
    case 'double':    case 'd':   await doDouble(ctx);  break;
    case 'surrender': case 'r':   await doSurrender(ctx); break;
    case 'status':                await showStatus(ctx); break;
    case '--help':    case 'help':
      await session.reply(message, i18n.t('command.blackjack.help')); break;
    default:
      // se for um número, é nova aposta
      if (/^\d+$/.test(sub)) { await startGame(ctx); }
      else await session.reply(message, i18n.t('command.blackjack.help'));
  }
}

export const meta = {
  name:          'blackjack',
  aliases:       ['blackjack', 'bj', '21'],
  description:   'Blackjack completo com apostas em coins e regras de cassino.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!bj <aposta> | !bj hit | !bj stand | !bj double | !bj surrender',
  category:      'games',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
