// `!idioma <idioma>` - tradução pessoal das respostas da Íris.
//
// Uso:
//   !idioma <idioma>        → liga (ex: !idioma ingles, !idioma es, !idioma ja)
//   !idioma off             → desliga (lembra o idioma pra religar rápido depois)
//   !idioma status          → mostra se está ligado e em qual idioma
//   !idioma idiomas         → lista os idiomas suportados
import type { CommandModule, CommandContext } from '../contracts.js';
import { resolveLanguage, usageTip } from '../../../utils/smart-input.js';
import { LANGS } from '../tradutor/index.js';

function homeLanguageCode(ctx: CommandContext): string {
  // `defaultLocale` é BCP 47 (`pt-BR`, `en-US`) - o código de idioma puro
  // são só os 2 primeiros caracteres, que é o formato que o endpoint de
  // tradução espera.
  return ctx.i18n.defaultLocale.slice(0, 2).toLowerCase();
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, arg, session, sql, i18n, sender } = ctx;
  const input = arg.trim().toLowerCase();

  if (input === '--help') {
    await session.reply(message, i18n.t('command.idioma.help'));
    return;
  }

  if (input === '' || input === 'status') {
    const meta = await sql.users.getMeta(sender.id);
    const lang = meta.language;
    if (lang?.enable === true) {
      await session.reply(message, i18n.t('command.idioma.status_on', {
        lang: LANGS[lang.text] ?? lang.text,
      }));
    } else {
      await session.reply(message, i18n.t('command.idioma.status_off'));
    }
    return;
  }

  if (input === 'idiomas' || input === 'langs' || input === 'lista') {
    const list = Object.entries(LANGS).map(([code, name]) => `*${code}* — ${name}`).join('\n');
    await session.reply(message, i18n.t('command.idioma.languages', { list }));
    return;
  }

  if (input === 'off' || input === 'desativar' || input === 'desligar') {
    const meta = await sql.users.getMeta(sender.id);
    await sql.users.upsert(sender.id);
    // Mantém o `text` (idioma lembrado) e só desliga o `enable` - assim
    // `!idioma on`/`!idioma <mesmo idioma>` depois não exige digitar de novo.
    await sql.users.updateMeta(sender.id, 'default', {
      language: { enable: false, text: meta.language?.text ?? '' },
    });
    await session.reply(message, i18n.t('command.idioma.disabled'));
    return;
  }

  if (input === 'on' || input === 'ligar' || input === 'ativar') {
    const meta = await sql.users.getMeta(sender.id);
    if (meta.language?.text == null || meta.language.text === '') {
      await session.reply(message, usageTip(
        '!idioma <idioma>',
        'Ainda não tenho um idioma seu salvo — diga qual, ex: !idioma ingles',
      ));
      return;
    }
    await sql.users.upsert(sender.id);
    await sql.users.updateMeta(sender.id, 'default', { language: { enable: true, text: meta.language.text } });
    await session.reply(message, i18n.t('command.idioma.enabled', { lang: LANGS[meta.language.text] ?? meta.language.text }));
    return;
  }

  const resolved = resolveLanguage(input) ?? (LANGS[input] != null ? input : undefined);
  if (resolved == null || LANGS[resolved] == null) {
    await session.reply(message, usageTip(
      '!idioma <idioma> | off | status | idiomas',
      'Ex: *!idioma ingles* — a partir de agora, só as respostas da Íris pra você vêm traduzidas (o resto do grupo continua normal). Veja *!idioma idiomas* pra lista completa.',
    ));
    return;
  }

  if (resolved === homeLanguageCode(ctx)) {
    await session.reply(message, i18n.t('command.idioma.already_default', { lang: LANGS[resolved] }));
    return;
  }

  await sql.users.upsert(sender.id);
  await sql.users.updateMeta(sender.id, 'default', { language: { enable: true, text: resolved } });
  await session.reply(message, i18n.t('command.idioma.enabled', { lang: LANGS[resolved] }));
}

export const meta = {
  name:          'Idioma',
  aliases:       ['idioma', 'language', 'lang', 'meuidioma'],
  description:   'Faz a Íris te responder em outro idioma — só pra você, sem afetar o resto do grupo.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!idioma <idioma> | off | status | idiomas',
  category:      'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
