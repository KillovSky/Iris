// Visualiza e gerencia os cooldowns REAIS de comandos/mídia do usuário atual
//
// - os mesmos que o dispatcher usa pra bloquear spam (ver MessagingDispatcher
// / CooldownStore em plugins/messaging/dispatcher.ts).
//
// Uso:
//   !cooldown        → mostra seus cooldowns ativos (comando/mídia)
//   !cooldown clear  → remove seus cooldowns (qualquer usuário)
//   !cooldown clear @user  → remove cooldowns de outro usuário (owner/mod)
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';

const KIND_LABEL: Record<'command' | 'media', string> = {
  command: 'Comandos',
  media:   'Mídia',
};

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, perms, i18n, cooldowns } = ctx;
  const selfId  = message.sender.id;
  const isOwner = perms.isOwner(selfId);
  const isMod   = (await perms.getLevel(selfId)).isModerator;
  const sub     = argl[0]?.toLowerCase() ?? '';

  if (sub === '--help') {
    await session.reply(message, i18n.t('command.cooldown.help'));
    return;
  }

  // Limpar cooldowns
  if (sub === 'clear' || sub === 'limpar' || sub === 'reset') {
    const mention = (message.mentions ?? [])[0];
    const target  = mention ?? selfId;

    if (target !== selfId && !isOwner && !isMod) {
      await session.reply(message, i18n.t('command.cooldown.no_perm'));
      return;
    }

    cooldowns.clear(target);
    const who = target === selfId ? i18n.t('command.cooldown.yours') : i18n.t('command.cooldown.other', { target: shortJid(target) });
    await session.reply(message, i18n.t('command.cooldown.cleared', { who }));
    return;
  }

  // Listar cooldowns do usuário
  const active = cooldowns.list(selfId);

  if (active.length === 0) {
    await session.reply(message, i18n.t('command.cooldown.none_active'));
    return;
  }

  const lines = active.map(({ kind, remainingMs }) => {
    const left = Math.ceil(remainingMs / 1_000);
    const bar  = '█'.repeat(Math.min(10, Math.ceil(left / 10))) + '░'.repeat(10 - Math.min(10, Math.ceil(left / 10)));
    return `  ${KIND_LABEL[kind].padEnd(10)} ${bar} ${left}s`;
  });

  await session.reply(message, i18n.t('command.cooldown.active_list', {
    list: lines.join('\n'), count: active.length,
  }));
}

export const meta = {
  name:        'Cooldown',
  aliases:     ['cooldown','cd','cooldowns'],
  description: 'Visualiza e gerencia seus cooldowns de comandos.',
  usage:       '!cooldown | !cooldown clear | !cooldown clear @user',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
