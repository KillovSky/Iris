// Broadcast de mensagem do owner para todos os grupos conectados.
//
// Uso (somente owner):
//   !avisar Mensagem aqui     → mostra confirmação (não envia ainda!)
//   !avisar confirmar         → confirma e envia o aviso pendente
//   !avisar cancelar          → cancela o aviso pendente
//   !avisar --preview         → mostra quantos grupos receberiam, sem preparar envio
//   !avisar --delay 3 Msg     → delay de 3s entre envios (padrão: 2s)
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText } from '../../../utils/smart-input.js';
import { orElse } from '../../../utils/or-else.js';

interface PendingBroadcast {
  readonly text:      string;
  readonly delayMs:   number;
  readonly groupIds:  readonly string[];
  readonly expiresAt: number;
}

// Chave = userId do owner que solicitou. Em memória - não sobrevive a restart,
// o que é aceitável e até desejável (nunca dispara um broadcast "esquecido").
const PENDING = new Map<string, PendingBroadcast>();
const CONFIRM_TIMEOUT_MS = 2 * 60_000;

/** Acima deste número de grupos, o aviso de risco de ban fica mais forte. */
const HIGH_RISK_THRESHOLD = 30;

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, perms, sql, logger, i18n } = ctx;
  const userId = message.sender.id;

  if (!perms.isOwner(userId)) {
    await session.reply(message, i18n.t('command.avisar.owner_only'));
    return;
  }

  const sub = (argl[0] ?? '').toLowerCase();

  // Preview (não precisa de confirmação - não envia nada)
  if (sub === '--preview' || sub === '--dry' || sub === 'preview') {
    const groupRow = await sql.general.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM groups WHERE ignore_group = 0 OR ignore_group IS NULL',
    ).catch(() => null);
    await session.reply(message, i18n.t('command.avisar.preview', { count: groupRow?.count ?? '?' }));
    return;
  }

  // Confirmar broadcast pendente
  if (['confirmar', 'confirm', 'sim', 'yes', 'ok'].includes(sub)) {
    const pending = PENDING.get(userId);
    if (pending == null) {
      await session.reply(message, i18n.t('command.avisar.no_pending'));
      return;
    }
    if (Date.now() > pending.expiresAt) {
      PENDING.delete(userId);
      await session.reply(message, i18n.t('command.avisar.expired'));
      return;
    }

    PENDING.delete(userId);
    await executeBroadcast(ctx, pending);
    return;
  }

  // Cancelar broadcast pendente
  if (['cancelar', 'cancel', 'nao', 'não'].includes(sub)) {
    const had = PENDING.delete(userId);
    await session.reply(message, i18n.t(had ? 'command.avisar.cancelled' : 'command.avisar.nothing_to_cancel'));
    return;
  }

  // Parse delay
  let delayMs = 2_000;
  const delayIdx = argl.indexOf('--delay');
  if (delayIdx >= 0 && argl[delayIdx + 1] != null) {
    delayMs = Math.max(500, Math.min(10_000, orElse(parseInt(argl[delayIdx + 1]!, 10) * 1_000, 2_000)));
  }

  const filteredArgs = argl.filter((a, i) =>
    a !== '--delay' && a !== '--preview' && !(i > 0 && argl[i - 1] === '--delay')
  );
  // Suporta usar mensagem citada como texto do aviso
  const { text } = extractText(
    { ...ctx, args: filteredArgs },
    0,
  );

  if (text === "") {
    await session.reply(message, i18n.t('command.avisar.usage'));
    return;
  }

  // Busca grupos e monta a confirmação
  const groups = await sql.general.query<{ id: string }>(
    'SELECT id FROM groups WHERE ignore_group = 0 OR ignore_group IS NULL',
  ).catch(() => [] as { id: string }[]);

  if (groups.length === 0) {
    await session.reply(message, i18n.t('command.avisar.no_groups'));
    return;
  }

  const groupIds = groups.map((g) => g.id);
  const etaMin   = Math.ceil((groupIds.length * delayMs) / 60_000);

  PENDING.set(userId, { text, delayMs, groupIds, expiresAt: Date.now() + CONFIRM_TIMEOUT_MS });
  logger.info('avisar: broadcast preparado, aguardando confirmação', { userId, groups: groupIds.length });

  const riskWarning = groupIds.length >= HIGH_RISK_THRESHOLD
    ? i18n.t('command.avisar.risk_high', { count: groupIds.length })
    : i18n.t('command.avisar.risk_normal');

  await session.reply(message, i18n.t('command.avisar.confirm_prompt', {
    text, count: groupIds.length, delay: delayMs / 1_000, eta: etaMin, risk: riskWarning,
  }));
}

async function executeBroadcast(ctx: CommandContext, pending: PendingBroadcast): Promise<void> {
  const { message, session, logger, i18n } = ctx;
  const { text, delayMs, groupIds } = pending;

  await session.reply(message, i18n.t('command.avisar.starting', {
    count: groupIds.length, delay: delayMs / 1_000,
  }));

  const notice = i18n.t('command.avisar.notice', { text, bot: ctx.session.botName ?? 'Íris' });

  let sent = 0;
  let failed = 0;

  for (const groupId of groupIds) {
    try {
      await session.sendText(groupId, notice, {});
      sent++;
      logger.debug('Broadcast enviado.', { groupId, sent });
    } catch (err) {
      failed++;
      logger.warn('Broadcast falhou para grupo.', { groupId, error: String(err) });
    }
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  }

  await session.reply(message, i18n.t('command.avisar.done', {
    sent, failed, total: groupIds.length,
  }));
}

export const meta = {
  name:        'Avisar',
  aliases:     ['avisar','aviso','broadcast','anuncio','anúncio','announce'],
  description: 'Envia aviso para todos os grupos conectados (somente owner, com confirmação).',
  usage:       '!avisar <mensagem> → confirmar → !avisar confirmar | !avisar --preview | !avisar --delay 3 <msg>',
  requiredLevel: 'moderator' as const,
  category:    'admin',
} as const;

export default { handler, meta } satisfies CommandModule;
