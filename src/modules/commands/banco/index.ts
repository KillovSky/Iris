// Painel de "Banco" - cofre seguro, protegido de `!steal`/`!roubar`.
//
// Subcomandos:
//   !banco                    → saldo: conta (ativa) vs banco (protegido)
//   !banco depositar <N|tudo> → move coins da conta pro banco
//   !banco sacar <N|tudo>     → move coins do banco pra conta
//   !banco top                → ranking de saldo bancário (protegido) do grupo
//   !banco --help             → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid }      from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, args, sql } = ctx;
  const selfId  = message.sender.id;
  const chatId  = message.chat.id;
  const isGroup = message.chat.isGroup;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.banco.help'));
    return;
  }

  const invoked      = (message.command ?? '').toLowerCase();
  const DEPOSIT_SUBS = new Set(['depositar', 'deposit', 'dep']);
  const WITHDRAW_SUBS = new Set(['sacar', 'withdraw', 'saque']);
  const TOP_SUBS      = new Set(['top', 'ranking']);
  const usedShortcut = DEPOSIT_SUBS.has(invoked) || WITHDRAW_SUBS.has(invoked) || TOP_SUBS.has(invoked);
  const sub          = usedShortcut ? invoked : (argl[0] ?? '');
  // Se veio via `!banco depositar N`, args[0] é a palavra do subcomando e o
  // valor está em args[1]; se veio via alias direto `!depositar N`, o valor
  // já é args[0].
  const amountArg    = usedShortcut ? args[0] : args[1];

  // Depositar
  if (DEPOSIT_SUBS.has(sub)) {
    const user   = await sql.bank.upsert(selfId, 'default');
    const wanted = (amountArg ?? '').toLowerCase();
    const amount = wanted === 'tudo' || wanted === 'all'
      ? user.coins
      : Math.floor(Number(amountArg));

    if (!Number.isFinite(amount) || amount < 1) {
      await session.reply(message, i18n.t('command.banco.invalid_amount'));
      return;
    }
    if (user.coins < amount) {
      await session.reply(message, i18n.t('command.banco.insufficient_account', { balance: String(user.coins) }));
      return;
    }

    await sql.bank.deposit(selfId, 'default', amount);
    const after = await sql.bank.upsert(selfId, 'default');
    await session.reply(message, i18n.t('command.banco.deposit_ok', {
      amount: amount.toLocaleString('pt-BR'),
      account: after.coins.toLocaleString('pt-BR'),
      bank: after.bank.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Sacar
  if (WITHDRAW_SUBS.has(sub)) {
    const user   = await sql.bank.upsert(selfId, 'default');
    const wanted = (amountArg ?? '').toLowerCase();
    const amount = wanted === 'tudo' || wanted === 'all'
      ? user.bank
      : Math.floor(Number(amountArg));

    if (!Number.isFinite(amount) || amount < 1) {
      await session.reply(message, i18n.t('command.banco.invalid_amount'));
      return;
    }
    if (user.bank < amount) {
      await session.reply(message, i18n.t('command.banco.insufficient_bank', { balance: String(user.bank) }));
      return;
    }

    await sql.bank.withdraw(selfId, 'default', amount);
    const after = await sql.bank.upsert(selfId, 'default');
    await session.reply(message, i18n.t('command.banco.withdraw_ok', {
      amount: amount.toLocaleString('pt-BR'),
      account: after.coins.toLocaleString('pt-BR'),
      bank: after.bank.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Ranking bancário
  if (TOP_SUBS.has(sub)) {
    if (!isGroup) {
      await session.reply(message, i18n.t('command.banco.group_only'));
      return;
    }
    const rows = await sql.general.query<{ id: string; bank: number }>(
      `SELECT id, bank FROM users WHERE server = 'default' ORDER BY bank DESC LIMIT 10`,
    ).catch(() => []);
    if (rows.length === 0 || rows.every((r) => r.bank === 0)) {
      await session.reply(message, i18n.t('command.banco.top_empty'));
      return;
    }
    const MEDALS = ['🥇','🥈','🥉','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];
    const lines  = rows.map((r, i) =>
      `${MEDALS[i] ?? `${i+1}.`} *@${shortJid(r.id)}* — ${r.bank.toLocaleString('pt-BR')} coins`
    );
    await session.sendText(chatId,
      i18n.t('command.banco.top_result', { list: lines.join('\n') }),
      { mentions: rows.map((r) => r.id), quotedMessage: message },
    );
    return;
  }

  // Painel de saldo
  const tInfo  = resolveTarget(ctx);
  const target = tInfo.jid;
  const row    = await sql.bank.upsert(target, 'default');
  const name   = tInfo.isSelf ? (message.sender.displayName ?? shortJid(selfId)) : `@${shortJid(target)}`;

  const panel =
    `🏦 *Banco de ${name}*\n` +
    `_cofre seguro — protegido de !roubar_\n\n` +
    `💳 Conta (ativo): ${row.coins.toLocaleString('pt-BR')} coins\n` +
    `🔒 Banco (protegido): *${row.bank.toLocaleString('pt-BR')} coins*\n\n` +
    `Use \`!banco depositar <N|tudo>\` ou \`!banco sacar <N|tudo>\`.`;

  const mentions = target !== selfId ? [target] : [];
  await session.sendText(chatId, panel, { mentions, quotedMessage: message });
}

export const meta = {
  name:        'Banco',
  aliases:     ['banco', 'bank', 'cofre', 'vault', 'depositar', 'deposit', 'sacar', 'withdraw'],
  description: 'Cofre seguro de coins, protegido de !roubar. Deposite/saque entre conta e banco.',
  usage:       '!banco | !banco depositar <N|tudo> | !banco sacar <N|tudo> | !banco top',
  requiredLevel: 'user' as const,
  category:    'economy',
} as const;

export default { handler, meta } satisfies CommandModule;
