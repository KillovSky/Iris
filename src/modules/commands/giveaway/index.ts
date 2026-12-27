// Sistema de sorteios com tickets ponderados e persistência em DB.
//
// Subcomandos:
//   !giveaway start <prêmio> <min>  → inicia sorteio (mod+)
//   !giveaway join [qtd]            → participa comprando tickets com coins
//   !giveaway info                  → detalhes do sorteio ativo
//   !giveaway list                  → ranking de participantes e tickets
//   !giveaway end                   → encerra e sorteia vencedor (mod+)
//   !giveaway cancel                → cancela e devolve coins (mod+)
//   !giveaway history               → últimos 5 sorteios do grupo

import type { CommandContext } from '../contracts.js';
import type { QueryParam }     from '../../../contracts/database.js';
import { formatMention }       from '../../../utils/jid.js';
import { randomFloat } from '../../../utils/numbers.js';
import { orElse } from '../../../utils/or-else.js';

interface GiveawayRow {
  id:           number;
  chat_id:      string;
  prize:        string;
  ends_at:      number;
  ticket_price: number;
  max_tickets:  number;
  started_by:   string;
  winner_uid:   string | null;
  ended:        number;
}

interface ParticipantRow {
  uid:         string;
  tickets:     number;
  coins_spent: number;
}

const activeTimers = new Map<string, NodeJS.Timeout>(); // chatId → timer

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }

function winChancePct(myTickets: number, total: number): string {
  return total === 0 ? '0.00' : ((myTickets / total) * 100).toFixed(2);
}

function pickWinner(participants: ParticipantRow[]): string | null {
  const total = participants.reduce((acc, p) => acc + p.tickets, 0);
  if (total === 0 || participants.length === 0) return null;
  let roll = randomFloat() * total;
  for (const p of participants) {
    roll -= p.tickets;
    if (roll <= 0) return p.uid;
  }
  return participants[participants.length - 1]?.uid ?? null;
}

