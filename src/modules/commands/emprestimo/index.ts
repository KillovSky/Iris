// Empréstimos com juros e prazo, usando coins do próprio bot.
//
//   !emprestimo               → status do seu empréstimo atual (se houver)
//   !emprestimo pegar <qtd>   → pega um empréstimo novo
//   !emprestimo pagar [qtd]   → paga (parcial ou total)
import type { CommandModule, CommandContext } from '../contracts.js';

const SERVER = 'default';
const INTEREST_RATE   = 0.20; // 20% de juros sobre o valor pego
const TERM_SECONDS     = 3 * 24 * 60 * 60; // 3 dias de prazo
const MAX_LOAN         = 10_000;
const LATE_XP_PENALTY  = 100;

interface LoanRow { principal: number; owed: number; taken_at: number; due_at: number; defaulted: number; }

async function initLoanTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.extras.execute(`
    CREATE TABLE IF NOT EXISTS loans (
      user_id   TEXT    NOT NULL,
      server    TEXT    NOT NULL DEFAULT 'default',
      principal INTEGER NOT NULL,
      owed      INTEGER NOT NULL,
      taken_at  INTEGER NOT NULL,
      due_at    INTEGER NOT NULL,
      defaulted INTEGER NOT NULL DEFAULT 0 CHECK (defaulted IN (0, 1)),
      PRIMARY KEY (user_id, server)
    )
  `).catch(() => void 0);
}

function formatDuration(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  if (d > 0) return `${d}d${h}h`;
  return `${h}h`;
}

async function getLoan(ctx: CommandContext, userId: string): Promise<LoanRow | undefined> {
  return ctx.sql.extras.queryOne<LoanRow>(
    `SELECT principal, owed, taken_at, due_at, defaulted FROM loans WHERE user_id = ? AND server = ?`,
    [userId, SERVER],
  );
}

async function handleStatus(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, i18n } = ctx;
  const loan = await getLoan(ctx, userId);

  if (loan == null) {
    await session.reply(message, i18n.t('command.emprestimo.no_loan', { max: MAX_LOAN.toLocaleString('pt-BR') }));
    return;
  }

  const now = Math.floor(Date.now() / 1_000);
  const overdue = now > loan.due_at;

  await session.reply(message, i18n.t(overdue ? 'command.emprestimo.status_overdue' : 'command.emprestimo.status', {
    owed: loan.owed.toLocaleString('pt-BR'),
    principal: loan.principal.toLocaleString('pt-BR'),
    remaining: overdue ? '0' : formatDuration(loan.due_at - now),
  }));
}

async function handleBorrow(ctx: CommandContext, userId: string, amountArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const existing = await getLoan(ctx, userId);
  if (existing != null) {
    await session.reply(message, i18n.t('command.emprestimo.already_has_loan', { owed: existing.owed.toLocaleString('pt-BR') }));
    return;
  }

  const amount = parseInt(amountArg, 10);
  if (Number.isNaN(amount) || amount < 1 || amount > MAX_LOAN) {
    await session.reply(message, i18n.t('command.emprestimo.invalid_amount', { max: MAX_LOAN.toLocaleString('pt-BR') }));
    return;
  }

  const owed = Math.round(amount * (1 + INTEREST_RATE));
  const now  = Math.floor(Date.now() / 1_000);

  await sql.extras.execute(
    `INSERT INTO loans (user_id, server, principal, owed, taken_at, due_at, defaulted) VALUES (?, ?, ?, ?, ?, ?, 0)`,
    [userId, SERVER, amount, owed, now, now + TERM_SECONDS],
  );

  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, SERVER, amount);

  await session.reply(message, i18n.t('command.emprestimo.borrowed', {
    amount: amount.toLocaleString('pt-BR'), owed: owed.toLocaleString('pt-BR'), days: Math.round(TERM_SECONDS / 86_400),
  }));
}

async function handlePay(ctx: CommandContext, userId: string, amountArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const loan = await getLoan(ctx, userId);
  if (loan == null) {
    await session.reply(message, i18n.t('command.emprestimo.no_loan_to_pay'));
    return;
  }

  const user = await sql.users.upsert(userId);
  const amount = Math.min(loan.owed, Math.max(1, (Number.isNaN(parseInt(amountArg, 10)) ? loan.owed : parseInt(amountArg, 10))));

  if (user.coins < amount) {
    await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
      cost: amount.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, SERVER, -(amount));
  const remaining = loan.owed - amount;

  if (remaining <= 0) {
    await sql.extras.execute(`DELETE FROM loans WHERE user_id = ? AND server = ?`, [userId, SERVER]);
    await session.reply(message, i18n.t('command.emprestimo.paid_off', { amount: amount.toLocaleString('pt-BR') }));
  } else {
    await sql.extras.execute(`UPDATE loans SET owed = ? WHERE user_id = ? AND server = ?`, [remaining, userId, SERVER]);
    await session.reply(message, i18n.t('command.emprestimo.paid_partial', {
      amount: amount.toLocaleString('pt-BR'), remaining: remaining.toLocaleString('pt-BR'),
    }));
  }
}

/** Marca o empréstimo como inadimplente. Chamado sob demanda, não há cron. */
async function checkDefault(ctx: CommandContext, userId: string): Promise<void> {
  const loan = await getLoan(ctx, userId);
  if (loan == null || loan.defaulted === 1) return;
  const now = Math.floor(Date.now() / 1_000);
  if (now <= loan.due_at) return;

  await ctx.sql.extras.execute(`UPDATE loans SET defaulted = 1 WHERE user_id = ? AND server = ?`, [userId, SERVER]);
  const leveling = await ctx.sql.leveling.upsert(userId, 'global').catch(() => null);
  if (leveling != null) {
    await ctx.sql.leveling.addXp(userId, 'global', SERVER, -Math.min(leveling.xp, LATE_XP_PENALTY)).catch(() => void 0);
  }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  await initLoanTable(ctx);
  await checkDefault(ctx, userId);

  if (['pegar', 'borrow', 'take'].includes(sub)) { await handleBorrow(ctx, userId, args[1] ?? ''); return; }
  if (['pagar', 'pay'].includes(sub))            { await handlePay(ctx, userId, args[1] ?? ''); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.emprestimo.help'));
    return;
  }

  await handleStatus(ctx, userId);
}

/** `true` se o usuário está inadimplente agora - usado pelo `!perfil` pro badge de "caloteiro". */
export async function isDefaulted(ctx: CommandContext, userId: string): Promise<boolean> {
  const loan = await ctx.sql.extras.queryOne<{ defaulted: number }>(
    `SELECT defaulted FROM loans WHERE user_id = ? AND server = 'default'`, [userId],
  ).catch(() => undefined);
  return (loan?.defaulted ?? 0) === 1;
}

export const meta = {
  name:          'emprestimo',
  aliases:       ['emprestimo', 'loan', 'emprestar'],
  description:   'Pegue coins emprestado do banco do bot, com juros e prazo. Atraso custa XP e o badge de caloteiro.',
  category:      'economy',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!emprestimo | pegar <qtd> | pagar [qtd]',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
