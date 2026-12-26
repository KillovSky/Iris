// Gerenciamento avançado de grupos WhatsApp.
//
// Subcomandos:
//   !promote @user          → promove a admin (bot deve ser admin)
//   !demote  @user          → rebaixa de admin
//   !kick    @user          → remove do grupo
//   !ban     @user          → bane (remove + blacklist persistida no DB)
//   !unban   @user          → remove da blacklist
//   !warn    @user [motivo] → adiciona aviso (3 warns → kick automático)
//   !unwarn  @user          → remove último aviso
//   !warns   @user          → exibe histórico de warns
//   !mute                   → ativa modo somente-admins
//   !unmute                 → desativa modo somente-admins
//   !soadm                  → alterna "só admin manda mensagem" (toggle - mesmo efeito de !mute/!unmute num único comando)
//   !lock                   → tranca edição de info (Baileys: restrict)
//   !unlock                 → destranca edição de info
//   !subject <nome>         → altera nome do grupo
//   !desc <texto>           → altera descrição do grupo
//   !link                   → revela link de convite
//   !revokelink             → revoga e gera novo link
//   !groupinfo              → informações completas do grupo
//   !ephemeral <dias>       → mensagens temporárias (0=desativar, 1/7/30/90)
//   !addmode <all|admin>    → define quem pode adicionar membros

import type { CommandContext }    from '../contracts.js';
import type { QueryParam }        from '../../../contracts/database.js';

const WARN_LIMIT           = 3;
const VALID_EPHEMERAL_DAYS = [0, 1, 7, 30, 90] as const;

function shortJid(jid: string): string {
  return jid.replace(/@.*/, '');
}

/**
 * Normaliza um JID pra comparação - remove sufixo de dispositivo (`:12`) E domínio (`@s.whatsapp.net`,
 * `@lid`, `@g.us`).
 */
function normalizeJid(jid: string): string {
  const at      = jid.indexOf('@');
  const raw     = at >= 0 ? jid.slice(0, at) : jid;
  const noAgent = raw.split('_')[0] ?? raw;
  return noAgent.split(':')[0] ?? noAgent;
}

function isAdminJid(jid: string, admins: readonly string[]): boolean {
  const n = normalizeJid(jid);
  return admins.some((a) => normalizeJid(a) === n);
}

/** Todas as formas de JID (id, lid, phoneNumber) de um participante - ver nota em `makeNormalizedSet`. */
function participantAllForms(p: { id: string; lid?: string | undefined; phoneNumber?: string | undefined }): string[] {
  return [p.id, p.lid, p.phoneNumber].filter((v): v is string => v != null && v !== '');
}

/** `Set`-like helper que compara JIDs normalizados em vez de string bruta. */
function makeNormalizedSet(jids: readonly string[]): { has(jid: string): boolean } {
  const normalized = new Set(jids.map(normalizeJid));
  return { has: (jid: string) => normalized.has(normalizeJid(jid)) };
}

function nowStamp(): string {
  return new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** Extrai mentionedJid do contextInfo Baileys de forma recursiva */

async function initTables(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS warn_history (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      uid        TEXT    NOT NULL,
      group_id   TEXT    NOT NULL,
      admin_id   TEXT    NOT NULL,
      reason     TEXT    NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    )
  `).catch(() => void 0);
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS ban_list (
      uid        TEXT NOT NULL,
      group_id   TEXT NOT NULL,
      admin_id   TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (uid, group_id)
    )
  `).catch(() => void 0);
}

async function getWarnCount(uid: string, chatId: string, ctx: CommandContext): Promise<number> {
  const row = await ctx.sql.general.queryOne<{ count: number }>(
    'SELECT COUNT(*) AS count FROM warn_history WHERE uid=? AND group_id=?',
    [uid as QueryParam, chatId as QueryParam],
  ).catch(() => null);
  return row?.count ?? 0;
}

