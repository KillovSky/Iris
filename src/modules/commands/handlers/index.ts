// Painel unificado de configuração e eventos de grupo.
//
// USO RÁPIDO:
//   !handlers                     → painel completo do grupo
//   !handlers <feature> on|off    → ativa/desativa feature
//   !handlers prefix /            → muda prefixo (e o tranca como exclusivo)
//   !handlers prefix off          → volta ao prefixo padrão e destrava
//   !handlers lang en-US          → muda idioma
//   !handlers welcome text Olá {{name}}! → define texto de boas-vindas
//   !handlers reset               → reseta todas as configs para padrão
//   !handlers help                → ajuda completa
import type { CommandModule, CommandContext } from '../contracts.js';
import type { GroupRecord }                   from '../../../plugins/sql/repositories.js';
import { getDialogue }                        from '../../../utils/dialogue.js';

// Tipos

export interface GroupEventCtx {
  readonly chatId:       string;
  readonly participants: string[];
  readonly action:       'add' | 'remove' | 'promote' | 'demote' | 'modify';
  readonly groupName:    string;
}

type BoolFeature = 'antilink' | 'welcome' | 'farewell' | 'antispam' | 'leveling'
  | 'nsfw' | 'muteall' | 'ignore_group' | 'antifake' | 'autolink';

const BOOL_FEATURES: readonly BoolFeature[] = [
  'antilink', 'welcome', 'farewell', 'antispam', 'leveling',
  'nsfw', 'muteall', 'ignore_group', 'antifake', 'autolink',
] as const;

// Painel de Status

function row(label: string, val: number | boolean, extra = ''): string {
  const icon = (val !== 0 && val !== false) ? '🟢' : '🔴';
  return `${icon} *${label}*${extra !== "" ? ` — ${extra}` : ''}`;
}

async function buildPanel(group: GroupRecord, chatId: string, chatName: string): Promise<string> {
  let meta: Record<string, Record<string, unknown>> = {};
  try { meta = JSON.parse(group.meta) as typeof meta; } catch { /* ignore */ }

  const wTxt = (meta['welcome']?.['text'] as string | undefined)   ?? '';
  const fTxt = (meta['farewell']?.['text'] as string | undefined)  ?? '';
  const alMode = (meta['antilink']?.['mode'] as string | undefined) ?? 'delete';

  const lines = [
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    `⚙️ *Configurações — ${chatName ?? chatId}*\n`,
    `📊 *Features*`,
    row('Leveling',      group.leveling),
    row('Welcome',       group.welcome,   wTxt !== "" ? `_"${wTxt.slice(0, 40)}"_` : ''),
    row('Farewell',      group.farewell,  fTxt !== "" ? `_"${fTxt.slice(0, 40)}"_` : ''),
    row('Anti-Link',     group.antilink,  group.antilink !== 0 && !Number.isNaN(group.antilink) ? `modo: ${alMode}` : ''),
    row('Anti-Spam',     group.antispam),
    row('Anti-Fake',     group.antifake),
    row('NSFW',          group.nsfw),
    row('Mute All',      group.muteall),
    row('Auto-Link',     group.autolink),
    row('Ignorar Grupo', group.ignore_group),
    ``,
    `🔧 *Configurações Gerais*`,
    `🔤 Prefixo: \`${group.prefix !== '' ? group.prefix : '!'}\`${group.prefix_locked === 1 ? ' 🔒 _(exclusivo — outros prefixos bloqueados)_' : ''}`,
    `🌐 Idioma:  ${group.lang !== '' ? group.lang : 'pt-BR'}`,
    ``,
    `_Use_ *!handlers <feature> on/off* _para alterar_`,
    `_Ex: !handlers leveling on | !handlers antilink off_`,
    `_Múltiplas de uma vez: !handlers antilink,antispam,nsfw on_`,
    `_Tudo de uma vez: !handlers all on | !handlers all off_`,
  ];
  return lines.join('\n');
}

// Handler Principal

