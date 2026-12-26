// Lembretes com parsing inteligente de tempo - inclui horas e minutos do dia.
//
// Uso simplificado:
//   !lembrete 10m reunião         → em 10 minutos
//   !lembrete 2h ligar pro médico → em 2 horas
//   !lembrete 14:30 almoço        → às 14h30 de hoje (ou amanhã se já passou)
//   !lembrete 1d pagar boleto     → em 1 dia
//   !lembrete lista               → seus lembretes ativos
//   !lembrete cancelar r1         → cancela pelo ID
import { MessageGuard } from '../../../plugins/message-guard/index.js';
import type { CommandModule, CommandContext } from '../contracts.js';
import type { ISession, IncomingMessage } from '../../../plugins/session/contracts.js';
import { extractText } from '../../../utils/smart-input.js';

interface ReminderEntry {
  readonly id:      string;
  readonly chatId:  string;
  readonly userId:  string;
  readonly text:    string;
  readonly dueAt:   number;
  readonly timer:   ReturnType<typeof setTimeout>;
  readonly message: IncomingMessage;
  readonly session: ISession;
}

const reminders = new Map<string, ReminderEntry>();
let idCounter = 0;

function genId(): string { return `r${(++idCounter).toString(36)}`; }

function parseDuration(str: string): number | null {
  // Formato relativo: 30s, 10m, 2h, 1d
  const rel = /^(\d+(?:\.\d+)?)(s|m|h|d)$/i.exec(str.trim());
  if (rel != null) {
    const val  = parseFloat(rel[1] ?? '0');
    const unit = rel[2]!.toLowerCase();
    const mult = unit === 's' ? 1_000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    const ms   = Math.round(val * mult);
    if (ms >= 1_000 && ms <= 7 * 86_400_000) return ms;
  }

  // Formato de hora do dia: 14:30 ou 14h30
  const clock = /^(\d{1,2})[h:](\d{2})$/.exec(str.trim());
  if (clock != null) {
    const h = parseInt(clock[1]!, 10);
    const m = parseInt(clock[2]!, 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      const now    = new Date();
      const target = new Date(now);
      target.setHours(h, m, 0, 0);
      // Se o horário já passou hoje, agenda para amanhã
      if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
      const ms = target.getTime() - now.getTime();
      if (ms >= 1_000 && ms <= 7 * 86_400_000) return ms;
    }
  }

  // Só hora: "14h" → às 14:00
  const hourOnly = /^(\d{1,2})h$/.exec(str.trim());
  if (hourOnly != null) {
    const h = parseInt(hourOnly[1]!, 10);
    if (h >= 0 && h <= 23) {
      const now    = new Date();
      const target = new Date(now);
      target.setHours(h, 0, 0, 0);
      if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
      const ms = target.getTime() - now.getTime();
      if (ms >= 1_000) return ms;
    }
  }

  return null;
}

function formatDuration(ms: number): string {
  if (ms < 60_000)     return `${Math.round(ms / 1_000)}s`;
  if (ms < 3_600_000)  return `${Math.round(ms / 60_000)}min`;
  if (ms < 86_400_000) return `${(ms / 3_600_000).toFixed(1)}h`;
  return `${(ms / 86_400_000).toFixed(1)}d`;
}

function formatAbsTime(dueAt: number): string {
  const d = new Date(dueAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;
  const chatId = message.chat.id;
  const userId = message.sender.id;
  const sub    = argl[0]?.toLowerCase() ?? '';

  // Lista
  if (sub === 'lista' || sub === 'list' || sub === 'ver' || sub === 'meus') {
    const mine = [...reminders.values()].filter((r) => r.userId === userId);
    if (mine.length === 0) {
      await session.reply(message, i18n.t('command.lembrete.no_active'));
      return;
    }
    const lines = mine.map((r) => {
      const left = Math.max(0, r.dueAt - Date.now());
      return `• \`${r.id}\` — "${r.text}" (em ${formatDuration(left)}, às ${formatAbsTime(r.dueAt)})`;
    });
    await session.reply(message, i18n.t('command.lembrete.list_header', { count: String(mine.length), list: lines.join('\n') }));
    return;
  }

  // Cancelar
  if (sub === 'cancelar' || sub === 'cancel' || sub === 'del' || sub === 'apagar') {
    const rid = argl[1] ?? '';
    const r   = reminders.get(rid);
    if (r?.userId !== userId) {
      // Sem ID: lista os do usuário para facilitar a escolha
      const mine = [...reminders.values()].filter((r2) => r2.userId === userId);
      if (mine.length === 0) {
        await session.reply(message, i18n.t('command.lembrete.no_cancel'));
      } else {
        const lines = mine.map((r2) => `• \`${r2.id}\` — "${r2.text}"`).join('\n');
        await session.reply(message, i18n.t('command.lembrete.cancel_pick', { list: lines, first: mine[0]!.id }));
      }
      return;
    }
    clearTimeout(r.timer);
    reminders.delete(rid);
    await session.reply(message, i18n.t('command.lembrete.cancel_ok', { id: rid }));
    return;
  }

  // Criar lembrete
  const timeStr = argl[0] ?? '';
  const ms      = parseDuration(timeStr);

  if (ms == null) {
    await session.reply(message, i18n.t('command.lembrete.help'));
    return;
  }

  // Extrai texto dos args OU da mensagem citada
  const { text, origin } = extractText(ctx, 1);

  if (text === "") {
    await session.reply(message, i18n.t('command.lembrete.text_missing', { time: timeStr }));
    return;
  }

  const quotedNote = origin !== 'args' ? i18n.t('command.lembrete.created_note') : '';
  const id    = genId();
  const dueAt = Date.now() + ms;

  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  const timer = setTimeout(async () => {
    reminders.delete(id);
    MessageGuard.enterCommand(chatId);
    try {
      await session.sendText(chatId,
        i18n.t('command.lembrete.fire', { user: userId.split('@')[0] ?? '', text: text }),
        { mentions: [userId], quotedMessage: message },
      );
    } catch { /* bot pode ter sido desconectado */ } finally { MessageGuard.exitCommand(chatId); }
  }, ms);

  reminders.set(id, { id, chatId, userId, text, dueAt, timer, message, session });

  const atStr = ms >= 3_600_000
    ? `às *${formatAbsTime(dueAt)}*`
    : `em *${formatDuration(ms)}*`;

  await session.reply(message, i18n.t('command.lembrete.created', { note: quotedNote, id, text, when: atStr }));
}

export const meta = {
  name:        'Lembrete',
  aliases:     ['lembrete','lembrar','remind','reminder','alarme','alarm','timer'],
  description: 'Lembretes por tempo ou horário do dia. Suporta 10m, 2h, 14:30, 1d.',
  usage:       '!lembrete <tempo|horário> <texto> | lista | cancelar <id>',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
