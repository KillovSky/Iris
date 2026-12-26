// Bolsa de valores fictícia - preços flutuam sozinhos (bucket de 15min, ver
// `utils/modules/stocks.ts`), sem nenhum cron.
//
//   !bolsa                     → preços atuais + seu portfólio
//   !bolsa comprar <empresa> <qtd>
//   !bolsa vender <empresa> <qtd>
import type { CommandModule, CommandContext } from '../contracts.js';
import { COMPANIES, getCompany, priceAt, previousPrice, minutesUntilNextBucket } from '../../../utils/modules/stocks.js';

const SERVER = 'default';

async function getHoldings(ctx: CommandContext, userId: string): Promise<Map<string, number>> {
  const rows = await ctx.sql.extras.query<{ company: string; qty: number }>(
    `SELECT company, qty FROM stocks WHERE user_id = ? AND server = ? AND qty > 0`,
    [userId, SERVER],
  );
  return new Map(rows.map((r) => [r.company, r.qty]));
}

async function handleStatus(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, i18n } = ctx;
  const now      = Date.now();
  const holdings = await getHoldings(ctx, userId);

  const lines = COMPANIES.map((c) => {
    const price = priceAt(c, now);
    const prev  = previousPrice(c, now);
    const arrow = price > prev ? '📈' : price < prev ? '📉' : '➡️';
    const held  = holdings.get(c.id) ?? 0;
    return i18n.t('command.bolsa.company_line', {
      emoji: c.emoji, name: c.name, id: c.id, price: price.toLocaleString('pt-BR'), arrow,
      held: held > 0 ? i18n.t('command.bolsa.held_suffix', { qty: held }) : '',
    });
  });

  await session.reply(message, i18n.t('command.bolsa.status', {
    list: lines.join('\n'), minutes: minutesUntilNextBucket(now),
  }));
}

async function handleBuy(ctx: CommandContext, userId: string, companyId: string, qtyArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const company = getCompany(companyId);
  if (company == null) {
    await session.reply(message, i18n.t('command.bolsa.invalid_company', { list: COMPANIES.map((c) => c.id).join(', ') }));
    return;
  }
  const qty = Math.max(1, (Number.isNaN(parseInt(qtyArg, 10)) ? 1 : parseInt(qtyArg, 10)));
  const price = priceAt(company);
  const cost  = price * qty;

  const user = await sql.users.upsert(userId);
  if (user.coins < cost) {
    await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
      cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, SERVER, -(cost));
  await sql.extras.execute(
    `INSERT INTO stocks (user_id, server, company, qty) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, server, company) DO UPDATE SET qty = qty + ?`,
    [userId, SERVER, company.id, qty, qty],
  );

  await session.reply(message, i18n.t('command.bolsa.bought', {
    emoji: company.emoji, name: company.name, qty, price: price.toLocaleString('pt-BR'), cost: cost.toLocaleString('pt-BR'),
  }));
}

async function handleSell(ctx: CommandContext, userId: string, companyId: string, qtyArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const company = getCompany(companyId);
  if (company == null) {
    await session.reply(message, i18n.t('command.bolsa.invalid_company', { list: COMPANIES.map((c) => c.id).join(', ') }));
    return;
  }

  const holdings = await getHoldings(ctx, userId);
  const have = holdings.get(company.id) ?? 0;
  const qty  = Math.max(1, (Number.isNaN(parseInt(qtyArg, 10)) ? have : parseInt(qtyArg, 10)));

  if (have < qty) {
    await session.reply(message, i18n.t('command.bolsa.not_enough_shares', { have, name: company.name }));
    return;
  }

  const price   = priceAt(company);
  const revenue = price * qty;

  await sql.extras.execute(
    `UPDATE stocks SET qty = qty - ? WHERE user_id = ? AND server = ? AND company = ?`,
    [qty, userId, SERVER, company.id],
  );
  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, SERVER, revenue);

  await session.reply(message, i18n.t('command.bolsa.sold', {
    emoji: company.emoji, name: company.name, qty, price: price.toLocaleString('pt-BR'), revenue: revenue.toLocaleString('pt-BR'),
  }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (['comprar', 'buy'].includes(sub)) { await handleBuy(ctx, userId, args[1] ?? '', args[2] ?? '1'); return; }
  if (['vender', 'sell'].includes(sub)) { await handleSell(ctx, userId, args[1] ?? '', args[2] ?? ''); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.bolsa.help'));
    return;
  }

  await handleStatus(ctx, userId);
}

export const meta = {
  name:          'bolsa',
  aliases:       ['bolsa', 'stocks', 'acoes', 'ações'],
  description:   'Bolsa de valores fictícia: compre e venda ações com preços que flutuam sozinhos.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!bolsa | comprar <empresa> <qtd> | vender <empresa> <qtd>',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
