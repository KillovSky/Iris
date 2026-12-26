// Calculadora de saúde pessoal (IMC, calorias e afins).
//
// Modos:
//   !imc --kg 70 --cm 175              → calcula IMC com classificação completa
//   !kcal --kg 70 --cm 175 --age 25 --male   → calcula KCAL por nível de atividade (masculino)
//   !kcal --kg 60 --cm 165 --age 30 --female → idem para feminino

import type { CommandModule, CommandContext } from '../contracts.js';
import { calcularIMC, calcularKCAL }          from '../../../utils/numbers.js';

/** Extrai o número após uma flag (ex: --kg 70 → 70). */
function extractFlag(args: readonly string[], flag: string): number {
  const idx = args.indexOf(flag);
  if (idx === -1) return 0;
  const val = args[idx + 1];
  const n   = parseFloat(val ?? '0');
  return isNaN(n) ? 0 : n;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;

  const command = message.command ?? args[0]?.toLowerCase() ?? 'fitness';

  // --- IMC ---
  if (command === 'imc' || args.includes('--imc')) {
    const kg = extractFlag(args, '--kg');
    const cm = extractFlag(args, '--cm');

    if (kg <= 0 || cm <= 0) {
      await session.reply(message, i18n.t('command.fitness.imc_usage'));
      return;
    }

    const r = calcularIMC(kg, cm);
    const text = i18n.t('command.fitness.imc_result', {
      imc:     String(r.imc),
      detail:  r.detail,
      limit:   r.limit,
      best:    String(r.best),
      kg:      String(r.kg),
      cm:      String(r.cm),
      healthy: r.healthy ? '✔️' : '❌',
    });

    await session.reply(message, text);
    return;
  }

  // --- KCAL ---
  if (command === 'kcal' || args.includes('--kcal')) {
    const kg  = extractFlag(args, '--kg');
    const cm  = extractFlag(args, '--cm');
    const age = extractFlag(args, '--age');

    if (kg <= 0 || cm <= 0 || age <= 0) {
      await session.reply(message, i18n.t('command.fitness.kcal_usage'));
      return;
    }

    const female = args.includes('--female') || args.includes('--f');
    const r = calcularKCAL(kg, cm, age, female);

    const activityLines = r.kcal.map((a, idx) =>
      i18n.t('command.fitness.kcal_activity', {
        idx:     String(idx + 1),
        type:    a.type,
        kcal:    String(a.kcal),
        minimal: String(a.minimal),
        best:    String(a.best),
      }),
    ).join('\n\n');

    const text = i18n.t('command.fitness.kcal_result', {
      kg:         String(r.kg),
      cm:         String(r.cm),
      age:        String(r.age),
      gender:     r.gender === 'f' ? '🙍‍♀️ Feminino' : '🤷‍♂️ Masculino',
      activities: activityLines,
    });

    await session.reply(message, text);
    return;
  }

  // --- Help ---
  await session.reply(message, i18n.t('command.fitness.help'));
}

export const meta = {
  name:          'fitness',
  aliases:       ['fitness', 'imc', 'kcal', 'health_calc', 'fitlife', 'corpo', 'bmi'],
  description:   'Calcula IMC e gasto calórico por nível de atividade física.',
  requiredLevel: 'user' as const,
  usage:         '!imc --kg 70 --cm 175 | !kcal --kg 70 --cm 175 --age 25 --male',
  category:      'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };