// Manipulação de stats de usuários - exclusivo para owners.
//
// Subcomandos:
//   !cheat xp @user <±n>          → adiciona/subtrai XP
//   !cheat coin @user <±n>        → adiciona/subtrai Í-Coins
//   !cheat bank @user <±n>        → adiciona/subtrai saldo bancário
//   !cheat level @user <n>        → define level exato (calcula XP correspondente)
//   !cheat material @user <item> <n> → adiciona/subtrai material (stone, wood, iron…)
//   !cheat give @user <item> <n>  → adiciona item ao inventário da loja
//   !cheat reset @user            → zera XP, coins, materiais e inventário
//   !cheat resetwarn @user        → remove todos os warns do grupo
//   !cheat view @user             → exibe painel completo de stats do usuário
//   !cheat help                   → menu de ajuda

import type { CommandContext } from '../contracts.js';
import type { QueryParam }                    from '../../../contracts/database.js';
import { resolveTarget }                      from '../../../utils/target.js';

const LIMITS = {
  xp:       5_000_000,
  coin:     1_000_000,
  bank:     1_000_000,
  material: 999_999,
  level:    500,
} as const;

import { MATERIAL_KEYS, MATERIAL_EMOJIS, type MaterialKey } from '../../../utils/modules/materials.js';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** XP total necessário para atingir o nível `level` (fórmula da Íris). */
function xpForLevel(level: number): number {
  return Math.floor((level ** 2) * 150 + level * 50);
}

/** Nível atual para `xp` total. */
function levelForXp(xp: number): number {
  let lvl = 0;
  while (xpForLevel(lvl + 1) <= xp) lvl++;
  return lvl;
}

function formatDelta(n: number): string {
  return n >= 0 ? `+${n.toLocaleString('pt-BR')}` : n.toLocaleString('pt-BR');
}

function shortJid(jid: string): string {
  return jid.replace(/@.*/, '');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, sql, perms, i18n, logger } = ctx;
  const userId = message.sender.id;
  const chatId = message.chat.id;

  if (!perms.isOwner(userId)) {
    await session.reply(message, i18n.t('errors.unauthorized'));
    return;
  }

  const invoked = (message.command ?? '').toLowerCase();
  const SUB_ALIAS: Record<string, string> = {
    setxp: 'xp', setlevel: 'level', give: 'give', hack: 'help', godmode: 'help',
  };
  const usedShortcut = Object.hasOwn(SUB_ALIAS, invoked);
  // Quando invocado via atalho (!setxp @user 100), ctx.args já é a lista de argumentos do
  // subcomando; normaliza com um placeholder em [0] para manter args[1]/args[2] válidos
  // em ambos os estilos ("!cheat xp @user 100" e "!setxp @user 100").
  const args = usedShortcut ? ['', ...ctx.args] : ctx.args;
  const sub  = usedShortcut ? SUB_ALIAS[invoked]! : (args[0] ?? 'help').toLowerCase();

  if (sub === 'help') {
    await session.reply(message, i18n.t('command.cheats.help'));
    return;
  }

  // Resolve alvos com suporte completo: @menção, reply, número, JID, LID, -me.
  // Se há múltiplas menções, usa todas; caso contrário, resolve um único alvo.
  // O subcomando ocupa args[0], então passamos argIndex=1 para a busca por número.
  const mentions = [...(message.mentions ?? [])];
  const quotedAuthor = message.quotedMessage?.sender.id;
  if (mentions.length === 0 && quotedAuthor != null) mentions.push(quotedAuthor);

  let targets: string[];
  if (mentions.length > 0) {
    // Múltiplas menções: aplica em todas
    targets = mentions;
  } else {
    // Tenta -me, número, JID, LID ou self via resolveTarget
    const resolved = resolveTarget(ctx, 1);
    // Só usa 'self' como alvo em !cheat view; demais subcomandos exigem alvo explícito
    if (resolved.origin === 'self' && sub !== 'view' && sub !== 'ver' && sub !== 'info') {
      await session.reply(message, i18n.t('command.cheats.no_target'));
      return;
    }
    targets = [resolved.jid];
  }

  logger.info('cheats', { sub, targets: targets.map(shortJid), userId: shortJid(userId) });

  switch (sub) {

    // XP
    case 'xp':
    case 'exp': {
      const delta = clamp((Number.isNaN(parseInt(args[2] ?? args[1] ?? '0', 10)) ? 0 : parseInt(args[2] ?? args[1] ?? '0', 10)), -LIMITS.xp, LIMITS.xp);
      const lines: string[] = [i18n.t('command.cheats.xp_set', { target: '', xp: String(delta), level: '', change: '' }), ''];

      for (const t of targets) {
        const user    = await sql.users.upsert(t);
        const prevXp  = user.xp;
        const newXp   = Math.max(0, prevXp + delta);
        await sql.users.update(t, 'default', { xp: newXp });
        const prevLvl = levelForXp(prevXp);
        const newLvl  = levelForXp(newXp);
        lines.push(
          `👤 @${shortJid(t)}`,
          `  XP: ${prevXp.toLocaleString('pt-BR')} → ${newXp.toLocaleString('pt-BR')} (${formatDelta(delta)})`,
          `  Level: ${prevLvl} → ${newLvl}`,
          ``,
        );
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // COIN
    case 'coin':
    case 'coins':
    case 'moeda': {
      const delta = clamp((Number.isNaN(parseInt(args[2] ?? args[1] ?? '0', 10)) ? 0 : parseInt(args[2] ?? args[1] ?? '0', 10)), -LIMITS.coin, LIMITS.coin);
      const lines: string[] = ['💰 *Cheat Coins:*', ''];

      for (const t of targets) {
        const user     = await sql.users.upsert(t);
        const prev     = user.coins;
        const next     = Math.max(0, prev + delta);
        await sql.users.addCoins(t, 'default', next - prev);
        lines.push(
          `👤 @${shortJid(t)}`,
          `  Coins: ${prev.toLocaleString('pt-BR')} → ${next.toLocaleString('pt-BR')} (${formatDelta(delta)})`,
          ``,
        );
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // BANK
    case 'bank':
    case 'banco': {
      const delta = clamp((Number.isNaN(parseInt(args[2] ?? args[1] ?? '0', 10)) ? 0 : parseInt(args[2] ?? args[1] ?? '0', 10)), -LIMITS.bank, LIMITS.bank);
      const lines: string[] = ['🏦 *Cheat Banco:*', ''];

      for (const t of targets) {
        const bankRow = await sql.bank.upsert(t);
        const prev    = bankRow.bank;
        const next    = Math.max(0, prev + delta);
        await sql.users.update(t, 'default', { bank: next });
        lines.push(
          `👤 @${shortJid(t)}`,
          `  Banco: ${prev.toLocaleString('pt-BR')} → ${next.toLocaleString('pt-BR')} (${formatDelta(delta)})`,
          ``,
        );
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // LEVEL
    case 'level':
    case 'nivel':
    case 'lvl': {
      const level  = clamp((Number.isNaN(parseInt(args[2] ?? args[1] ?? '0', 10)) ? 0 : parseInt(args[2] ?? args[1] ?? '0', 10)), 0, LIMITS.level);
      const newXp  = xpForLevel(level);
      const lines: string[] = ['⭐ *Cheat Level:*', ''];

      for (const t of targets) {
        const user   = await sql.users.upsert(t);
        const prevLv = levelForXp(user.xp);
        await sql.users.update(t, 'default', { xp: newXp });
        lines.push(
          `👤 @${shortJid(t)}`,
          `  Level: ${prevLv} → ${level}`,
          `  XP: ${user.xp.toLocaleString('pt-BR')} → ${newXp.toLocaleString('pt-BR')}`,
          ``,
        );
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // MATERIAL
    case 'material':
    case 'mat': {
      const itemKey = (args[2] ?? '').toLowerCase() as MaterialKey;
      const delta   = clamp((Number.isNaN(parseInt(args[3] ?? '0', 10)) ? 0 : parseInt(args[3] ?? '0', 10)), -LIMITS.material, LIMITS.material);

      if (!MATERIAL_KEYS.includes(itemKey)) {
        await session.reply(message, i18n.t('command.cheats.give_no_item'));
        return;
      }

      const lines: string[] = [`${MATERIAL_EMOJIS[itemKey]} *Cheat Material:*`, ''];

      for (const t of targets) {
        const row = await sql.general.queryOne<Record<MaterialKey, number>>(
          `SELECT stone,wood,iron,gold,rubi,diamond FROM leveling WHERE user_id=? AND group_id='global' AND server='default'`,
          [t as QueryParam],
        ).catch(() => null) ?? {} as Record<MaterialKey, number>;

        const prev = (row[itemKey] as number | undefined) ?? 0;
        const next = Math.max(0, prev + delta);

        await sql.general.execute(
          `INSERT INTO leveling(user_id,group_id,server,${itemKey}) VALUES(?,'global','default',?)
           ON CONFLICT(user_id,group_id,server) DO UPDATE SET ${itemKey}=excluded.${itemKey}`,
          [t as QueryParam, next as QueryParam],
        ).catch(() => void 0);

        lines.push(
          `👤 @${shortJid(t)}`,
          `  ${MATERIAL_EMOJIS[itemKey]} ${itemKey}: ${prev.toLocaleString('pt-BR')} → ${next.toLocaleString('pt-BR')} (${formatDelta(delta)})`,
          ``,
        );
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // GIVE (inventário da loja)
    case 'give':
    case 'dar': {
      const itemKey = (args[2] ?? '').toLowerCase();
      const qty     = Math.max(1, (Number.isNaN(parseInt(args[3] ?? '1', 10)) ? 1 : parseInt(args[3] ?? '1', 10)));

      if (itemKey === "") {
        await session.reply(message, i18n.t('command.cheats.give_no_item'));
        return;
      }

      const lines: string[] = [i18n.t('command.cheats.given', { qty: String(qty), item: itemKey, target: '' }), ''];

      for (const t of targets) {
        const before = await sql.shop.getUserInventory(t).catch(() => []);
        const prev   = before.find((r) => r.item_id === itemKey)?.quantity ?? 0;

        await sql.shop.addToInventory(t, itemKey, qty);

        lines.push(
          `👤 @${shortJid(t)}`,
          `  🎒 ${itemKey}: ${prev} → ${prev + qty} (+${qty})`,
          ``,
        );
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // RESETWARN
    case 'resetwarn':
    case 'clearwarn': {
      const lines: string[] = ['🔔 *Warns resetados:*', ''];

      for (const t of targets) {
        await sql.general.execute(
          'DELETE FROM warn_history WHERE uid=? AND group_id=?',
          [t as QueryParam, chatId as QueryParam],
        ).catch(() => void 0);
        await sql.warns.reset(t, chatId, 'default').catch(() => void 0);
        lines.push(`👤 @${shortJid(t)} — warns removidos ✅`);
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // RESET
    case 'reset': {
      const lines: string[] = [i18n.t('command.cheats.reset_ok', { target: '' }), ''];

      for (const t of targets) {
        await sql.users.update(t, 'default', { xp: 0, coins: 0, bank: 0, messages: 0 });
        await sql.extras.execute(
          'DELETE FROM inventories WHERE user_id=?', [t as QueryParam],
        ).catch(() => void 0);
        await sql.general.execute(
          `UPDATE leveling SET stone=0,wood=0,iron=0,gold=0,rubi=0,diamond=0 WHERE user_id=? AND group_id='global' AND server='default'`,
          [t as QueryParam],
        ).catch(() => void 0);
        lines.push(`👤 @${shortJid(t)} — resetado ✅`);
      }

      await session.sendText(chatId, lines.join('\n'), { mentions: targets, quotedMessage: message });
      break;
    }

    // VIEW
    case 'view':
    case 'ver':
    case 'info': {
      for (const t of targets) {
        const user = await sql.users.upsert(t).catch(() => null);
        const lvl  = levelForXp(user?.xp ?? 0);

        const matRow = await sql.general.queryOne<Record<MaterialKey, number>>(
          `SELECT stone,wood,iron,gold,rubi,diamond FROM leveling WHERE user_id=? AND group_id='global' AND server='default'`,
          [t as QueryParam],
        ).catch(() => null);

        const matLines = matRow != null
          ? MATERIAL_KEYS.map((k) => `  ${MATERIAL_EMOJIS[k]} ${k}: ${(matRow[k]).toLocaleString('pt-BR')}`).join('\n')
          : '  N/A';

        await session.reply(message, i18n.t('command.cheats.info_header', {
          target: shortJid(t),
          data: [
            `⭐ Level: ${lvl} | XP: ${(user?.xp ?? 0).toLocaleString('pt-BR')}`,
            `💰 Coins: ${(user?.coins ?? 0).toLocaleString('pt-BR')}`,
            `🏦 Banco: ${(user?.bank ?? 0).toLocaleString('pt-BR')}`,
            `💬 Mensagens: ${(user?.messages ?? 0).toLocaleString('pt-BR')}`,
            ``,
            `*🪨 Materiais:*`,
            matLines,
          ].join('\n'),
        }));
      }
      break;
    }

    // HELP
    default: {
      await session.reply(message, i18n.t('command.cheats.help'));
    }
  }
}

export const meta = {
  name:          'cheat',
  aliases:       ['cheat', 'cheats', 'hack', 'godmode', 'setxp', 'setlevel', 'give'],
  description:   'Manipula XP, coins, materiais e inventário (exclusivo para owners).',
  requiredLevel: 'owner' as const,
  usage:         '!cheat <xp|coin|bank|level|material|give|reset|resetwarn|view> @user [valor]',
  category:      'owner',
} as const;

export default { handler, meta };
export { handler };