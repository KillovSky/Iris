// Gerenciamento de regras do grupo.
//
// Subcomandos:
//   !regras           → exibe regras do grupo
//   !regras add <N>. texto  → adiciona regra (admin)
//   !regras clear     → limpa todas as regras (admin)
//   !regras set <texto longo>  → define regras como bloco de texto (admin)
import type { CommandModule, CommandContext } from '../contracts.js';

interface GroupMeta {
  rules?: string;
}

async function getGroupMeta(ctx: CommandContext): Promise<GroupMeta> {
  const { sql, message } = ctx;
  const chatId = message.chat.id;
  const row = await sql.groups.findById(chatId, 'default').catch(() => null);
  if (row?.meta == null) return {};
  try { return JSON.parse(row.meta) as GroupMeta; } catch { return {}; }
}

async function saveGroupMeta(ctx: CommandContext, meta: GroupMeta): Promise<void> {
  const { sql, message } = ctx;
  const chatId = message.chat.id;
  await sql.groups.updateMeta(chatId, 'default', meta as Record<string, unknown>);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, perms, i18n } = ctx;
  const chatId  = message.chat.id;
  const isGroup = message.chat.isGroup;

  if (!isGroup) {
    await session.reply(message, i18n.t('extras.only_groups'));
    return;
  }

  const sub = argl[0]?.toLowerCase() ?? '';

  // Ver regras
  if (sub === "" || sub === 'ver' || sub === 'show') {
    const meta = await getGroupMeta(ctx);
    if ((meta.rules?.trim() ?? '') === '') {
      await session.reply(message, i18n.t('command.regras.no_rules'));
      return;
    }
    await session.sendText(chatId,
      i18n.t('command.regras.show', { rules: meta.rules ?? '' }),
      { quotedMessage: message },
    );
    return;
  }

  // Comandos de admin
  const isMod   = (await perms.getLevel(message.sender.id)).isModerator;
  const isOwner = perms.isOwner(message.sender.id);

  if (!isMod && !isOwner && !ctx.chat.admins.includes(message.sender.id)) {
    await session.reply(message, i18n.t('extras.no_permission'));
    return;
  }

  // Limpar regras
  if (sub === 'clear' || sub === 'limpar' || sub === 'reset') {
    await saveGroupMeta(ctx, { rules: '' });
    await session.reply(message, i18n.t('command.regras.cleared'));
    return;
  }

  // Definir regras como bloco
  if (sub === 'set' || sub === 'definir') {
    const text = argl.slice(1).join(' ').trim();
    if (text === "") {
      await session.reply(message, i18n.t('command.regras.set_usage'));
      return;
    }
    await saveGroupMeta(ctx, { rules: text });
    await session.reply(message, i18n.t('command.regras.set_ok'));
    return;
  }

  // Adicionar regra
  if (sub === 'add' || sub === 'adicionar') {
    const text = argl.slice(1).join(' ').trim();
    if (text === "") {
      await session.reply(message, i18n.t('command.regras.add_usage'));
      return;
    }
    const meta    = await getGroupMeta(ctx);
    const current = meta.rules?.trim() ?? '';
    const newRules = current !== "" ? `${current}\n${text}` : text;
    await saveGroupMeta(ctx, { rules: newRules });
    await session.reply(message, i18n.t('command.regras.add_ok', { count: String(newRules.split('\n').length) }));
    return;
  }

  await session.reply(message, i18n.t('command.regras.help'));
}

export const meta = {
  name:        'Regras',
  aliases:     ['regras','regra','rules','rule','normas'],
  description: 'Gerencia as regras do grupo — exibe e permite admins definirem.',
  usage:       '!regras | !regras add <texto> | !regras clear',
  requiredLevel: 'moderator' as const,
  category:    'moderation',
} as const;

export default { handler, meta } satisfies CommandModule;
