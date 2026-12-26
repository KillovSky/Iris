// `!ata <texto>` - assistente de reunião.
import type { CommandContext } from '../contracts.js';
import { extractText }         from '../../../utils/smart-input.js';
import { usageTip }            from '../../../utils/smart-input.js';

const ACTION_KEYWORDS   = /\b(vamos|precisamos|ação|acao|tarefa|até|prazo|fica com|responsável|responsavel)\b/i;
const DECISION_KEYWORDS = /\b(decidido|ficou definido|combinado|decidimos|aprovado|ficou acertado)\b/i;

interface Line { readonly speaker: string | null; readonly text: string }

function parseLines(raw: string): Line[] {
  return raw.split('\n').map((l) => l.trim()).filter((l) => l.length > 0).map((line) => {
    const match = /^([^:]{1,40}):\s*(.+)$/.exec(line);
    return match != null ? { speaker: match[1] ?? null, text: match[2] ?? '' } : { speaker: null, text: line };
  });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.ata.help'));
    return;
  }

  const { text } = extractText(ctx, 0);

  if (text.trim() === '' || text.length < 30) {
    await session.reply(message, usageTip(
      '!ata <texto colado>',
      'Cole o histórico no formato "Nome: fala", uma fala por linha (ou responda uma mensagem longa com !ata).',
    ));
    return;
  }

  const lines = parseLines(text);
  const participants = [...new Set(lines.map((l) => l.speaker).filter((s): s is string => s != null))];
  const decisions = lines.filter((l) => DECISION_KEYWORDS.test(l.text));
  const actions   = lines.filter((l) => ACTION_KEYWORDS.test(l.text) && !DECISION_KEYWORDS.test(l.text));

  const fmt = (l: Line): string => l.speaker != null ? `• *${l.speaker}*: ${l.text}` : `• ${l.text}`;

  await session.reply(message, i18n.t('command.ata.result', {
    participants: participants.length > 0 ? participants.join(', ') : '—',
    decisions:    decisions.length > 0 ? decisions.map(fmt).join('\n') : i18n.t('command.ata.none_found'),
    actions:      actions.length > 0 ? actions.map(fmt).join('\n') : i18n.t('command.ata.none_found'),
    lineCount:    String(lines.length),
  }));
}

export const meta = {
  name:          'ata',
  aliases:       ['ata', 'atadereuniao'],
  description:   'Organiza um texto de reunião colado (formato "Nome: fala") em participantes, decisões e ações.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!ata <texto> | responda msg longa com !ata',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
