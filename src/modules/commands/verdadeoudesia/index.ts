// Verdade ou Desafio para animar o grupo.
//
// Uso:
//   !verdade          → pergunta de verdade aleatória
//   !desafio          → desafio aleatório
//   !vod              → escolhe aleatoriamente verdade ou desafio
//   !vod @user        → seleciona alguém para responder
import type { CommandModule, CommandContext } from '../contracts.js';
import { resolveTarget }                      from '../../../utils/target.js';
import { shortJid }                           from '../../../utils/jid.js';
import { getAllDialogues, pickRandom }         from '../../../utils/dialogue.js';
import { randomFloat } from '../../../utils/numbers.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, argl } = ctx;
  const chatId = message.chat.id;
  const lang   = i18n.defaultLocale;
  const cmd    = message.body?.split(' ')[0]?.replace(/^[!/]/, '').toLowerCase() ?? '';

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.verdadeoudesia.help'));
    return;
  }

  const isVerdade = cmd === 'verdade' || cmd === 'truth' || cmd === 'v';
  const isDesafio = cmd === 'desafio' || cmd === 'dare'  || cmd === 'd' || cmd === 'desafiar';
  const isRandom  = !isVerdade && !isDesafio;

  const pickVerdade = isVerdade || (isRandom && randomFloat() < 0.5);
  const trigger     = pickVerdade ? 'verdade' : 'desafio';
  const tipo        = pickVerdade ? i18n.t('command.verdadeoudesia.label_verdade') : i18n.t('command.verdadeoudesia.label_desafio');

  const rows  = await getAllDialogues(sql, 'verdadeoudesia', trigger, lang);
  const texto = pickRandom(rows)?.response ?? '...';

  const targetInfo = resolveTarget(ctx);
  const hasTarget  = targetInfo.origin !== 'self' || isRandom;

  if (message.chat.isGroup && hasTarget && targetInfo.origin !== 'self') {
    await session.sendText(chatId,
      i18n.t('command.verdadeoudesia.for_target', { tipo, target: shortJid(targetInfo.jid), texto }),
      { mentions: [targetInfo.jid], quotedMessage: message },
    );
  } else {
    await session.reply(message, i18n.t('command.verdadeoudesia.generic', { tipo, texto }));
  }
}

export const meta = {
  name:        'Verdade ou Desafio',
  aliases:     ['vod','verdadeoudesafio','verdade','desafio','dare','truth',
                'truthordare'],
  description: 'Verdade ou Desafio para animar o grupo! !verdade / !desafio / !vod',
  usage:       '!verdade | !desafio | !vod [@user]',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
