// Painel de "Conta" do usuário - o saldo ATIVO e NÃO SEGURO: coins soltos e materiais minerados.
//
// Subcomandos:
//   !eco                    → painel geral (Conta) de quem chamou
//   !eco @user              → painel de outro usuário
//   !eco pagar @user <N>    → transfere N coins (com taxa) para @user
//   !eco doar @user <mat> <N> → doa N unidades de um material (sem taxa)
//   !eco top                → ranking de coins do grupo
//   !eco --help             → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';

import { shortJid }      from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';
import { MATERIAL_KEYS, MATERIAL_EMOJIS, MATERIAL_VALUE, type MaterialKey } from '../../../utils/modules/materials.js';
import { addToPot } from '../../../utils/modules/lottery.js';

const TRANSFER_LIMIT = 10_000;

/** Imposto progressivo: quanto maior o saldo do remetente, maior a taxa. */
function progressiveFeeRate(senderBalance: number): number {
  if (senderBalance >= 50_000) return 0.12;
  if (senderBalance >= 10_000) return 0.08;
  if (senderBalance >= 1_000)  return 0.05;
  return 0.02;
}

async function getMaterials(userId: string, sql: CommandContext['sql']): Promise<Record<MaterialKey, number>> {
  const row = await sql.leveling.upsert(userId, 'global');
  const out = {} as Record<MaterialKey, number>;
  for (const k of MATERIAL_KEYS) out[k] = (row as unknown as Partial<Record<MaterialKey, number>>)[k] ?? 0;
  return out;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, args, sql } = ctx;
  const selfId  = message.sender.id;
  const chatId  = message.chat.id;
  const isGroup = message.chat.isGroup;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.economia.help'));
    return;
  }

  // Aceita `!eco pagar @user 100` e o alias direto `!pagar @user 100`.
  const invoked      = (message.command ?? '').toLowerCase();
  const PAY_SUBS      = new Set(['pagar', 'pay', 'transferir', 'transfer']);
  const DOAR_SUBS      = new Set(['doar', 'dar', 'give']);
  const TOP_SUBS      = new Set(['top', 'ranking']);
  const usedShortcut = PAY_SUBS.has(invoked) || DOAR_SUBS.has(invoked) || TOP_SUBS.has(invoked);
  const sub          = usedShortcut ? invoked : (argl[0] ?? '');
  // Índice em `args` de onde começa a busca de alvo: se veio por subcomando
  // dentro de !eco, args[0] é a palavra do subcomando e deve ser pulada.
  const targetArgIndex = usedShortcut ? 0 : 1;

  // Transferência de coins: !eco pagar @user N  |  !pagar @user N
  if (PAY_SUBS.has(sub)) {
    // resolveTarget cobre menção, reply, número, JID e LID.
    const target = resolveTarget(ctx, targetArgIndex);
    const amount = Number(args[args.length - 1]);

    if (target.origin === 'self' || target.jid === selfId) {
      await session.reply(message, i18n.t('command.economia.pay_no_target'));
      return;
    }
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < 1 || amount > TRANSFER_LIMIT) {
      await session.reply(message, i18n.t('command.economia.pay_invalid', { limit: String(TRANSFER_LIMIT) }));
      return;
    }

    const senderRow = await sql.users.findById(selfId, 'default');
    const coinSelf  = senderRow?.coins ?? 0;
    if (coinSelf < amount) {
      await session.reply(message, i18n.t('command.economia.pay_broke', { balance: String(coinSelf) }));
      return;
    }

    const feeRate  = progressiveFeeRate(coinSelf);
    const fee      = Math.ceil(amount * feeRate);
    const received = amount - fee;

    await sql.users.addCoins(selfId, 'default', -amount);
    await sql.users.upsert(target.jid, 'default');
    await sql.users.addCoins(target.jid, 'default', received);

    // Redistribui a taxa pro pote coletivo do grupo (só faz sentido em grupo).
    if (message.chat.isGroup && fee > 0) {
      await addToPot(chatId, fee, sql.general).catch(() => void 0);
    }

    await session.sendText(chatId, i18n.t('command.economia.transfer_done', {
      from: shortJid(selfId), to: shortJid(target.jid), amount,
      fee_pct: Math.round(feeRate * 100), fee, received,
    }), { mentions: [selfId, target.jid], quotedMessage: message });
    return;
  }

  // Doação de materiais: !eco doar @user <material> <N>  |  !doar ...
  if (DOAR_SUBS.has(sub)) {
    const target = resolveTarget(ctx, targetArgIndex);
    const scanFrom = usedShortcut ? 0 : 1;
    const matArg = (args.find((a, i) => i >= scanFrom && !a.startsWith('-') && !/^\d+$/.test(a) && !a.includes('@')) ?? '').toLowerCase();
    const amount = Number(args[args.length - 1]);
    const matKey = MATERIAL_KEYS.find((k) => k === matArg);

    if (target.origin === 'self' || target.jid === selfId) {
      await session.reply(message, i18n.t('command.economia.pay_no_target'));
      return;
    }
    if (matKey == null) {
      await session.reply(message, i18n.t('command.economia.doar_invalid_material', {
        options: MATERIAL_KEYS.join(', '),
      }));
      return;
    }
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < 1) {
      await session.reply(message, i18n.t('command.economia.pay_invalid', { limit: '999999' }));
      return;
    }

    const selfMats = await getMaterials(selfId, sql);
    if (selfMats[matKey] < amount) {
      await session.reply(message, i18n.t('command.economia.doar_no_material', {
        material: matKey, have: String(selfMats[matKey]),
      }));
      return;
    }

    await sql.leveling.upsert(target.jid, 'global');
    await sql.general.execute(
      `UPDATE leveling SET ${matKey} = ${matKey} - ? WHERE user_id=? AND group_id='global' AND server='default'`,
      [amount, selfId],
    );
    await sql.general.execute(
      `UPDATE leveling SET ${matKey} = ${matKey} + ? WHERE user_id=? AND group_id='global' AND server='default'`,
      [amount, target.jid],
    );

    await session.sendText(chatId, i18n.t('command.economia.donation_done', {
      from: shortJid(selfId), to: shortJid(target.jid), emoji: MATERIAL_EMOJIS[matKey], amount, material: matKey,
    }), { mentions: [selfId, target.jid], quotedMessage: message });
    return;
  }

  // Ranking de coins do grupo: !eco top  |  !top
  if (TOP_SUBS.has(sub)) {
    if (!isGroup) {
      await session.reply(message, i18n.t('command.economia.group_only'));
      return;
    }
    const rows = await sql.bank.topByCoins('default', 10);
    if (rows.length === 0 || rows.every((r) => r.coins === 0)) {
      await session.reply(message, i18n.t('command.economia.top_empty'));
      return;
    }
    const MEDALS = ['🥇','🥈','🥉','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];
    const lines  = rows.map((r, i) =>
      `${MEDALS[i] ?? `${i+1}.`} *@${shortJid(r.id)}* — ${r.coins.toLocaleString('pt-BR')} coins`
    );
    await session.sendText(chatId,
      i18n.t('command.economia.top_result', { list: lines.join('\n') }),
      { mentions: rows.map((r) => r.id), quotedMessage: message }
    );
    return;
  }

  // Painel de Conta
  const tInfo   = resolveTarget(ctx);
  const target  = tInfo.jid;
  const row     = await sql.users.findById(target, 'default');
  const name    = tInfo.isSelf ? (message.sender.displayName ?? shortJid(selfId)) : `@${shortJid(target)}`;

  const coin = row?.coins ?? 0;
  const bank = row?.bank  ?? 0;
  const mats = await getMaterials(target, sql);
  const matTotal  = MATERIAL_KEYS.reduce((s, k) => s + mats[k], 0);
  const matValue  = MATERIAL_KEYS.reduce((s, k) => s + mats[k] * MATERIAL_VALUE[k], 0);

  const panel =
    `💼 *Conta de ${name}*\n` +
    `_saldo ativo — pode ser roubado em !roubar_\n\n` +
    `💰 *Coins:* ${coin.toLocaleString('pt-BR')}\n\n` +
    `⛏️ *Materiais* (${matTotal} un.):\n` +
    `  🪨 Pedra: ${mats.stone}   🪵 Madeira: ${mats.wood}\n` +
    `  ⚙️ Ferro: ${mats.iron}   🟡 Ouro: ${mats.gold}\n` +
    `  🔴 Rubi: ${mats.rubi}   💎 Diamante: ${mats.diamond}\n\n` +
    `📊 Riqueza em conta (roubável): *${(coin + matValue).toLocaleString('pt-BR')} coins*\n` +
    `🏦 Banco (protegido): *${bank.toLocaleString('pt-BR')} coins* — use \`!banco\` para depositar/sacar`;

  const mentions = target !== selfId ? [target] : [];
  await session.sendText(chatId, panel, { mentions, quotedMessage: message });
}

export const meta = {
  name:        'Economia',
  aliases:     ['eco','economia','wallet','carteira','saldo','balance','pagar','pay','transfer','transferir','doar','dar'],
  description: 'Painel de Conta: coins e materiais ativos (roubáveis), transferências, doações e ranking.',
  usage:       '!eco | !eco @user | !eco pagar @user <N> | !eco doar @user <material> <N> | !eco top',
  requiredLevel: 'user' as const,
  category:    'economy',
} as const;

export default { handler, meta } satisfies CommandModule;
