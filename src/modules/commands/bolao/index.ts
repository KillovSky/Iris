// `!bolao` - bolão fictício entre membros do grupo, com coins fictícias do próprio bot - nunca
// dinheiro real, nunca aposta esportiva real.
//
// Uso:
//   !bolao criar "Pergunta" opcao1 | opcao2 | opcao3     → abre (mod+)
//   !bolao apostar <numero_opcao> <valor>                 → aposta
//   !bolao ver                                             → mostra estado atual
//   !bolao resolver <numero_opcao_vencedora>               → paga os vencedores (mod+)
//   !bolao cancelar                                        → devolve as apostas (mod+)
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const MIN_BET = 10;
const MAX_BET = 5_000;

interface Bet { readonly userId: string; readonly option: number; readonly amount: number }
interface Bolao {
  readonly question: string;
  readonly options:  string[];
  readonly bets:     Bet[];
  readonly createdBy: string;
}

const BOLOES = new Map<string, Bolao>();

function parseOptions(rest: string): { question: string; options: string[] } | null {
  const match = /^"([^"]+)"\s+(.+)$/.exec(rest.trim());
  if (match == null) return null;
  const options = (match[2] ?? '').split('|').map((o) => o.trim()).filter((o) => o.length > 0);
  if (options.length < 2 || options.length > 6) return null;
  return { question: match[1] ?? '', options };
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
    const bolao = BOLOES.get(chatId);
    if (bolao == null) {
      await session.reply(message, i18n.t('command.bolao.empty'));
      return;
    }
    const totals = bolao.options.map((_, idx) =>
      bolao.bets.filter((b) => b.option === idx).reduce((sum, b) => sum + b.amount, 0));
    const lines = bolao.options.map((opt, idx) => `${idx + 1}. ${opt} — ${totals[idx]} coin(s) apostado(s)`);
    await session.reply(message, i18n.t('command.bolao.current', { question: bolao.question, list: lines.join('\n') }));
    return;
  }

  if (sub === 'apostar' || sub === 'bet') {
    const bolao = BOLOES.get(chatId);
    if (bolao == null) {
      await session.reply(message, i18n.t('command.bolao.empty'));
      return;
    }
    const optionIdx = Number(args[1]) - 1;
    const amount = Number(args[2]);

    if (!Number.isInteger(optionIdx) || optionIdx < 0 || optionIdx >= bolao.options.length) {
      await session.reply(message, usageTip('!bolao apostar <numero_opcao> <valor>', 'Veja as opções com !bolao ver'));
      return;
    }
    if (!Number.isInteger(amount) || amount < MIN_BET || amount > MAX_BET) {
      await session.reply(message, i18n.t('command.bolao.invalid_amount', { min: String(MIN_BET), max: String(MAX_BET) }));
      return;
    }
    if (bolao.bets.some((b) => b.userId === sender.id)) {
      await session.reply(message, i18n.t('command.bolao.already_bet'));
      return;
    }

    const user = await sql.users.findById(sender.id, 'default');
    if (user == null || user.coins < amount) {
      await session.reply(message, i18n.t('command.bolao.not_enough_coins', { have: String(user?.coins ?? 0) }));
      return;
    }

    await sql.users.addCoins(sender.id, 'default', -(amount));
    bolao.bets.push({ userId: sender.id, option: optionIdx, amount });

    await session.reply(message, i18n.t('command.bolao.bet_placed', {
      option: bolao.options[optionIdx] ?? '?', amount: String(amount),
    }));
    return;
  }

  const isMod = await perms.hasLevel(sender.id, 'moderator');

  if (sub === 'criar' || sub === 'create') {
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    if (BOLOES.has(chatId)) {
      await session.reply(message, i18n.t('command.bolao.already_running'));
      return;
    }
    const parsed = parseOptions(args.slice(1).join(' '));
    if (parsed == null) {
      await session.reply(message, usageTip(
        '!bolao criar "Pergunta" opcao1 | opcao2 | opcao3',
        'Ex: !bolao criar "Quem chega atrasado na festa?" Ana | Bruno | Ninguém',
      ));
      return;
    }
    BOLOES.set(chatId, { question: parsed.question, options: parsed.options, bets: [], createdBy: sender.id });
    await session.reply(message, i18n.t('command.bolao.created', {
      question: parsed.question,
      options: parsed.options.map((o, i) => `${i + 1}. ${o}`).join('\n'),
    }));
    return;
  }

  if (sub === 'cancelar' || sub === 'cancel') {
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    const bolao = BOLOES.get(chatId);
    if (bolao == null) {
      await session.reply(message, i18n.t('command.bolao.empty'));
      return;
    }
    for (const bet of bolao.bets) {
      const u = await sql.users.findById(bet.userId, 'default');
      if (u != null) await sql.users.addCoins(bet.userId, 'default', bet.amount);
    }
    BOLOES.delete(chatId);
    await session.reply(message, i18n.t('command.bolao.cancelled', { count: String(bolao.bets.length) }));
    return;
  }

  if (sub === 'resolver' || sub === 'resolve') {
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    const bolao = BOLOES.get(chatId);
    if (bolao == null) {
      await session.reply(message, i18n.t('command.bolao.empty'));
      return;
    }
    const winIdx = Number(args[1]) - 1;
    if (!Number.isInteger(winIdx) || winIdx < 0 || winIdx >= bolao.options.length) {
      await session.reply(message, usageTip('!bolao resolver <numero_opcao_vencedora>', 'Veja as opções com !bolao ver'));
      return;
    }

    const pot        = bolao.bets.reduce((sum, b) => sum + b.amount, 0);
    const winners     = bolao.bets.filter((b) => b.option === winIdx);
    const winnerPot   = winners.reduce((sum, b) => sum + b.amount, 0);

    const payoutLines: string[] = [];
    for (const bet of winners) {
      // Paga proporcional à aposta sobre o total apostado nos vencedores (pote inteiro dividido pro grupo vencedor).
      const share = winnerPot > 0 ? Math.floor((bet.amount / winnerPot) * pot) : 0;
      const u = await sql.users.findById(bet.userId, 'default');
      if (u != null) await sql.users.addCoins(bet.userId, 'default', share);
      payoutLines.push(`@${shortJid(bet.userId)}: +${share}`);
    }

    BOLOES.delete(chatId);

    if (winners.length === 0) {
      await session.reply(message, i18n.t('command.bolao.resolved_no_winners', {
        option: bolao.options[winIdx] ?? '?', pot: String(pot),
      }));
      return;
    }

    await session.replyWithMentions(
      message,
      i18n.t('command.bolao.resolved', { option: bolao.options[winIdx] ?? '?', payouts: payoutLines.join('\n') }),
      winners.map((w) => w.userId),
    );
    return;
  }

  await session.reply(message, i18n.t('command.bolao.help', { min: String(MIN_BET), max: String(MAX_BET) }));
}

export const meta = {
  name:          'bolao',
  aliases:       ['bolao', 'bolão', 'pool'],
  description:   'Bolão fictício com coins entre membros do grupo — nunca dinheiro real.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!bolao criar "Pergunta" a | b | c | apostar <n> <valor> | ver | resolver <n>',
  category:      'economy',
} as const;

export default { handler, meta };
export { handler };
