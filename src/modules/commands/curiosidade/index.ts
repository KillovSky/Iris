// Fatos curiosos e trivia aleatória em várias categorias, com banco de diálogos integrado - sem
// strings hardcoded no código.
//
// Subcomandos:
//   !curiosidade              → fato aleatório
//   !curiosidade <categoria>  → fato de uma categoria específica
//   !curiosidade categorias   → lista categorias disponíveis
//   !curiosidade --help       → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue, getAllDialogues, getCategoryTriggers, pickRandom } from '../../../utils/dialogue.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, sql } = ctx;
  const lang = ctx.i18n.defaultLocale;

  if (argl.includes('--help')) {
    const cats = await getCategoryTriggers(sql, 'curiosidade', lang);
    await session.reply(message, i18n.t('command.curiosidade.help', { categories: cats.join(', ') }));
    return;
  }

  if (argl[0] === 'categorias' || argl[0] === 'list') {
    const cats = await getCategoryTriggers(sql, 'curiosidade', lang);
    await session.reply(message, i18n.t('command.curiosidade.categories', {
      list: cats.map((c) => `• *${c}*`).join('\n'),
    }));
    return;
  }

  let response: string | undefined;
  let category: string | undefined;

  if (argl[0] != null) {
    const cat  = argl[0].toLowerCase();
    const rows = await getAllDialogues(sql, 'curiosidade', cat, lang);
    if (rows.length === 0) {
      const cats = await getCategoryTriggers(sql, 'curiosidade', lang);
      await session.reply(message, i18n.t('command.curiosidade.invalid_category', { cat, list: cats.join(', ') }));
      return;
    }
    const picked = pickRandom(rows);
    response = picked?.response;
    category = picked?.trigger;
  } else {
    const rows = await getAllDialogues(sql, 'curiosidade', null, lang);
    const picked = pickRandom(rows);
    response = picked?.response;
    category = picked?.trigger;
  }

  if (response == null) {
    await session.reply(message, i18n.t('messaging.error'));
    return;
  }

  const intro = await getDialogue(sql, i18n, 'extras', 'wait', 'extras.wait');
  await session.reply(message, i18n.t('command.curiosidade.result', { intro, response, category: category ?? '?' }));
}

export const meta = {
  name:        'Curiosidade',
  aliases:     ['curiosidade','curiosidades','sabia','fato','fact'],
  description: 'Fatos curiosos e trivia aleatória em várias categorias.',
  usage:       '!curiosidade [categoria] | !curiosidade categorias',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
