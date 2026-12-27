// `!rachar` - divide uma conta entre pessoas.
//
//   !rachar <valor> @user1 @user2      divide entre você e os mencionados
//   !rachar 120 -pessoas 4             divide entre 4 pessoas, sem marcar ninguém
//   !rachar 200 -gorjeta 10 @fulano    soma 10% de gorjeta antes de dividir
//   !rachar 90 -semeu @a @b            você pagou a conta e não entra na divisão
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { formatMention }       from '../../../utils/jid.js';

const MAX_PEOPLE = 50;
const MAX_TIP    = 100;

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[^\d,.\-]/g, '').replace(',', '.');
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const formatBRL = (cents: number): string =>
  (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Divide `totalCents` em `count` partes que somam exatamente o total. */
export function splitCents(totalCents: number, count: number): number[] {
  const base      = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_v, i) => base + (i < remainder ? 1 : 0));
}

interface Options {
  tip:      number;
  people:   number | null;
  withoutMe: boolean;
  rest:     string[];
}

function readOptions(args: readonly string[]): Options {
  const out: Options = { tip: 0, people: null, withoutMe: false, rest: [] };
  for (let i = 0; i < args.length; i++) {
    const token = (args[i] ?? '').toLowerCase();
    const next  = args[i + 1] ?? '';
    if (['-gorjeta', '-tip', '-servico', '-serviço'].includes(token)) {
      const value = Number(next.replaceAll('%', '').replace(',', '.'));
      if (Number.isFinite(value) && value >= 0) { out.tip = Math.min(MAX_TIP, value); i++; }
    } else if (['-pessoas', '-people', '-n'].includes(token)) {
      const value = parseInt(next, 10);
      if (Number.isFinite(value)) { out.people = Math.min(MAX_PEOPLE, Math.max(1, value)); i++; }
    } else if (['-semeu', '-sem-eu', '-naoeu'].includes(token)) {
      out.withoutMe = true;
    } else {
      out.rest.push(args[i] ?? '');
    }
  }
  return out;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, sender, argl } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.rachar.help'));
    return;
  }

  const options = readOptions(args);
  const amount  = parseAmount(options.rest[0] ?? '');
  const mentions = [...(message.mentions ?? [])];

  if (amount == null) {
    await session.reply(message, usageTip(
      '!rachar <valor> [@pessoa1 @pessoa2 ...] [-pessoas n] [-gorjeta %] [-semeu]',
      'Ex: !rachar 90 @fulano @ciclano — divide entre você + os mencionados.',
    ));
    return;
  }

  // Participantes = quem chamou (a menos que -semeu) + mencionados, sem duplicar.
  const named = [
    ...(options.withoutMe ? [] : [sender.id]),
    ...mentions.filter((m) => m !== sender.id),
  ];
  const count = options.people ?? named.length;
  if (count < 1) {
    await session.reply(message, i18n.t('command.rachar.nobody'));
    return;
  }

  const baseCents  = Math.round(amount * 100);
  const tipCents   = Math.round(baseCents * options.tip / 100);
  const totalCents = baseCents + tipCents;
  const parts      = splitCents(totalCents, count);
  const tipLine    = tipCents > 0
    ? i18n.t('command.rachar.tip_line', { percent: String(options.tip).replace('.', ','), tip: formatBRL(tipCents), subtotal: formatBRL(baseCents) })
    : '';
  const uneven     = (parts[0] ?? 0) !== (parts[parts.length - 1] ?? 0) ? i18n.t('command.rachar.uneven') : '';

  if (options.people != null) {
    await session.reply(message, i18n.t('command.rachar.receipt_anon', {
      total: formatBRL(totalCents), count: String(count), share: formatBRL(parts[0] ?? 0), tip: tipLine, uneven,
    }));
    return;
  }

  const lines = named.map((p, i) => `${formatMention(p)} — R$ ${formatBRL(parts[i] ?? 0)}`);
  await session.replyWithMentions(
    message,
    i18n.t('command.rachar.receipt', {
      total: formatBRL(totalCents), count: String(count), share: formatBRL(parts[0] ?? 0),
      tip: tipLine, uneven, lines: lines.join('\n'),
    }),
    named,
  );
}

export const meta = {
  name:          'rachar',
  aliases:       ['rachar', 'splitbill', 'dividir'],
  description:   'Divide uma conta entre pessoas, com gorjeta opcional e centavos certos.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!rachar <valor> [@pessoa ...] [-pessoas n] [-gorjeta %] [-semeu]',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
