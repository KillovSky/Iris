// `!conversor` - conversor de unidades genérico.
//
// Uso: !conversor <valor> <de> <para>
//   !conversor 10 km mi        → 6.21 mi
//   !conversor 100 f c         → 37.78 °C
//   !conversor 5 lb kg         → 2.27 kg
//   !conversor 2 gal l         → 7.57 l
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

// Tabela de unidades - cada grupo compartilha uma unidade "base" comum.
// Conversão: valor → base (multiplica) → unidade destino (divide).
// Temperatura é tratada separadamente (não é conversão linear por fator).

interface UnitDef { readonly toBase: number; readonly group: string; readonly aliases: readonly string[] }

const UNITS: Record<string, UnitDef> = {
  // Distância - base: metro
  km:  { toBase: 1000,     group: 'distance', aliases: ['km', 'quilometro', 'quilometros', 'kilometer', 'kilometers'] },
  m:   { toBase: 1,        group: 'distance', aliases: ['m', 'metro', 'metros', 'meter', 'meters'] },
  cm:  { toBase: 0.01,     group: 'distance', aliases: ['cm', 'centimetro', 'centimetros'] },
  mi:  { toBase: 1609.344, group: 'distance', aliases: ['mi', 'milha', 'milhas', 'mile', 'miles'] },
  ft:  { toBase: 0.3048,   group: 'distance', aliases: ['ft', 'pe', 'pes', 'foot', 'feet'] },
  in:  { toBase: 0.0254,   group: 'distance', aliases: ['in', 'polegada', 'polegadas', 'inch', 'inches'] },

  // Massa - base: grama
  kg:  { toBase: 1000,     group: 'mass', aliases: ['kg', 'quilo', 'quilos', 'kilogram', 'kilograms', 'kilo'] },
  g:   { toBase: 1,        group: 'mass', aliases: ['g', 'grama', 'gramas', 'gram', 'grams'] },
  lb:  { toBase: 453.592,  group: 'mass', aliases: ['lb', 'lbs', 'libra', 'libras', 'pound', 'pounds'] },
  oz:  { toBase: 28.3495,  group: 'mass', aliases: ['oz', 'onca', 'oncas', 'ounce', 'ounces'] },

  // Volume - base: litro
  l:   { toBase: 1,        group: 'volume', aliases: ['l', 'litro', 'litros', 'liter', 'liters', 'litre'] },
  ml:  { toBase: 0.001,    group: 'volume', aliases: ['ml', 'mililitro', 'mililitros', 'milliliter'] },
  gal: { toBase: 3.78541,  group: 'volume', aliases: ['gal', 'galao', 'galoes', 'gallon', 'gallons'] },
};

function findUnit(raw: string): UnitDef | null {
  const norm = raw.toLowerCase();
  for (const def of Object.values(UNITS)) {
    if (def.aliases.includes(norm)) return def;
  }
  return null;
}

function normalizeTempUnit(raw: string): 'c' | 'f' | 'k' | null {
  const norm = raw.toLowerCase();
  if (norm === 'c' || norm === 'celsius') return 'c';
  if (norm === 'f' || norm === 'fahrenheit') return 'f';
  if (norm === 'k' || norm === 'kelvin') return 'k';
  return null;
}

function convertTemp(value: number, from: 'c' | 'f' | 'k', to: 'c' | 'f' | 'k'): number {
  // Tudo passa por Celsius como intermediário.
  const celsius = from === 'c' ? value
    : from === 'f' ? (value - 32) * (5 / 9)
    : value - 273.15;

  return to === 'c' ? celsius
    : to === 'f' ? celsius * (9 / 5) + 32
    : celsius + 273.15;
}

function formatNumber(n: number): string {
  const rounded = Math.round(n * 10_000) / 10_000;
  return rounded.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;

  if (args[0]?.toLowerCase() === '--help') {
    await session.reply(message, i18n.t('command.converter.help'));
    return;
  }

  if (args.length === 0 || args[0]?.toLowerCase() === 'unidades') {
    const groups: Record<string, string[]> = {};
    for (const [key, def] of Object.entries(UNITS)) {
      (groups[def.group] ??= []).push(key);
    }
    const list = Object.entries(groups).map(([g, keys]) => `*${g}:* ${keys.join(', ')}`).join('\n')
      + '\n*temperatura:* c, f, k';
    await session.reply(message, i18n.t('command.converter.units', { list }));
    return;
  }

  const [rawValue, rawFrom, rawTo] = args;
  const value = Number((rawValue ?? '').replace(',', '.'));

  if (rawValue == null || rawFrom == null || rawTo == null || Number.isNaN(value)) {
    await session.reply(message, usageTip(
      '!conversor <valor> <de> <para>',
      'Ex: !conversor 10 km mi  |  !conversor 100 f c  |  !conversor unidades',
    ));
    return;
  }

  const fromTemp = normalizeTempUnit(rawFrom);
  const toTemp   = normalizeTempUnit(rawTo);

  if (fromTemp != null && toTemp != null) {
    const result = convertTemp(value, fromTemp, toTemp);
    await session.reply(message, i18n.t('command.converter.result', {
      value: formatNumber(value), from: rawFrom.toUpperCase(),
      result: formatNumber(result), to: rawTo.toUpperCase(),
    }));
    return;
  }

  const fromUnit = findUnit(rawFrom);
  const toUnit   = findUnit(rawTo);

  if (fromUnit == null || toUnit == null || fromUnit.group !== toUnit.group) {
    await session.reply(message, i18n.t('command.converter.incompatible', {
      from: rawFrom, to: rawTo,
    }));
    return;
  }

  const result = (value * fromUnit.toBase) / toUnit.toBase;
  await session.reply(message, i18n.t('command.converter.result', {
    value: formatNumber(value), from: rawFrom,
    result: formatNumber(result), to: rawTo,
  }));
}

export const meta = {
  name:          'conversor',
  aliases:       ['conversor', 'converter', 'unidade', 'convunidade', 'unitconvert'],
  description:   'Converte unidades: distância, massa, volume e temperatura.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!conversor <valor> <de> <para> | !conversor unidades',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
