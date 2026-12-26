// Trends do X (Twitter) em tempo real por país/região.
//
// Subcomandos:
//   !trend               → trends do Brasil (padrão)
//   !trend <país>        → trends de outro país (en, us, worldwide, pt, ar, jp...)
//   !trend list          → lista regiões disponíveis
//   !trend help          → ajuda

import { createRequire } from 'module';
import type { CommandModule, CommandContext } from '../contracts.js';
import { waitReply } from '../../../utils/dialogue.js';

const require = createRequire(import.meta.url);

interface TrendItem {
  url:      string;
  trend:    string;
  count:    string;   // ex: "12.3K"
  countraw: string;   // número bruto como string
}

interface TrendingsModule {
  info(worldName: string): Promise<TrendingsResponse>;
  locales?(): Record<string, string>;
}

interface TrendingsResponse {
  error:    boolean;
  code:     number;
  tweet:    TrendItem[];  // o módulo coloca os resultados em .tweet, não .value
  dev_msg?: string;
}

const REGION_ALIASES: Record<string, string> = {
  brasil: 'brazil', br: 'brazil', brazil: 'brazil',
  us: 'united-states', usa: 'united-states', eua: 'united-states',
  worldwide: 'worldwide', global: 'worldwide', mundo: 'worldwide',
  uk: 'united-kingdom', gb: 'united-kingdom', 'reino unido': 'united-kingdom',
  pt: 'portugal', portugal: 'portugal',
  es: 'spain', espanha: 'spain', spain: 'spain',
  jp: 'japan', japao: 'japan', japan: 'japan',
  ar: 'argentina', argentina: 'argentina',
  mx: 'mexico', mexico: 'mexico',
  fr: 'france', franca: 'france', france: 'france',
  de: 'germany', alemanha: 'germany', germany: 'germany',
  ca: 'canada', canada: 'canada',
  au: 'australia', australia: 'australia',
  it: 'italy', italia: 'italy', italy: 'italy',
};

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;
  const sub = args[0]?.toLowerCase() ?? '';

  if (sub === 'help' || sub === '--help') {
    await session.reply(message, i18n.t('command.trendings.help')); return;
  }

  if (sub === 'list' || sub === 'lista' || sub === 'regioes') {
    const regions = Object.keys(REGION_ALIASES)
      .filter((k) => REGION_ALIASES[k] !== REGION_ALIASES[k.slice(0, -1)])
      .sort()
      .join(', ');
    await session.reply(message, i18n.t('command.trendings.list', { regions }));
    return;
  }

  await session.reply(message, await waitReply(ctx.sql, i18n));

  const regionKey = REGION_ALIASES[sub] ?? (sub !== '' ? sub : 'brazil');

  try {
    const trendings = require('@killovsky/trendings') as TrendingsModule;
    const result    = await trendings.info(regionKey);

    if (result.error || result.tweet.length === 0) {
      // `.tweet` é sobrescrito a cada chamada, então este check basta.
      logger.warn('trendings: empty or error', { region: regionKey, code: result.code, devMsg: result.dev_msg ?? null });
      await session.reply(message, i18n.t('command.trendings.not_found', { region: regionKey }));
      return;
    }

    const top    = result.tweet.slice(0, 20);
    const lines  = top.map((t, i) => {
      const count = t.count !== "" && t.count !== '0K' ? ` *(${t.count})*` : '';
      return `${i + 1}. ${t.trend}${count}`;
    });

    const regionDisplay = sub !== '' ? sub : 'Brasil';
    await session.reply(message,
      i18n.t('command.trendings.result', {
        region: regionDisplay.toUpperCase(),
        trends: lines.join('\n'),
        total:  String(top.length),
      }),
    );

  } catch (err) {
    logger.error('trendings error', { error: String(err) });
    await session.reply(message, i18n.t('command.trendings.error'));
  }
}

export const meta = {
  name:          'trendings',
  aliases:       ['trend', 'trends', 'trendings', 'twitter', 'x', 'viral'],
  description:   'Exibe os trending topics do X (Twitter) em tempo real por região.',
  requiredLevel: 'user' as const,
  usage:         '!trend [país] | !trend list',
  category:      'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