function formatMsLeft(ms: number): string {
  if (ms <= 0) return 'encerrado';
  const s = Math.ceil(ms / 1_000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

async function initGiveawayTables(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS giveaways (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id      TEXT    NOT NULL,
      prize        TEXT    NOT NULL,
      ends_at      INTEGER NOT NULL,
      ticket_price INTEGER NOT NULL DEFAULT 50,
      max_tickets  INTEGER NOT NULL DEFAULT 100,
      started_by   TEXT    NOT NULL,
      winner_uid   TEXT,
      ended        INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER NOT NULL DEFAULT (unixepoch()*1000)
    )
  `).catch(() => void 0);
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS giveaway_participants (
      giveaway_id  INTEGER NOT NULL,
      uid          TEXT    NOT NULL,
      tickets      INTEGER NOT NULL DEFAULT 1,
      coins_spent  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (giveaway_id, uid)
    )
  `).catch(() => void 0);
}

async function getActiveGiveaway(chatId: string, ctx: CommandContext): Promise<GiveawayRow | null> {
  return ctx.sql.general.queryOne<GiveawayRow>(
    'SELECT * FROM giveaways WHERE chat_id=? AND ended=0 LIMIT 1',
    [chatId as QueryParam],
  ).then((v) => v ?? null).catch(() => null);
}

async function getParticipants(giveawayId: number, ctx: CommandContext): Promise<ParticipantRow[]> {
  return ctx.sql.general.query<ParticipantRow>(
    `SELECT uid, tickets, coins_spent FROM giveaway_participants
     WHERE giveaway_id=? ORDER BY tickets DESC`,
    [giveawayId as QueryParam],
  ).catch(() => []);
}

async function closeGiveaway(
  giveaway: GiveawayRow, winner: string | null, ctx: CommandContext,
): Promise<void> {
  await ctx.sql.general.execute(
    'UPDATE giveaways SET ended=1, winner_uid=? WHERE id=?',
    [(winner ?? null) as QueryParam, giveaway.id as QueryParam],
  ).catch(() => void 0);
}

async function refundParticipants(
  giveaway: GiveawayRow, ctx: CommandContext,
): Promise<void> {
  const participants = await getParticipants(giveaway.id, ctx);
  for (const p of participants) {
    if (p.coins_spent > 0) {
      await ctx.sql.users.upsert(p.uid);
      await ctx.sql.users.addCoins(p.uid, 'default', p.coins_spent);
    }
  }
}

async function finishGiveaway(
  giveaway: GiveawayRow,
  ctx:      CommandContext,
  session:  CommandContext['session'],
  i18n:     CommandContext['i18n'],
): Promise<void> {
  const participants = await getParticipants(giveaway.id, ctx);
  const winner       = pickWinner(participants);

  await closeGiveaway(giveaway, winner, ctx);
  activeTimers.delete(giveaway.chat_id);

  const totalTickets = participants.reduce((a, p) => a + p.tickets, 0);

  if (winner == null) {
    await session.sendText(giveaway.chat_id,
      i18n.t('command.giveaway.ended', {
        prize:  giveaway.prize,
        winner: i18n.t('command.giveaway.history_no_winner'),
        count:  String(participants.length),
      }),
    );
    return;
  }

  const wTickets = participants.find((p) => p.uid === winner)?.tickets ?? 0;
  const chance   = winChancePct(wTickets, totalTickets);

  // Premia o vencedor com os coins arrecadados
  const totalPrize = participants.reduce((a, p) => a + p.coins_spent, 0);
  if (totalPrize > 0) {
    await ctx.sql.users.upsert(winner);
    await ctx.sql.users.addCoins(winner, 'default', totalPrize);
  }

  await session.sendText(giveaway.chat_id,
    i18n.t('command.giveaway.ended', {
      prize:  giveaway.prize,
      winner: `@${shortJid(winner)} (${chance}% de chance)`,
      count:  String(participants.length),
    }),
    { mentions: [winner] },
  );
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, perms, i18n, logger } = ctx;

  await initGiveawayTables(ctx);

  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const sub     = (args[0] ?? 'info').toLowerCase();
  const isMod   = await perms.hasLevel(userId, 'moderator');

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  logger.debug('giveaway', { sub, user: shortJid(userId) });

  // start
  if (sub === 'start' || sub === 'iniciar') {
    if (!isMod) { await session.reply(message, i18n.t('permissions.no_access')); return; }

    const prize     = args.slice(1, -1).join(' ').trim();
    const minsArg   = parseInt(args[args.length - 1] ?? '0', 10);
    const minutes   = isNaN(minsArg) || minsArg < 1 || minsArg > 1440 ? 0 : minsArg;

    if (prize === "" || minutes === 0) {
      await session.reply(message, i18n.t('command.giveaway.no_args'));
      return;
    }
    if (minutes < 1 || minutes > 1440) {
      await session.reply(message, i18n.t('command.giveaway.invalid_mins'));
      return;
    }

    const existing = await getActiveGiveaway(chatId, ctx);
    if (existing != null) {
      await session.reply(message, i18n.t('command.giveaway.already_active'));
      return;
    }

    const ticketPrice = 50;
    const maxTickets  = 100;
    const endsAt      = Date.now() + minutes * 60_000;

    await sql.general.execute(
      `INSERT INTO giveaways(chat_id,prize,ends_at,ticket_price,max_tickets,started_by)
       VALUES(?,?,?,?,?,?)`,
      [chatId, prize, endsAt,
       ticketPrice, maxTickets, userId],
    );

    await session.reply(message, i18n.t('command.giveaway.start_ok', {
      prize,
      minutes:    String(minutes),
      price:      String(ticketPrice),
      maxTickets: String(maxTickets),
    }));

    // Timer de auto-encerramento
    const giveaway = await getActiveGiveaway(chatId, ctx);
    if (giveaway != null) {
      const timer = setTimeout(() => {
        finishGiveaway(giveaway, ctx, session, i18n).catch((err: unknown) =>
          { logger.error('giveaway auto-encerramento', { err }); },
        );
      }, minutes * 60_000);
      activeTimers.set(chatId, timer);
    }
    return;
  }

  // join
  if (sub === 'join' || sub === 'participar' || sub === 'entrar') {
    const giveaway = await getActiveGiveaway(chatId, ctx);
    if (giveaway == null) {
      await session.reply(message, i18n.t('command.giveaway.no_active'));
      return;
    }

    const qtd = Math.max(1, Math.min(giveaway.max_tickets, orElse(parseInt(args[1] ?? '1', 10), 1)));
    const cost = qtd * giveaway.ticket_price;

    // Tickets atuais do usuário
    const currentEntry = await sql.general.queryOne<{ tickets: number }>(
      'SELECT tickets FROM giveaway_participants WHERE giveaway_id=? AND uid=?',
      [giveaway.id as QueryParam, userId as QueryParam],
    ).catch(() => null);
    const currentTickets = currentEntry?.tickets ?? 0;

    if (currentTickets + qtd > giveaway.max_tickets) {
      await session.reply(message, i18n.t('command.giveaway.already_in', {
        tickets: String(currentTickets),
      }));
      return;
    }

    const userRow = await sql.users.upsert(userId);
    if (userRow.coins < cost) {
      await session.reply(message, i18n.t('command.giveaway.coins_insufficient', {
        need: String(cost),
        have: String(userRow.coins),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    await sql.general.execute(`
      INSERT INTO giveaway_participants(giveaway_id,uid,tickets,coins_spent)
      VALUES(?,?,?,?)
      ON CONFLICT(giveaway_id,uid) DO UPDATE SET
        tickets=tickets+excluded.tickets,
        coins_spent=coins_spent+excluded.coins_spent
    `, [giveaway.id, userId, qtd, cost]);

    const newTotal     = currentTickets + qtd;
    const allParticipants = await getParticipants(giveaway.id, ctx);
    const totalTickets = allParticipants.reduce((a, p) => a + p.tickets, 0);

    await session.reply(message, i18n.t('command.giveaway.join_ok', {
      prize:    giveaway.prize,
      tickets:  String(newTotal),
      chance:   winChancePct(newTotal, totalTickets),
      cost:     String(cost),
      timeLeft: formatMsLeft(giveaway.ends_at - Date.now()),
    }));
    return;
  }

  // info
  if (sub === 'info' || args.length === 0) {
    const giveaway = await getActiveGiveaway(chatId, ctx);
    if (giveaway == null) {
      await session.reply(message, i18n.t('command.giveaway.no_active'));
      return;
    }

    const participants = await getParticipants(giveaway.id, ctx);
    const totalTickets = participants.reduce((a, p) => a + p.tickets, 0);
    const myEntry      = participants.find((p) => p.uid === userId);

    const myEntryText = myEntry != null
      ? i18n.t('command.giveaway.info_my_entry', {
          tickets: String(myEntry.tickets),
          chance:  winChancePct(myEntry.tickets, totalTickets),
        })
      : i18n.t('command.giveaway.info_no_entry');

    await session.reply(message, i18n.t('command.giveaway.info_display', {
      prize:    giveaway.prize,
      timeLeft: formatMsLeft(giveaway.ends_at - Date.now()),
      count:    String(participants.length),
      total:    totalTickets.toLocaleString('pt-BR'),
      price:    String(giveaway.ticket_price),
      myEntry:  myEntryText,
    }));
    return;
  }

  // list
  if (sub === 'list' || sub === 'lista') {
    const giveaway = await getActiveGiveaway(chatId, ctx);
    if (giveaway == null) { await session.reply(message, i18n.t('command.giveaway.no_active')); return; }

    const participants = await getParticipants(giveaway.id, ctx);
    if (participants.length === 0) {
      await session.reply(message, i18n.t('command.giveaway.list_empty'));
      return;
    }

    const total   = participants.reduce((a, p) => a + p.tickets, 0);
    const top20   = participants.slice(0, 20);
    const list    = top20.map((p, i) =>
      i18n.t('command.giveaway.list_entry', {
        pos:     String(i + 1),
        user:    formatMention(p.uid),
        tickets: String(p.tickets),
        chance:  winChancePct(p.tickets, total),
      }),
    ).join('\n');

    const extra = participants.length > 20
      ? i18n.t('command.giveaway.list_more', { count: String(participants.length - 20) })
      : '';

    await session.sendText(chatId,
      i18n.t('command.giveaway.list_header', {
        list:  list + (extra !== "" ? `\n${extra}` : ''),
        total: total.toLocaleString('pt-BR'),
      }),
      { mentions: top20.map((p) => p.uid), quotedMessage: message },
    );
    return;
  }

  // end
  if (sub === 'end' || sub === 'encerrar') {
    if (!isMod) { await session.reply(message, i18n.t('permissions.no_access')); return; }
    const giveaway = await getActiveGiveaway(chatId, ctx);
    if (giveaway == null) { await session.reply(message, i18n.t('command.giveaway.no_active')); return; }
    const timer = activeTimers.get(chatId);
    if (timer != null) { clearTimeout(timer); activeTimers.delete(chatId); }
    await finishGiveaway(giveaway, ctx, session, i18n);
    return;
  }

  // cancel
  if (sub === 'cancel' || sub === 'cancelar') {
    if (!isMod) { await session.reply(message, i18n.t('permissions.no_access')); return; }
    const giveaway = await getActiveGiveaway(chatId, ctx);
    if (giveaway == null) { await session.reply(message, i18n.t('command.giveaway.no_active')); return; }

    const participants = await getParticipants(giveaway.id, ctx);
    await refundParticipants(giveaway, ctx);
    await closeGiveaway(giveaway, null, ctx);

    const timer = activeTimers.get(chatId);
    if (timer != null) { clearTimeout(timer); activeTimers.delete(chatId); }

    await session.reply(message, i18n.t('command.giveaway.cancel_ok', {
      prize: giveaway.prize,
      count: String(participants.length),
    }));
    return;
  }

  // history
  if (sub === 'history' || sub === 'historico') {
    const rows = await sql.general.query<GiveawayRow>(
      'SELECT * FROM giveaways WHERE chat_id=? AND ended=1 ORDER BY id DESC LIMIT 5',
      [chatId as QueryParam],
    ).catch(() => [] as GiveawayRow[]);

    if (rows.length === 0) {
      await session.reply(message, i18n.t('command.giveaway.history_empty'));
      return;
    }

    const winnerJids: string[] = [];
    const list = rows.map((r, i) =>
      i18n.t('command.giveaway.history_entry', {
        pos:    String(i + 1),
        prize:  r.prize,
        winner: r.winner_uid != null
          ? (() => { winnerJids.push(r.winner_uid); return formatMention(r.winner_uid); })()
          : i18n.t('command.giveaway.history_no_winner'),
      }),
    ).join('\n\n');

    await session.replyWithMentions(message, i18n.t('command.giveaway.history_header', { list }), winnerJids);
    return;
  }

  // Fallback → menu de ajuda
  await session.reply(message, i18n.t('command.giveaway.help'));
}

export const meta = {
  name:          'giveaway',
  aliases:       ['giveaway', 'raffle', 'giveway'],
  description:   'Sorteios ponderados por tickets. Participe com Í-Coins!',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!giveaway start <prêmio> <min> | join [qtd] | info | list | end | cancel | history',
  category:      'economy',
} as const;

export default { handler, meta };
export { handler };
