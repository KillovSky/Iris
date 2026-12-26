// `!autopilot` - painel de opt-in das features automáticas da Íris (auto-loteria, alertas,
// sugestão de eventos/jogos, e opcionalmente auto-tradução/transcrição de alto risco).
//
// Subcomandos:
//   !autopilot status                 → mostra o que está ligado neste grupo
//   !autopilot ativar <feature>       → opt-in (admin do grupo)
//   !autopilot desativar <feature>    → opt-out (admin do grupo)

import type { CommandContext } from '../contracts.js';

type FeatureKey = 'autoTranslate' | 'autoTranscribe' | 'autoLottery' | 'alerts' | 'autoEvents';

const FEATURE_ALIASES: Record<string, FeatureKey> = {
  traducao: 'autoTranslate', tradução: 'autoTranslate', translate: 'autoTranslate', autotraducao: 'autoTranslate',
  transcricao: 'autoTranscribe', transcrição: 'autoTranscribe', transcribe: 'autoTranscribe',
  loteria: 'autoLottery', lottery: 'autoLottery', sorteio: 'autoLottery',
  alertas: 'alerts', alerts: 'alerts', alerta: 'alerts',
  eventos: 'autoEvents', events: 'autoEvents', evento: 'autoEvents', diversao: 'autoEvents', diversão: 'autoEvents',
};

const FEATURE_LABEL: Record<FeatureKey, string> = {
  autoTranslate:  'traducao',
  autoTranscribe: 'transcricao',
  autoLottery:    'loteria',
  alerts:         'alertas',
  autoEvents:     'eventos',
};

/** Recursos declarados pelo plugin que ainda não são acionados pelo pipeline de mensagens. */
const NOT_AVAILABLE: ReadonlySet<FeatureKey> = new Set<FeatureKey>(['autoTranslate', 'autoTranscribe']);

function resolveFeature(raw: string | undefined): FeatureKey | null {
  if (raw == null) return null;
  return FEATURE_ALIASES[raw.toLowerCase()] ?? null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, chat } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('permissions.group_only'));
    return;
  }

  const chatId = message.chat.id;
  const sub    = (args[0] ?? 'status').toLowerCase();

  // status - qualquer membro pode consultar
  if (sub === 'status' || sub === '') {
    const meta = await sql.groups.getMeta(chatId);
    const opt  = meta.autopilot ?? {};
    const group = await sql.groups.findById(chatId);

    const lines = (Object.keys(FEATURE_LABEL) as FeatureKey[]).map((f) => {
      const on = opt[f] ?? false;
      const extra = NOT_AVAILABLE.has(f)
        ? ' (indisponível)'
        : f === 'autoLottery' && (group?.leveling ?? 0) !== 1
          ? ' (precisa do leveling ativo: !handlers leveling on)'
          : '';
      return `${on ? '🟢' : '⚪'} ${FEATURE_LABEL[f]}${extra}`;
    });

    await session.reply(message, i18n.t('autopilot.status', { list: lines.join('\n') }));
    return;
  }

  // ativar / desativar - só admin do grupo
  if (sub === 'ativar' || sub === 'desativar' || sub === 'enable' || sub === 'disable') {
    if (!chat.isAdmin) {
      await session.reply(message, i18n.t('permissions.no_access'));
      return;
    }

    const feature = resolveFeature(args[1]);
    if (feature == null) {
      await session.reply(message, i18n.t('autopilot.unknown_feature', {
        list: Object.values(FEATURE_LABEL).join(', '),
      }));
      return;
    }

    const enabled = sub === 'ativar' || sub === 'enable';

    if (enabled && NOT_AVAILABLE.has(feature)) {
      await session.reply(message, i18n.t('autopilot.not_available', { feature: FEATURE_LABEL[feature] }));
      return;
    }

    // Valida o leveling antes de persistir qualquer ativação.
    if (feature === 'autoLottery' && enabled) {
      const group = await sql.groups.findById(chatId);
      if ((group?.leveling ?? 0) !== 1) {
        await session.reply(message, i18n.t('autopilot.lottery_needs_leveling'));
        return;
      }
    }

    // Aviso explícito antes de ligar - reforça que o admin sabe o que está fazendo.
    await sql.groups.upsert(chatId);
    await sql.groups.setMeta(chatId, 'default', {
      autopilot: { [feature]: enabled },
    });

    await session.reply(message, i18n.t(enabled ? 'autopilot.enabled' : 'autopilot.disabled', {
      feature: FEATURE_LABEL[feature],
    }));
    return;
  }

  await session.reply(message, i18n.t('command.autopilot.help'));
}

export const meta = {
  name:          'autopilot',
  aliases:       ['autopilot', 'automatico'],
  description:   'Liga/desliga recursos automáticos da Íris neste grupo (tradução, transcrição, loteria, alertas).',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!autopilot status | ativar <feature> | desativar <feature>',
  category:      'admin',
} as const;

export default { handler, meta };
export { handler };