async function addWarn(
  uid: string, chatId: string, adminId: string, reason: string, ctx: CommandContext,
): Promise<number> {
  await ctx.sql.general.execute(
    'INSERT INTO warn_history(uid,group_id,admin_id,reason,created_at) VALUES(?,?,?,?,?)',
    [uid as QueryParam, chatId as QueryParam, adminId as QueryParam,
     reason as QueryParam, Date.now() as QueryParam],
  ).catch(() => void 0);
  // Contador oficial, lido pelo `!perfil` e pelo limite de avisos do dispatcher.
  await ctx.sql.warns.add(uid, chatId, 'default', reason, adminId).catch(() => void 0);
  return getWarnCount(uid, chatId, ctx);
}

async function removeLastWarn(uid: string, chatId: string, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    `DELETE FROM warn_history WHERE id=(
       SELECT id FROM warn_history WHERE uid=? AND group_id=? ORDER BY created_at DESC LIMIT 1
     )`,
    [uid as QueryParam, chatId as QueryParam],
  ).catch(() => void 0);
  await ctx.sql.warns.remove(uid, chatId, 'default').catch(() => void 0);
}

async function getWarnList(
  uid: string, chatId: string, ctx: CommandContext,
): Promise<{ reason: string; created_at: number }[]> {
  return ctx.sql.general.query<{ reason: string; created_at: number }>(
    'SELECT reason, created_at FROM warn_history WHERE uid=? AND group_id=? ORDER BY created_at DESC',
    [uid as QueryParam, chatId as QueryParam],
  ).catch(() => []);
}

async function addToBanList(uid: string, chatId: string, adminId: string, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    'INSERT OR IGNORE INTO ban_list(uid,group_id,admin_id,created_at) VALUES(?,?,?,?)',
    [uid as QueryParam, chatId as QueryParam, adminId as QueryParam, Date.now() as QueryParam],
  ).catch(() => void 0);
}

