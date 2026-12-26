// `!leilao` - leilão fictício entre membros do grupo, com coins do próprio bot.
//
// Uso:
//   !leilao iniciar "Item" <lance_minimo>   → abre o leilão (mod+)
//   !leilao dar <valor>                      → dá um lance (precisa ser maior que o atual)
//   !leilao ver                              → mostra o leilão atual
//   !leilao encerrar                         → fecha e cobra do vencedor (mod+ ou quem abriu)
//   !leilao cancelar                         → cancela sem cobrar ninguém (mod+)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const AUCTION_DURATION_MS = 5 * 60_000;

interface Auction {
  readonly item: string;
  readonly minBid: number;
  readonly startedBy: string;
  readonly startedAt: number;
  highestBid: number;
  highestBidder: string | null;
}

const AUCTIONS = new Map<string, Auction>();

function parseItemAndBid(rest: string): { item: string; minBid: number } | null {
  const match = /^"([^"]+)"\s+(\d+)$/.exec(rest.trim());
  if (match == null) return null;
  const minBid = Number(match[2]);
  if (!Number.isInteger(minBid) || minBid < 1) return null;
  return { item: match[1] ?? '', minBid };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'ver').toLowerCase();

  if (sub === 'ver' || sub === 'show' || sub === '') {
    const auction = AUCTIONS.get(chatId);
    if (auction == null) {
      await session.reply(message, i18n.t('command.leilao.empty'));
      return;
    }
    const remainingMs = AUCTION_DURATION_MS - (Date.now() - auction.startedAt);
    await session.reply(message, i18n.t('command.leilao.current', {
      item: auction.item,
      bid: String(auction.highestBid),
      bidder: auction.highestBidder != null ? `@${shortJid(auction.highestBidder)}` : '—',
      minutes: String(Math.max(0, Math.ceil(remainingMs / 60_000))),
    }));
    return;
  }

  if (sub === 'dar' || sub === 'bid') {
    const auction = AUCTIONS.get(chatId);
    if (auction == null) {
      await session.reply(message, i18n.t('command.leilao.empty'));
      return;
    }
    const value = Number(args[1]);
    if (!Number.isInteger(value) || value <= auction.highestBid) {
      await session.reply(message, i18n.t('command.leilao.bid_too_low', { min: String(auction.highestBid + 1) }));
      return;
    }

    const user = await sql.users.findById(sender.id, 'default');
    if (user == null || user.coins < value) {
      await session.reply(message, i18n.t('command.leilao.not_enough_coins', { have: String(user?.coins ?? 0) }));
      return;
    }

    auction.highestBid = value;
    auction.highestBidder = sender.id;

    await session.replyWithMentions(message, i18n.t('command.leilao.bid_placed', {
      bidder: `@${shortJid(sender.id)}`, value: String(value), item: auction.item,
    }), [sender.id]);
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');

  if (sub === 'iniciar' || sub === 'start') {
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    if (AUCTIONS.has(chatId)) {
      await session.reply(message, i18n.t('command.leilao.already_running'));
      return;
    }
    const parsed = parseItemAndBid(args.slice(1).join(' '));
    if (parsed == null) {
      await session.reply(message, usageTip('!leilao iniciar "Item" <lance_minimo>', 'Ex: !leilao iniciar "Direito de escolher o filme" 100'));
      return;
    }
    AUCTIONS.set(chatId, {
      item: parsed.item, minBid: parsed.minBid, startedBy: sender.id, startedAt: Date.now(),
      highestBid: parsed.minBid - 1, highestBidder: null,
    });
    await session.reply(message, i18n.t('command.leilao.started', {
      item: parsed.item, minBid: String(parsed.minBid), minutes: String(AUCTION_DURATION_MS / 60_000),
    }));
    return;
  }

  if (sub === 'cancelar' || sub === 'cancel') {
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    if (!AUCTIONS.has(chatId)) {
      await session.reply(message, i18n.t('command.leilao.empty'));
      return;
    }
    AUCTIONS.delete(chatId);
    await session.reply(message, i18n.t('command.leilao.cancelled'));
    return;
  }

  if (sub === 'encerrar' || sub === 'end') {
    const auction = AUCTIONS.get(chatId);
    if (auction == null) {
      await session.reply(message, i18n.t('command.leilao.empty'));
      return;
    }
    if (sender.id !== auction.startedBy && !isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }

    AUCTIONS.delete(chatId);

    if (auction.highestBidder == null) {
      await session.reply(message, i18n.t('command.leilao.ended_no_bids', { item: auction.item }));
      return;
    }

    const winner = await sql.users.findById(auction.highestBidder, 'default');
    if (winner == null || winner.coins < auction.highestBid) {
      await session.reply(message, i18n.t('command.leilao.winner_cant_pay', {
        bidder: `@${shortJid(auction.highestBidder)}`, item: auction.item,
      }));
      return;
    }

    await sql.users.addCoins(auction.highestBidder, 'default', -(auction.highestBid));

    await session.replyWithMentions(message, i18n.t('command.leilao.ended', {
      item: auction.item, bidder: `@${shortJid(auction.highestBidder)}`, value: String(auction.highestBid),
    }), [auction.highestBidder]);
    return;
  }

  await session.reply(message, i18n.t('command.leilao.help'));
}

export const meta = {
  name:          'leilao',
  aliases:       ['leilao', 'leilão', 'auction'],
  description:   'Leilão fictício de um item entre membros do grupo, pago em coins.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!leilao iniciar "Item" <lance_minimo> | dar <valor> | ver | encerrar | cancelar',
  category:      'economy',
} as const;

export default { handler, meta };
export { handler };
