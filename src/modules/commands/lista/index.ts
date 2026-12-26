// `!compras` - lista de compras/tarefas compartilhada do grupo.
//
// Uso:
//   !compras add <item>       → adiciona
//   !compras remover <n>      → remove pelo número mostrado em "ver"
//   !compras ver              → mostra a lista atual
//   !compras limpar           → esvazia tudo (mod+)
import { randomUUID }          from 'node:crypto';
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';
import { shortJid }            from '../../../utils/jid.js';

const MAX_ITEMS = 50;

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, perms, sender } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'ver').toLowerCase();

  if (sub === 'ver' || sub === 'show' || sub === '') {
    const meta  = await sql.groups.getMeta(chatId);
    const items = meta.shoppingList?.items ?? [];
    if (items.length === 0) {
      await session.reply(message, i18n.t('command.lista.empty'));
      return;
    }
    const lines = items.map((it, idx) => `${idx + 1}. ${it.name} _(por ${shortJid(it.addedBy)})_`);
    await session.reply(message, i18n.t('command.lista.current', { list: lines.join('\n'), count: String(items.length) }));
    return;
  }

  if (sub === 'add' || sub === 'adicionar') {
    const name = args.slice(1).join(' ').trim();
    if (name === '') {
      await session.reply(message, usageTip('!compras add <item>', 'Ex: !compras add Leite'));
      return;
    }
    if (name.length > 200) {
      await session.reply(message, i18n.t('command.lista.too_long'));
      return;
    }

    await sql.groups.upsert(chatId);
    const meta  = await sql.groups.getMeta(chatId);
    const items = meta.shoppingList?.items ?? [];

    if (items.length >= MAX_ITEMS) {
      await session.reply(message, i18n.t('command.lista.full', { max: String(MAX_ITEMS) }));
      return;
    }

    items.push({ id: randomUUID().slice(0, 8), name, addedBy: sender.id, addedAt: Date.now() });
    await sql.groups.setMeta(chatId, 'default', { shoppingList: { items } });
    await session.reply(message, i18n.t('command.lista.added', { name, count: String(items.length) }));
    return;
  }

  if (sub === 'remover' || sub === 'remove' || sub === 'rm') {
    const index = Number(args[1]) - 1;
    const meta  = await sql.groups.getMeta(chatId);
    const items = meta.shoppingList?.items ?? [];

    if (!Number.isInteger(index) || index < 0 || index >= items.length) {
      await session.reply(message, usageTip('!compras remover <numero>', 'Veja os números com !compras ver'));
      return;
    }

    const [removed] = items.splice(index, 1);
    await sql.groups.setMeta(chatId, 'default', { shoppingList: { items } });
    await session.reply(message, i18n.t('command.lista.removed', { name: removed?.name ?? '?' }));
    return;
  }

  if (sub === 'limpar' || sub === 'clear') {
    const isMod = await perms.hasLevel(sender.id, 'moderator');
    if (!isMod) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }
    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', { shoppingList: { items: [] } });
    await session.reply(message, i18n.t('command.lista.cleared'));
    return;
  }

  await session.reply(message, i18n.t('command.lista.help', { max: String(MAX_ITEMS) }));
}

export const meta = {
  name:          'compras',
  aliases:       ['compras', 'shoppinglist', 'listadecompras'],
  description:   'Lista de compras/tarefas compartilhada do grupo.',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!compras add <item> | remover <n> | ver | limpar',
  category:      'social',
} as const;

export default { handler, meta };
export { handler };
