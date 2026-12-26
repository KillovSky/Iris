// `!padrinho` - sistema de padrinho/madrinha pra novatos.
//
// Uso:
//   !padrinho apadrinhar @novato   → assume como padrinho de alguém
//   !padrinho meuafilhado          → mostra quem você apadrinha
//   !padrinho meupadrinho          → mostra quem é seu padrinho
//   !padrinho renunciar            → remove o vínculo
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, sender } = ctx;
  const sub = (args[0] ?? '').toLowerCase();

  if (sub === 'meuafilhado' || sub === 'afilhados') {
    const meta = await sql.users.getMeta(sender.id);
    const children = meta.godchildren ?? [];
    if (children.length === 0) {
      await session.reply(message, i18n.t('command.padrinho.no_godchildren'));
      return;
    }
    await session.replyWithMentions(
      message,
      i18n.t('command.padrinho.godchildren_list', { list: children.map((c) => `• @${shortJid(c)}`).join('\n') }),
      children,
    );
    return;
  }

  if (sub === 'meupadrinho') {
    const meta = await sql.users.getMeta(sender.id);
    if (meta.godparent == null) {
      await session.reply(message, i18n.t('command.padrinho.no_godparent'));
      return;
    }
    await session.replyWithMentions(message, i18n.t('command.padrinho.your_godparent', { godparent: `@${shortJid(meta.godparent)}` }), [meta.godparent]);
    return;
  }

  if (sub === 'renunciar' || sub === 'renounce') {
    const meta = await sql.users.getMeta(sender.id);
    if (meta.godparent != null) {
      const godparentMeta = await sql.users.getMeta(meta.godparent);
      const children = (godparentMeta.godchildren ?? []).filter((c) => c !== sender.id);
      await sql.users.updateMeta(meta.godparent, 'default', { godchildren: children });
      await sql.users.deleteMetaKey(sender.id, 'default', 'godparent');
    }
    await session.reply(message, i18n.t('command.padrinho.renounced'));
    return;
  }

  if (sub === 'apadrinhar' || sub === 'sponsor') {
    const target = message.mentions?.[0];
    if (target == null) {
      await session.reply(message, usageTip('!padrinho apadrinhar @novato', 'Ex: !padrinho apadrinhar @fulano'));
      return;
    }
    if (target === sender.id) {
      await session.reply(message, i18n.t('command.padrinho.self'));
      return;
    }

    const targetMeta = await sql.users.getMeta(target);
    if (targetMeta.godparent != null) {
      await session.reply(message, i18n.t('command.padrinho.already_has_one', { target: `@${shortJid(target)}` }));
      return;
    }

    await sql.users.updateMeta(target, 'default', { godparent: sender.id });
    const sponsorMeta = await sql.users.getMeta(sender.id);
    await sql.users.updateMeta(sender.id, 'default', { godchildren: [...(sponsorMeta.godchildren ?? []), target] });

    await session.replyWithMentions(
      message,
      i18n.t('command.padrinho.sponsored', { sponsor: `@${shortJid(sender.id)}`, target: `@${shortJid(target)}` }),
      [sender.id, target],
    );
    return;
  }

  await session.reply(message, i18n.t('command.padrinho.help'));
}

export const meta = {
  name:          'padrinho',
  aliases:       ['padrinho', 'madrinha', 'mentor'],
  description:   'Apadrinhe um novato do grupo — vira a referência dele pra tirar dúvidas.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!padrinho apadrinhar @novato | meuafilhado | meupadrinho | renunciar',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
