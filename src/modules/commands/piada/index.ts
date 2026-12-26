// Piadas, cantadas, elogios e xingamentos engraçados.
//
// Uso:
//   !piada                → piada aleatória
//   !cantada              → cantada para o grupo
//   !cantada @user        → cantada direcionada
//   !elogio @user         → elogio para alguém
//   !xinga @user          → xingamento levinho/engraçado
import type { CommandModule, CommandContext } from '../contracts.js';
import { resolveTarget }                      from '../../../utils/target.js';
import { shortJid }                           from '../../../utils/jid.js';
import { getAllDialogues, pickRandom }         from '../../../utils/dialogue.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n, argl } = ctx;
  const chatId = message.chat.id;
  const lang   = i18n.defaultLocale;
  const cmd    = message.body?.split(' ')[0]?.replace(/^[!/]/, '').toLowerCase() ?? 'piada';

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.piada.help'));
    return;
  }

  const isCantada = ['cantada','piropo','flerte','paquera'].includes(cmd);
  const isElogio  = ['elogio','elogiar','parabens'].includes(cmd);
  const isXinga   = ['xinga','xingamento','ofender'].includes(cmd);

  if (isCantada || isElogio || isXinga) {
    const trigger    = isCantada ? 'cantada' : isElogio ? 'elogio' : 'xingamento';
    const rows       = await getAllDialogues(sql, 'piadas', trigger, lang);
    const text       = pickRandom(rows)?.response ?? '😊';
    const typeLabel  = isCantada
      ? i18n.t('command.piada.label_cantada')
      : isElogio
        ? i18n.t('command.piada.label_elogio')
        : i18n.t('command.piada.label_xingamento');
    const targetInfo = resolveTarget(ctx);
    const hasTarget  = targetInfo.origin !== 'self';

    if (message.chat.isGroup && hasTarget) {
      await session.sendText(chatId,
        i18n.t('command.piada.for_target', { label: typeLabel, target: shortJid(targetInfo.jid), text }),
        { mentions: [targetInfo.jid], quotedMessage: message },
      );
    } else {
      await session.reply(message, i18n.t('command.piada.generic', { label: typeLabel, text }));
    }
    return;
  }

  const rows = await getAllDialogues(sql, 'piadas', 'piada', lang);
  const text = pickRandom(rows)?.response ?? '😂';
  await session.reply(message, i18n.t('command.piada.result', { text }));
}

export const meta = {
  name:        'Piada',
  aliases:     ['piada','joke','humor','piadinha','cantada','piropo','flerte','paquera',
                'elogio','elogiar','xinga','xingamento'],
  description: 'Piadas, cantadas, elogios e xingamentos engraçados!',
  usage:       '!piada | !cantada [@user] | !elogio [@user] | !xinga [@user]',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