async function handler(ctx: CommandContext): Promise<void> {
  const { message, argl, session, sql, i18n, perms, logger, chat } = ctx;
  const chatId    = message.chat.id;
  const chatName  = message.chat.groupName ?? chatId;
  const isGroup   = message.chat.isGroup;

  if (!isGroup) {
    await session.reply(message, i18n.t('extras.only_groups'));
    return;
  }

  const sub = (argl[0] ?? '').toLowerCase();

  // Help
  if (sub === 'help' || sub === '--help' || sub === 'ajuda') {
    const helpText = await getDialogue(sql, i18n, 'handlers', 'help', 'command.handlers.help');
    await session.reply(message, helpText);
    return;
  }

  // Painel de status (sem args)
  if (sub === "" || sub === 'status' || sub === 'list' || sub === 'painel') {
    const group = await sql.groups.findById(chatId, 'default');
    if (group == null) {
      await sql.groups.upsert(chatId, 'default');
      const fresh = await sql.groups.findById(chatId, 'default');
      await session.reply(message, await buildPanel(fresh!, chatId, chatName));
    } else {
      await session.reply(message, await buildPanel(group, chatId, chatName));
    }
    return;
  }

  // Verificar permissão para alterações
  const permLvl = await perms.getLevel(message.sender.id);
  if (!permLvl.isModerator && !permLvl.isOwner) {
    await session.reply(message, i18n.t('extras.no_permission'));
    return;
  }

  // Reset
  if (sub === 'reset') {
    await sql.groups.update(chatId, 'default', {
      antilink: 0, welcome: 0, farewell: 0, antispam: 0, leveling: 0,
      nsfw: 0, muteall: 0, ignore_group: 0, antifake: 0, autolink: 0,
      prefix: '!', prefix_locked: 0, lang: 'pt-BR', meta: '{}',
    } as Partial<Omit<GroupRecord, 'id' | 'server' | 'created_at' | 'updated_at'>>);
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.handlers.reset_ok'));
    return;
  }

  // Booleanas: !handlers <feature[,feature2,...]|all> on|off
  // Suporta multi-ativação/desativação: !handlers antilink,antispam on
  // (vírgula ou espaço como separador) e !handlers all on|off.
  {
    const lastArg = (argl[argl.length - 1] ?? '').toLowerCase();
    const isOn    = ['on', '1', 'true', 'ativar', 'enable', 'sim', 'yes'].includes(lastArg);
    const isOff   = ['off', '0', 'false', 'desativar', 'disable', 'nao', 'não', 'no'].includes(lastArg);

    if (isOn || isOff) {
      const rawFeatures = argl.slice(0, -1).join(' ').split(/[\s,]+/).map((s) => s.toLowerCase()).filter(Boolean);
      const wantsAll    = rawFeatures.includes('all') || rawFeatures.includes('todos') || rawFeatures.includes('tudo');
      const features    = wantsAll
        ? [...BOOL_FEATURES]
        : rawFeatures.filter((f): f is BoolFeature => (BOOL_FEATURES as readonly string[]).includes(f));
      const unknown = wantsAll ? [] : rawFeatures.filter((f) => !(BOOL_FEATURES as readonly string[]).includes(f));

      if (features.length > 0) {
        // Requer o bot seja admin para features de moderação
        const needsAdmin: BoolFeature[] = ['antilink', 'antispam', 'antifake', 'muteall'];
        const blockedByAdmin = features.filter((f) => needsAdmin.includes(f) && !chat.isBotAdmin);

        const toApply = features.filter((f) => !blockedByAdmin.includes(f));
        const numVal  = isOn ? 1 : 0;

        if (toApply.length > 0) {
          await sql.groups.update(
            chatId, 'default',
            Object.fromEntries(toApply.map((f) => [f, numVal])) as Partial<GroupRecord>,
          );
          logger.info('handlers: features alteradas', { chatId, features: toApply, val: numVal });
        }

        const icon  = isOn ? '🟢' : '🔴';
        const lines: string[] = [];
        if (toApply.length > 0) {
          lines.push(`${icon} ${toApply.map((f) => `*${f}*`).join(', ')} ${isOn ? 'ativado(s)' : 'desativado(s)'}`);
        }
        if (blockedByAdmin.length > 0) {
          lines.push(`⚠️ Não alterado (bot precisa ser admin): ${blockedByAdmin.map((f) => `*${f}*`).join(', ')}`);
        }
        if (unknown.length > 0) {
          lines.push(`❓ Ignorado (desconhecido): ${unknown.map((f) => `\`${f}\``).join(', ')}`);
        }

        await session.reactWork(message, toApply.length > 0 ? '✅' : '⚠️');
        await session.reply(message, lines.join('\n'));
        return;
      }
    }
  }

  if (BOOL_FEATURES.includes(sub as BoolFeature)) {
    // Chegou aqui só se o último argumento não era on/off reconhecido
    await session.reply(message, i18n.t('command.handlers.need_on_off', { feature: sub }));
    return;
  }

  // Prefixo
  if (sub === 'prefix' || sub === 'prefixo') {
    const val = argl[1] ?? '';

    // !handlers prefix off|default|padrao → volta ao prefixo padrão e destrava
    // os prefixos globais (escape hatch além da flag --force-prefix).
    if (['off', 'default', 'padrao', 'padrão'].includes(val)) {
      await sql.groups.update(chatId, 'default', { prefix: '!', prefix_locked: 0 });
      await session.reactWork(message, '✅');
      await session.reply(message, i18n.t('command.handlers.prefix_unlocked'));
      return;
    }

    if (val === "" || val.length > 3) {
      await session.reply(message, i18n.t('command.handlers.prefix_invalid'));
      return;
    }
    // Definir um prefixo customizado tranca o grupo nele: os prefixos globais
    // (!, /, etc.) param de disparar comandos aqui. Válvula de escape: a flag
    // --force-prefix (em qualquer mensagem) ou "!handlers prefix off".
    await sql.groups.update(chatId, 'default', { prefix: val, prefix_locked: 1 });
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.handlers.prefix_changed', { val }));
    return;
  }

  // Idioma
  if (sub === 'lang' || sub === 'idioma' || sub === 'lingua') {
    const val = (argl[1] ?? '').toLowerCase();
    if (!['pt-br', 'en-us', 'pt', 'en'].includes(val)) {
      await session.reply(message, i18n.t('command.handlers.lang_invalid'));
      return;
    }
    const normalized = val.includes('en') ? 'en-US' : 'pt-BR';
    await sql.groups.update(chatId, 'default', { lang: normalized });
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.handlers.lang_changed', { lang: normalized }));
    return;
  }

  // Texto de welcome/farewell
  if (sub === 'welcome_text' || sub === 'welcome-text' || sub === 'wtext') {
    const text = argl.slice(1).join(' ').trim();
    if (text === "") {
      await session.reply(message, i18n.t('command.handlers.text_missing'));
      return;
    }
    await sql.groups.setMeta(chatId, 'default', { welcome: { enable: true, text, media: '' } });
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.handlers.welcome_saved', { preview: text.slice(0, 80) }));
    return;
  }

  if (sub === 'farewell_text' || sub === 'farewell-text' || sub === 'ftext') {
    const text = argl.slice(1).join(' ').trim();
    if (text === "") {
      await session.reply(message, i18n.t('command.handlers.text_missing'));
      return;
    }
    await sql.groups.setMeta(chatId, 'default', { farewell: { enable: true, text, media: '' } });
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.handlers.farewell_saved', { preview: text.slice(0, 80) }));
    return;
  }

  // Antilink mode
  if (sub === 'antilink_mode' || sub === 'antilink-mode' || sub === 'almode') {
    const mode = (argl[1] ?? '').toLowerCase();
    if (!['warn', 'kick', 'ban'].includes(mode)) {
      await session.reply(message, i18n.t('command.handlers.antilink_modes'));
      return;
    }
    const existing = await sql.groups.getMeta(chatId, 'default');
    await sql.groups.setMeta(chatId, 'default', {
      antilink: {
        enable:    true,
        mode:      mode as 'warn' | 'kick' | 'ban',
        whitelist: existing.antilink?.whitelist ?? [],
      },
    });
    await session.reactWork(message, '✅');
    await session.reply(message, i18n.t('command.handlers.antilink_mode_set', { mode }));
    return;
  }

  await session.reply(message, i18n.t('command.handlers.unknown_feature', { sub }));
}

// Event handlers — chamados pelo GroupsPlugin

export async function onJoin(ctx: CommandContext, event: GroupEventCtx): Promise<void> {
  const { session, sql, i18n, logger } = ctx;
  const group = await sql.groups.findById(event.chatId, 'default').catch(() => null);
  let welcomeText: string | null = null;

  try {
    const meta = JSON.parse(group?.meta ?? '{}') as Record<string, Record<string, unknown>>;
    if (typeof meta['welcome']?.['text'] === 'string') {
      welcomeText = meta['welcome']['text'];
    }
  } catch { /* usa fallback abaixo */ }

  // Sem texto customizado pelo grupo: usa uma resposta aleatória do banco de
  // diálogos (categoria 'greets', trigger 'welcome') pra dar variedade, com
  // fallback pro texto estático do i18n se o banco não tiver nada.
  if (welcomeText == null) {
    const dbText = await sql.dialogues.getPluginDialogue('greets', 'welcome', 'pt-BR').catch(() => null);
    welcomeText = dbText ?? i18n.t('command.handlers.welcome', { name: '{{name}}', group: event.groupName });
  }

  for (const uid of event.participants) {
    const name = `+${uid.replace(/@.*/, '')}`;
    try {
      await sql.users.upsert(uid).catch(() => null);
      await session.sendText(
        event.chatId,
        welcomeText.replace(/\{\{name\}\}/g, name).replace(/\{\{group\}\}/g, event.groupName),
        { mentions: [uid] },
      );
    } catch (err) {
      logger.warn('handlers.onJoin err', { uid, err: String(err) });
    }
  }

  // Quarentena: se ativada neste grupo, todo novo membro entra com
  // um prazo em que mídia/link são removidos automaticamente - ver
  // `#checkQuarantine` em `src/plugins/groups/index.ts`.
  try {
    const groupMeta = await sql.groups.getMeta(event.chatId);
    if (groupMeta.quarantine?.enabled === true) {
      const active = { ...(groupMeta.quarantine.active ?? {}) };
      const expiresAt = Date.now() + groupMeta.quarantine.minutes * 60_000;
      for (const uid of event.participants) active[uid] = expiresAt;

      await sql.groups.setMeta(event.chatId, 'default', {
        quarantine: { enabled: true, minutes: groupMeta.quarantine.minutes, active },
      });
    }
  } catch (err) {
    logger.warn('handlers.onJoin: falha ao aplicar quarentena.', { err: String(err) });
  }
}

export async function onLeave(ctx: CommandContext, event: GroupEventCtx): Promise<void> {
  const { session, sql, i18n, logger } = ctx;
  const group = await sql.groups.findById(event.chatId, 'default').catch(() => null);
  let farewellText: string | null = null;

  try {
    const meta = JSON.parse(group?.meta ?? '{}') as Record<string, Record<string, unknown>>;
    if (typeof meta['farewell']?.['text'] === 'string') {
      farewellText = meta['farewell']['text'];
    }
  } catch { /* usa fallback abaixo */ }

  // Mesma lógica do onJoin: sem texto customizado, varia via banco de diálogos
  // (categoria 'greets', trigger 'goodbye').
  if (farewellText == null) {
    const dbText = await sql.dialogues.getPluginDialogue('greets', 'goodbye', 'pt-BR').catch(() => null);
    farewellText = dbText ?? i18n.t('command.handlers.farewell', { name: '{{name}}', group: event.groupName });
  }

  for (const uid of event.participants) {
    const name = `+${uid.replace(/@.*/, '')}`;
    try {
      await session.sendText(
        event.chatId,
        farewellText.replace(/\{\{name\}\}/g, name).replace(/\{\{group\}\}/g, event.groupName),
      );
    } catch (err) {
      logger.warn('handlers.onLeave err', { uid, err: String(err) });
    }
  }
}

export async function onPromote(ctx: CommandContext, event: GroupEventCtx): Promise<void> {
  const { session, i18n } = ctx;
  const mentions = event.participants;
  const names    = mentions.map((j) => `+${j.replace(/@.*/, '')}`).join(', ');
  await session.sendText(
    event.chatId,
    i18n.t('command.handlers.promoted', { names, group: event.groupName }),
    { mentions },
  );
}

export async function onDemote(ctx: CommandContext, event: GroupEventCtx): Promise<void> {
  const { session, i18n } = ctx;
  const mentions = event.participants;
  const names    = mentions.map((j) => `+${j.replace(/@.*/, '')}`).join(', ');
  await session.sendText(
    event.chatId,
    i18n.t('command.handlers.demoted', { names, group: event.groupName }),
    { mentions },
  );
}

// Metadados

export const meta = {
  name:          'handlers',
  aliases:       [
    'handlers', 'config', 'cfg', 'settings', 'setup', 'group',
    'configurar', 'configuracao', 'configuração', 'eventos', 'events',
  ],
  description:   'Painel unificado de configuração e eventos de grupo.',
  requiredLevel: 'moderator' as const,
  groupOnly:     true,
  usage:         '!handlers | !handlers <feature> on|off | !handlers prefix / | !handlers help',
  category:      'moderation',
} as const;

export default { handler, meta, onJoin, onLeave, onPromote, onDemote } satisfies CommandModule & {
  onJoin:    typeof onJoin;
  onLeave:   typeof onLeave;
  onPromote: typeof onPromote;
  onDemote:  typeof onDemote;
};
export { handler };
