// Gerenciamento de aniversários do grupo.
//
// Subcomandos:
//   !aniversario set DD/MM     → registra seu aniversário
//   !aniversario set DD/MM/AAAA → com ano (calcula idade)
//   !aniversario me            → exibe seu aniversário
//   !aniversario @user         → exibe o de outro usuário
//   !aniversario lista         → lista aniversários do grupo (próximos 30 dias)
//   !aniversario del           → remove seu aniversário
//   !aniversario --help        → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid }      from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';

const MONTHS_PT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

interface ParsedDate {
  day: number;
  month: number;
  year?: number;
}

function parseDate(input: string): ParsedDate | null {
  const m = /^(\d{1,2})[/\-.](\\d{1,2})(?:[/\-.](\\d{4}))?$/.exec(input)
         ?? /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}))?$/.exec(input);
  if (m == null) return null;
  const day = Number(m[1]), month = Number(m[2]);
  const year = m[3] !== undefined ? Number(m[3]) : undefined;
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  if (year !== undefined && (year < 1900 || year > new Date().getFullYear())) return null;
  const result: ParsedDate = { day, month };
  if (year !== undefined) result.year = year;
  return result;
}

function daysUntil(day: number, month: number): number {
  const now  = new Date();
  const next = new Date(now.getFullYear(), month - 1, day);
  if (next < now) next.setFullYear(now.getFullYear() + 1);
  return Math.ceil((next.getTime() - now.getTime()) / 86_400_000);
}

function getAge(day: number, month: number, year: number): number {
  const now = new Date();
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < month || (now.getMonth() + 1 === month && now.getDate() < day)) age--;
  return age;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl, sql } = ctx;
  const selfId = message.sender.id;
  const chatId = message.chat.id;

  if (argl.length === 0 || argl.includes('--help')) {
    await session.reply(message, i18n.t('command.aniversario.help'));
    return;
  }

  const sub = argl[0]?.toLowerCase() ?? '';

  // Registrar aniversário
  if (sub === 'set' || sub === 'registrar' || sub === 'add') {
    const dateStr = argl[1];
    if (dateStr == null) {
      await session.reply(message, i18n.t('command.aniversario.set_usage'));
      return;
    }
    const parsed = parseDate(dateStr);
    if (parsed == null) {
      await session.reply(message, i18n.t('command.aniversario.invalid_date', { input: dateStr }));
      return;
    }
    const value = parsed.year !== undefined
      ? `${String(parsed.day).padStart(2,'0')}/${String(parsed.month).padStart(2,'0')}/${parsed.year}`
      : `${String(parsed.day).padStart(2,'0')}/${String(parsed.month).padStart(2,'0')}`;

    // Armazena no campo meta do usuário
    await sql.users.updateMeta(selfId, 'default', { birthday: value });

    const days = daysUntil(parsed.day, parsed.month);
    const msgDay = days === 0 ? i18n.t('command.aniversario.today')
      : days === 1 ? i18n.t('command.aniversario.tomorrow')
      : i18n.t('command.aniversario.days_left', { days });

    await session.reply(message, i18n.t('command.aniversario.registered', { value, msg_day: msgDay }));
    return;
  }

  // Deletar
  if (sub === 'del' || sub === 'deletar' || sub === 'remover') {
    await sql.users.updateMeta(selfId, 'default', { birthday: null });
    await session.reply(message, i18n.t('command.aniversario.deleted'));
    return;
  }

  // Lista dos próximos aniversários do grupo
  if (sub === 'lista' || sub === 'list' || sub === 'proximos') {
    if (!message.chat.isGroup) {
      await session.reply(message, i18n.t('extras.only_groups'));
      return;
    }
    // Busca todos os membros do grupo via members e verifica birthday no meta
    const members = ctx.chat.members;
    const upcoming: { jid: string; day: number; month: number; year?: number; daysLeft: number }[] = [];

    for (const jid of members) {
      const row = await sql.users.findById(jid, 'default').catch(() => undefined);
      if (row == null) continue;
      let meta: Record<string, unknown> = {};
      try { meta = JSON.parse(row.meta) as Record<string, unknown>; } catch { /* skip */ }
      const bday = meta['birthday'] as string | undefined;
      if (bday == null) continue;
      const parsed = parseDate(bday);
      if (parsed == null) continue;
      const dl = daysUntil(parsed.day, parsed.month);
      if (dl <= 30) {
        const entry: { jid: string; day: number; month: number; year?: number; daysLeft: number } =
          { jid, day: parsed.day, month: parsed.month, daysLeft: dl };
        if (parsed.year !== undefined) entry.year = parsed.year;
        upcoming.push(entry);
      }
    }

    if (upcoming.length === 0) {
      await session.reply(message, i18n.t('command.aniversario.list_empty'));
      return;
    }

    upcoming.sort((a, b) => a.daysLeft - b.daysLeft);
    const lines = upcoming.map((u) => {
      const when = u.daysLeft === 0 ? '🎂 Hoje!' : u.daysLeft === 1 ? '🎉 Amanhã!' : `em ${u.daysLeft} dias`;
      const age  = u.year !== undefined ? ` (${getAge(u.day, u.month, u.year)+1} anos)` : '';
      const mon  = MONTHS_PT[u.month - 1] ?? String(u.month);
      return `• @${shortJid(u.jid)} — ${u.day}/${mon}${age} — ${when}`;
    });

    await session.sendText(chatId,
      i18n.t('command.aniversario.upcoming_list', { list: lines.join('\n') }),
      { mentions: upcoming.map((u) => u.jid), quotedMessage: message }
    );
    return;
  }

  // Ver aniversário (próprio ou de mencionado)
  const targetInfo = resolveTarget(ctx);
  const target  = targetInfo.jid;
  const row     = await sql.users.findById(target, 'default');
  let meta: Record<string, unknown> = {};
  try { meta = JSON.parse(row?.meta ?? '{}') as Record<string, unknown>; } catch { /* skip */ }
  const bday = meta['birthday'] as string | undefined;

  if (bday == null) {
    const who = target === selfId ? i18n.t('command.aniversario.who_you') : i18n.t('command.aniversario.who_other', { target: shortJid(target) });
    await session.sendText(chatId,
      i18n.t('command.aniversario.none_registered', { who }),
      { mentions: target !== selfId ? [target] : [], quotedMessage: message }
    );
    return;
  }

  const parsed  = parseDate(bday)!;
  const days    = daysUntil(parsed.day, parsed.month);
  const ageInfo = parsed.year !== undefined ? i18n.t('command.aniversario.age_suffix', { age: getAge(parsed.day, parsed.month, parsed.year) }) : '';
  const when    = days === 0 ? i18n.t('command.aniversario.is_today') : days === 1 ? i18n.t('command.aniversario.is_tomorrow') : i18n.t('command.aniversario.days_left_plain', { days });
  const who     = target === selfId ? i18n.t('command.aniversario.owner_you') : i18n.t('command.aniversario.owner_other', { target: shortJid(target) });

  await session.sendText(chatId,
    i18n.t('command.aniversario.view', { who, age_info: ageInfo, bday, when }),
    { mentions: target !== selfId ? [target] : [], quotedMessage: message }
  );
}

export const meta = {
  name:        'Aniversario',
  aliases:     ['aniversario','aniversário','birthday','bday','niver'],
  description: 'Registre e consulte aniversários do grupo.',
  usage:       '!aniversario set DD/MM | !aniversario lista | !aniversario @user',
  requiredLevel: 'moderator' as const,
  category:    'social',
} as const;

export default { handler, meta } satisfies CommandModule;
