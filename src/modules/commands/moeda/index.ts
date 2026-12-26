// Conversor de moedas usando a API pública do AwesomeAPI / Open Exchange.
//
// Uso:
//   !moeda 100 USD BRL   → converte 100 USD para BRL
//   !moeda 50 EUR        → converte 50 EUR para BRL (padrão)
//   !moeda BTC BRL       → taxa de câmbio BTC→BRL
//   !moeda               → lista moedas disponíveis
import https from 'node:https';
import type { CommandModule, CommandContext } from '../contracts.js';

interface AwesomeRate {
  readonly bid: string;
  readonly ask: string;
  readonly name: string;
  readonly high: string;
  readonly low: string;
  readonly pctChange: string;
}

const POPULAR_PAIRS: readonly string[] = [
  'USD-BRL', 'EUR-BRL', 'BTC-BRL', 'ETH-BRL',
  'GBP-BRL', 'ARS-BRL', 'JPY-BRL', 'CHF-BRL',
];

function fetchRate(from: string, to: string): Promise<AwesomeRate> {
  const pair = `${from}-${to}`;
  return new Promise((resolve, reject) => {
    const req = https.get(`https://economia.awesomeapi.com.br/json/last/${pair}`, (res) => {
      let data = '';
      res.on('data', (c: Buffer) => { data += c.toString(); });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data) as Record<string, AwesomeRate>;
          const key    = Object.keys(parsed)[0]!;
          resolve(parsed[key]!);
        } catch { reject(new Error('Resposta inválida')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(8_000, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;

  // Listar moedas populares
  if (argl.length === 0 || argl[0] === 'lista' || argl[0] === 'list' || argl[0] === '--help') {
    await session.reply(message, i18n.t('command.moeda.usage', {
      pairs: POPULAR_PAIRS.map((p) => `• _${p}_`).join('\n'),
    }));
    return;
  }

  // Parsing: !moeda 100 USD BRL  |  !moeda USD BRL  |  !moeda 100 USD
  let amount = 1;
  let from   = '';
  let to     = 'BRL';

  const firstIsNumber = /^\d/.test(argl[0] ?? '');
  if (firstIsNumber) {
    const parsed = parseFloat(argl[0] ?? '1');
    amount = !Number.isNaN(parsed) ? parsed : 1;
    from   = (argl[1] ?? 'USD').toUpperCase();
    to     = (argl[2] ?? 'BRL').toUpperCase();
  } else {
    from = (argl[0] ?? 'USD').toUpperCase();
    to   = (argl[1] ?? 'BRL').toUpperCase();
  }

  if (from === to) {
    await session.reply(message, i18n.t('command.moeda.same_currency', { from }));
    return;
  }

  let rate: AwesomeRate;
  try {
    rate = await fetchRate(from, to);
  } catch {
    await session.reply(message, i18n.t('command.moeda.pair_not_found', { from, to }));
    return;
  }

  const bid      = parseFloat(rate.bid);
  const result   = amount * bid;
  const pct      = parseFloat(rate.pctChange);
  const pctEmoji = pct >= 0 ? '📈' : '📉';

  await session.reply(message, i18n.t('command.moeda.result', {
    amount: amount.toLocaleString('pt-BR'), from,
    result: result.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), to,
    rate: bid.toFixed(4), pct_emoji: pctEmoji, pct_sign: pct >= 0 ? '+' : '', pct: pct.toFixed(2),
    low: parseFloat(rate.low).toFixed(4), high: parseFloat(rate.high).toFixed(4),
    time: new Date().toLocaleTimeString('pt-BR'),
  }));
}

export const meta = {
  name:        'Moeda',
  aliases:     ['moeda', 'cambio', 'câmbio', 'currency', 'exchange', 'cotacao', 'cotação'],
  description: 'Conversor de moedas em tempo real (USD, EUR, BTC, BRL e mais).',
  usage:       '!moeda 100 USD BRL | !moeda EUR BRL | !moeda BTC',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
