// `!rastreio <código>` - identifica a transportadora pelo formato do código e devolve o link
// oficial de consulta.
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

interface CarrierDef { readonly name: string; readonly pattern: RegExp; readonly url: (code: string) => string }

const CARRIERS: CarrierDef[] = [
  {
    name: 'Correios (BR)',
    pattern: /^[A-Z]{2}\d{9}[A-Z]{2}$/i,
    url: (c) => `https://rastreamento.correios.com.br/app/index.php?objetos=${c.toUpperCase()}`,
  },
  {
    name: 'DHL',
    pattern: /^\d{10,11}$/,
    url: (c) => `https://www.dhl.com/br-pt/home/tracking.html?tracking-id=${c}`,
  },
  {
    name: 'FedEx',
    pattern: /^\d{12}$/,
    url: (c) => `https://www.fedex.com/fedextrack/?trknbr=${c}`,
  },
  {
    name: 'UPS',
    pattern: /^1Z[0-9A-Z]{16}$/i,
    url: (c) => `https://www.ups.com/track?tracknum=${c.toUpperCase()}`,
  },
  {
    name: 'AliExpress/Cainiao',
    pattern: /^[A-Z]{2}\d{9,13}$/i,
    url: (c) => `https://global.cainiao.com/detail.htm?mailNoList=${c.toUpperCase()}`,
  },
];

function identify(code: string): CarrierDef | null {
  const clean = code.trim().replace(/\s+/g, '');
  return CARRIERS.find((c) => c.pattern.test(clean)) ?? null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const code = args[0];

  if (ctx.argl.includes('--help')) {
    await session.reply(message, i18n.t('command.rastreio.help'));
    return;
  }

  if (code == null) {
    await session.reply(message, usageTip('!rastreio <código>', 'Ex: !rastreio BR123456789BR'));
    return;
  }

  const carrier = identify(code);

  if (carrier == null) {
    await session.reply(message, i18n.t('command.rastreio.unknown', { code }));
    return;
  }

  await session.reply(message, i18n.t('command.rastreio.found', {
    carrier: carrier.name, url: carrier.url(code.trim().replace(/\s+/g, '')),
  }));
}

export const meta = {
  name:          'rastreio',
  aliases:       ['rastreio', 'trackorder', 'rastrear'],
  description:   'Identifica a transportadora pelo código e devolve o link oficial de rastreio.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!rastreio <código>',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