async function removeFromBanList(uid: string, chatId: string, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    'DELETE FROM ban_list WHERE uid=? AND group_id=?',
    [uid as QueryParam, chatId as QueryParam],
  ).catch(() => void 0);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, groups, sql, perms, i18n, logger } = ctx;

  await initTables(ctx);

  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const cmd     = (message.command ?? 'manager').toLowerCase();
  const ts      = nowStamp();

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  // Admins do WhatsApp contam como moderador mesmo sem registro no banco.
  const isMod = (await perms.hasLevel(userId, 'moderator')) || ctx.chat.isAdmin;
  if (!isMod) {
    await session.reply(message, i18n.t('permissions.no_access'));
    return;
  }

  // Metadados do grupo - usado em múltiplas branches
  let groupMeta: Awaited<ReturnType<typeof groups.getGroupMetadata>> | null = null;
  try { groupMeta = await groups.getGroupMetadata(chatId); } catch { /* gracioso */ }

  // Inclui todas as formas de JID (id, lid, phoneNumber) de cada participante.
  const adminIds  = makeNormalizedSet(
    (groupMeta?.participants.filter((p) => p.admin != null) ?? []).flatMap(participantAllForms),
  );
  const memberIds = makeNormalizedSet(
    (groupMeta?.participants ?? []).flatMap(participantAllForms),
  );
  const botId     = session.botId ?? '';
  const botAdmin  = adminIds.has(botId) || isAdminJid(botId, ctx.chat.admins);

  async function requireBotAdmin(): Promise<boolean> {
    if (!botAdmin) {
      await session.reply(message, i18n.t('command.manager.not_admin'));
      return false;
    }
    return true;
  }

  // Alvos: as menções têm prioridade; sem elas, o autor da mensagem citada.
  const mentioned    = (message.mentions ?? []).filter((j) => j !== userId && j !== botId);
  const quotedAuthor = message.quotedMessage?.sender.id;
  const targets = mentioned.length > 0
    ? mentioned
    : (quotedAuthor != null && quotedAuthor !== '' && quotedAuthor !== userId && quotedAuthor !== botId
        ? [quotedAuthor]
        : []);

  logger.info('manager', { cmd, targets: targets.map(shortJid), user: shortJid(userId) });

  switch (cmd) {

    // Promote
    case 'promote':
    case 'admin': {
      if (!await requireBotAdmin()) return;
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.promote_no_target'));
        return;
      }
      const eligible = targets.filter((j) => memberIds.has(j) && !adminIds.has(j));
      if (eligible.length === 0) {
        await session.reply(message, i18n.t('command.manager.promote_already'));
        return;
      }
      await groups.updateParticipants(chatId, eligible, 'promote');
      const names = eligible.map((j) => `› @${shortJid(j)}`).join('\n');
      await session.sendText(chatId, i18n.t('command.manager.promote_ok', {
        count: String(eligible.length), names, timestamp: ts,
      }), { mentions: [...eligible, userId], quotedMessage: message });
      break;
    }

    // Demote
    case 'demote':
    case 'deadmin': {
      if (!await requireBotAdmin()) return;
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.demote_no_target'));
        return;
      }
      const eligible = targets.filter(
        (j) => memberIds.has(j) && adminIds.has(j) && !perms.isOwner(j) && j !== botId,
      );
      if (eligible.length === 0) {
        await session.reply(message, i18n.t('command.manager.demote_none'));
        return;
      }
      await groups.updateParticipants(chatId, eligible, 'demote');
      const names = eligible.map((j) => `› @${shortJid(j)}`).join('\n');
      await session.sendText(chatId, i18n.t('command.manager.demote_ok', {
        count: String(eligible.length), names, timestamp: ts,
      }), { mentions: [...eligible, userId], quotedMessage: message });
      break;
    }

    // Kick
    case 'kick':
    case 'remove': {
      if (!await requireBotAdmin()) return;
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.kick_no_target'));
        return;
      }
      const eligible = targets.filter(
        (j) => memberIds.has(j) && !perms.isOwner(j) && j !== botId,
      );
      if (eligible.length === 0) {
        await session.reply(message, i18n.t('command.manager.kick_none'));
        return;
      }
      await groups.updateParticipants(chatId, eligible, 'remove');
      const names = eligible.map((j) => `› @${shortJid(j)}`).join('\n');
      await session.sendText(chatId, i18n.t('command.manager.kick_ok', {
        count: String(eligible.length), names, timestamp: ts,
      }), { mentions: [...eligible, userId], quotedMessage: message });
      break;
    }

    // Ban
    case 'ban':
    case 'banir': {
      if (!await requireBotAdmin()) return;
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.ban_no_target'));
        return;
      }
      const eligible = targets.filter((j) => !perms.isOwner(j) && j !== botId);
      for (const t of eligible) {
        await addToBanList(t, chatId, userId, ctx);
        if (memberIds.has(t)) {
          await groups.updateParticipants(chatId, [t], 'remove').catch(() => void 0);
        }
      }
      const names = eligible.map((j) => `› @${shortJid(j)}`).join('\n');
      await session.sendText(chatId, i18n.t('command.manager.ban_ok', {
        count: String(eligible.length), names, timestamp: ts,
      }), { mentions: [...eligible, userId], quotedMessage: message });
      break;
    }

    // Unban
    case 'unban':
    case 'desbanir': {
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.unban_no_target'));
        return;
      }
      for (const t of targets) await removeFromBanList(t, chatId, ctx);
      const names = targets.map((j) => `› @${shortJid(j)}`).join('\n');
      await session.sendText(chatId, i18n.t('command.manager.unban_ok', {
        count: String(targets.length), names, timestamp: ts,
      }), { mentions: [...targets, userId], quotedMessage: message });
      break;
    }

    // Warn
    case 'warn':
    case 'avisar': {
      if (!await requireBotAdmin()) return;
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.warn_no_target'));
        return;
      }
      const filtered = args.filter((a) => !a.startsWith('@') && !/^\d+$/.test(a));
      const reasonRaw = filtered.slice(1).join(' ').trim();
      const reason = reasonRaw !== '' ? reasonRaw : 'Comportamento inadequado';

      for (const t of targets) {
        if (perms.isOwner(t) || adminIds.has(t)) continue;
        const count  = await addWarn(t, chatId, userId, reason, ctx);
        const kicked = count >= WARN_LIMIT ? i18n.t('command.manager.warn_kicked') : '';
        await session.sendText(chatId, i18n.t('command.manager.warn_entry', {
          user: shortJid(t), count: String(count), reason, kicked,
        }), { mentions: [t, userId], quotedMessage: message });
        if (count >= WARN_LIMIT) {
          await groups.updateParticipants(chatId, [t], 'remove').catch(() => void 0);
        }
      }
      break;
    }

    // Unwarn
    case 'unwarn': {
      if (targets.length === 0) {
        await session.reply(message, i18n.t('command.manager.unwarn_no_target'));
        return;
      }
      for (const t of targets) {
        await removeLastWarn(t, chatId, ctx);
        const count = await getWarnCount(t, chatId, ctx);
        await session.sendText(chatId, i18n.t('command.manager.unwarn_ok', {
          user: shortJid(t), count: String(count), timestamp: ts,
        }), { mentions: [t], quotedMessage: message });
      }
      break;
    }

    // Warns
    case 'warns': {
      const t        = targets[0] ?? userId;
      const warnList = await getWarnList(t, chatId, ctx);
      if (warnList.length === 0) {
        await session.sendText(chatId,
          i18n.t('command.manager.unwarn_none', { user: shortJid(t) }),
          { mentions: [t], quotedMessage: message });
        return;
      }
      const entries = warnList.map((w, i) =>
        i18n.t('command.manager.warns_entry', {
          pos:    String(i + 1),
          reason: w.reason,
          date:   new Date(w.created_at).toLocaleDateString('pt-BR'),
        }),
      ).join('\n');
      await session.sendText(chatId, i18n.t('command.manager.warns_list', {
        user: shortJid(t), count: String(warnList.length), list: entries,
      }), { mentions: [t], quotedMessage: message });
      break;
    }

    // Mute (grupo inteiro - todos exceto admins ficam sem poder mandar msg)
    case 'muteall':
    case 'silenciartodos': {
      if (!await requireBotAdmin()) return;
      await groups.updateGroupSetting(chatId, 'announcement');
      await sql.groups.update(chatId, 'default', { muteall: 1 });
      await session.reply(message, i18n.t('command.manager.mute_ok', { timestamp: ts }));
      break;
    }

    case 'unmuteall':
    case 'dessilenciartodos': {
      if (!await requireBotAdmin()) return;
      await groups.updateGroupSetting(chatId, 'not_announcement');
      await sql.groups.update(chatId, 'default', { muteall: 0 });
      await session.reply(message, i18n.t('command.manager.unmute_ok', { timestamp: ts }));
      break;
    }

    // Alterna entre só admins e todos poderem enviar mensagens.
    case 'soadm': {
      if (!await requireBotAdmin()) return;
      const group   = await sql.groups.findById(chatId, 'default');
      const closing = group?.muteall !== 1;
      await groups.updateGroupSetting(chatId, closing ? 'announcement' : 'not_announcement');
      await sql.groups.update(chatId, 'default', { muteall: closing ? 1 : 0 });
      await session.reply(message, i18n.t(closing ? 'command.manager.soadm_closed' : 'command.manager.soadm_opened', { timestamp: ts }));
      break;
    }

    // Lock / Unlock (edição de info do grupo - nome, foto, descrição)
    case 'lock':
    case 'onlyadms': {
      if (!await requireBotAdmin()) return;
      await groups.updateGroupSetting(chatId, 'locked');
      await session.reply(message, i18n.t('command.manager.lock_ok', { timestamp: ts }));
      break;
    }

    case 'unlock': {
      if (!await requireBotAdmin()) return;
      await groups.updateGroupSetting(chatId, 'unlocked');
      await session.reply(message, i18n.t('command.manager.unlock_ok', { timestamp: ts }));
      break;
    }

    // Subject
    case 'subject':
    case 'renomear':
    case 'nome': {
      if (!await requireBotAdmin()) return;
      const name = args.slice(1).join(' ').trim();
      if (name === "" || name.length < 1 || name.length > 100) {
        await session.reply(message, i18n.t('command.manager.subject_invalid'));
        return;
      }
      await groups.updateGroupSubject(chatId, name);
      await session.reply(message, i18n.t('command.manager.subject_ok', { name, timestamp: ts }));
      break;
    }

    // Description
    case 'desc':
    case 'description':
    case 'descricao': {
      if (!await requireBotAdmin()) return;
      const desc = args.slice(1).join(' ').trim();
      await groups.updateGroupDescription(chatId, desc);
      await session.reply(message, i18n.t('command.manager.desc_ok', { timestamp: ts }));
      break;
    }

    // Link
    case 'link': {
      if (!await requireBotAdmin()) return;
      const link = await groups.getInviteCode(chatId).catch(() => null);
      if (link == null) { await session.reply(message, i18n.t('command.manager.link_not_found')); return; }
      await session.reply(message, i18n.t('command.manager.link_ok', { link }));
      break;
    }

    case 'revokelink': {
      if (!await requireBotAdmin()) return;
      const newLink = await groups.revokeInviteCode(chatId).catch(() => null);
      if (newLink == null) { await session.reply(message, i18n.t('command.manager.revokelink_error')); return; }
      await session.reply(message, i18n.t('command.manager.revokelink_ok', { link: newLink, timestamp: ts }));
      break;
    }

    // Add (adiciona participante por menção ou número)
    case 'add':
    case 'unkick': {
      if (!await requireBotAdmin()) return;
      // Extrai JIDs: primeiros de menções, depois de números no body
      let toAdd: string[] = [...[...ctx.chat.admins]]; // reutiliza array — será sobrescrito
      toAdd = targets.filter((j) => !ctx.chat.members.includes(j));

      // Fallback: número bruto no corpo da mensagem
      if (toAdd.length === 0) {
        const numMatches = (ctx.message.body ?? '')
          .replace(/[^\d\s+]/g, ' ')
          .match(/\d{8,15}/g) ?? [];
        toAdd = numMatches.map((n) => `${n.replace(/\D/g, '')}@s.whatsapp.net`);
      }

      if (toAdd.length === 0) {
        await session.reply(message, i18n.t('command.manager.add_no_target'));
        return;
      }

      const addResults = await groups.updateParticipants(chatId, toAdd, 'add').catch(() => null);
      void addResults;
      await session.sendText(chatId, i18n.t('command.manager.add_ok', {
        names: toAdd.map((j) => `@${j.replace(/@.*/, '')}`).join(', '),
        total: String(toAdd.length),
        timestamp: ts,
      }), { mentions: toAdd });
      break;
    }

    // Softban (kick temporário - remove e re-adiciona após 3s)
    case 'softban':
    case 'softkick': {
      if (!await requireBotAdmin()) return;
      const softTargets = targets.filter(
        (j) => j !== userId && j !== (session.botId ?? '') && !isAdminJid(j, ctx.chat.admins),
      );
      if (softTargets.length === 0) {
        await session.reply(message, i18n.t('command.manager.kick_no_target'));
        return;
      }
      await groups.updateParticipants(chatId, softTargets, 'remove');
      // Re-adiciona após 3s (softban = flush de histórico de mensagens)
      setTimeout(() => {
        void groups.updateParticipants(chatId, softTargets, 'add').catch(() => void 0);
      }, 3_000);
      await session.sendText(chatId, i18n.t('command.manager.softban_ok', {
        names: softTargets.map((j) => `@${j.replace(/@.*/, '')}`).join(', '),
        timestamp: ts,
      }), { mentions: softTargets, quotedMessage: message });
      break;
    }

    // JoinApproval (aprovação de entrada no grupo)
    case 'joinapproval':
    case 'approval':
    case 'approvalmode': {
      if (!await requireBotAdmin()) return;
      const currentApproval = groupMeta?.joinApprovalMode ?? false;
      const newMode         = args.includes('off') ? 'off'
                            : args.includes('on')  ? 'on'
                            : currentApproval       ? 'off' : 'on';
      await groups.setJoinApprovalMode(chatId, newMode);
      await session.reply(message, i18n.t('command.manager.joinapproval_ok', {
        mode:      newMode,
        timestamp: ts,
      }));
      break;
    }

    // Photo (atualiza foto do grupo)
    case 'photo':
    case 'setphoto':
    case 'fotodogrupo': {
      if (!await requireBotAdmin()) return;
      const photoSrc = ctx.media.buffer
        ?? (message.quotedMessage as { mediaBuffer?: Buffer } | undefined)?.mediaBuffer
        ?? (ctx.quoted.exists
          ? await session.downloadMedia(message.quotedMessage!).then((r) => r?.buffer ?? null).catch(() => null)
          : null);
      if (photoSrc == null) {
        await session.reply(message, i18n.t('command.manager.photo_no_media'));
        return;
      }
      await groups.updateProfilePicture(chatId, photoSrc).catch(() => void 0);
      await session.reply(message, i18n.t('command.manager.photo_ok', { timestamp: ts }));
      break;
    }

    // GroupInfo
    case 'groupinfo': {
      if (groupMeta == null) { await session.reply(message, i18n.t('command.manager.groupinfo_error')); return; }
      const admins = groupMeta.participants.filter((p) => p.admin != null);
      await session.sendText(chatId, i18n.t('command.manager.groupinfo_ok', {
        subject:     groupMeta.subject,
        description: groupMeta.description?.slice(0, 300) ?? '—',
        members:     String(groupMeta.participants.length),
        admins:      String(admins.length),
        chatId,
      }), {
        mentions:      admins.slice(0, 5).map((p) => p.id),
        quotedMessage: message,
      });
      break;
    }

    // Ephemeral
    case 'ephemeral':
    case 'temporario': {
      if (!await requireBotAdmin()) return;
      const _daysRaw = parseInt(args[1] ?? '0', 10);
      const days = Number.isNaN(_daysRaw) ? 0 : _daysRaw;
      if (!(VALID_EPHEMERAL_DAYS as readonly number[]).includes(days)) {
        await session.reply(message, i18n.t('command.manager.ephemeral_invalid'));
        return;
      }
      await groups.toggleEphemeral(chatId, days * 86_400);
      await session.reply(message, days === 0
        ? i18n.t('command.manager.ephemeral_off', { timestamp: ts })
        : i18n.t('command.manager.ephemeral_on', { label: `${days} dia(s)`, timestamp: ts }),
      );
      break;
    }

    // AddMode
    case 'addmode': {
      if (!await requireBotAdmin()) return;
      const mode = (args[1] ?? '').toLowerCase();
      if (!['all', 'admin'].includes(mode)) {
        await session.reply(message, i18n.t('command.manager.addmode_invalid'));
        return;
      }
      await groups.setAddMode(chatId, mode === 'all' ? 'all_member_add' : 'admin_add');
      const label = mode === 'all'
        ? i18n.t('command.manager.addmode_all')
        : i18n.t('command.manager.addmode_admin');
      await session.reply(message, i18n.t('command.manager.addmode_ok', { label, timestamp: ts }));
      break;
    }

    // Help
    default: {
      await session.reply(message, i18n.t('command.manager.help'));
    }
  }
}

export const meta = {
  name:          'manager',
  aliases:       ['manager', 'promote', 'admin', 'demote', 'deadmin', 'kick', 'remove',
                  'ban', 'banir', 'unban', 'desbanir', 'warn', 'unwarn', 'warns',
                  'lock', 'unlock', 'link', 'revokelink',
                  'groupinfo', 'ephemeral', 'addmode', 'subject', 'desc',
                  'add', 'unkick', 'softban', 'softkick',
                  'joinapproval', 'approval', 'approvalmode',
                  'photo', 'setphoto', 'fotodogrupo'],
  description:   'Gerenciamento completo de grupos: promoção, ban, warns, config, add, softban e mais.',
  requiredLevel: 'moderator' as const,
  groupOnly:     true,
  usage:         '!promote | !demote | !kick | !ban | !warn | !mute | !lock | !add | !softban | !joinapproval | !photo | ...',
  category:      'moderation',
} as const;

export default { handler, meta };
export { handler };