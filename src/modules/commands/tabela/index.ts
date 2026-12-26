// Formata texto como tabela ASCII ou lista organizada.
//
// Uso:
//   !tabela Nome|Idade|Cidade\nAna|25|SP\nBob|30|RJ  → tabela formatada
//   Responda CSV/lista com !tabela                    → formata automaticamente
//   !tabela -s ,  (texto CSV separado por vírgula)   → especifica separador
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText, parseFlags } from '../../../utils/smart-input.js';

const MAX_ROWS       = 30;   // linhas de dados (excluindo cabeçalho)
const MAX_COLS       = 8;    // colunas por linha
const MAX_CELL_LEN   = 25;   // caracteres por célula
const MAX_LIST_ITEMS = 50;   // itens em modo lista simples
const MAX_OUTPUT     = 2_800; // chars totais da mensagem — acima disso WA trava

type Row = string[];

function detectSeparator(text: string): string {
  const counts = { '|': 0, ',': 0, ';': 0, '\t': 0 };
  for (const c of text) {
    if (c in counts) counts[c as keyof typeof counts]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]![0];
}

function parseRows(text: string, sep: string): Row[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.map((line) => line.split(sep).map((c) => c.trim()));
}

/** Trunca string adicionando reticências se ultrapassar o limite. */
function truncateCell(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/** Aplica todos os limites de segurança nas linhas. */
function sanitizeRows(rows: Row[]): { rows: Row[]; wasTruncated: boolean } {
  let wasTruncated = false;

  if (rows.length > MAX_ROWS + 1) {      // +1 para o cabeçalho
    rows = rows.slice(0, MAX_ROWS + 1);
    wasTruncated = true;
  }

  const sanitized = rows.map((row) => {
    let r = row;
    if (r.length > MAX_COLS) {
      r = r.slice(0, MAX_COLS);
      wasTruncated = true;
    }
    return r.map((cell) => {
      const t = truncateCell(cell, MAX_CELL_LEN);
      if (t !== cell) wasTruncated = true;
      return t;
    });
  });

  return { rows: sanitized, wasTruncated };
}

function maxColWidths(rows: Row[]): number[] {
  if (rows.length === 0) return [];
  const cols = rows[0]!.length;
  return Array.from({ length: cols }, (_, i) =>
    Math.max(...rows.map((r) => (r[i] ?? '').length), 1),
  );
}

function buildTable(rows: Row[]): string {
  if (rows.length === 0) return '';
  const widths  = maxColWidths(rows);
  const sep     = '+-' + widths.map((w) => '-'.repeat(w)).join('-+-') + '-+';
  const rowStr  = (r: Row): string =>
    '| ' + widths.map((w, i) => (r[i] ?? '').padEnd(w)).join(' | ') + ' |';

  const [header, ...body] = rows;
  if (header == null) return '';

  const lines = [sep, rowStr(header), sep, ...body.map(rowStr), sep];
  return '```\n' + lines.join('\n') + '\n```';
}

function buildList(items: string[]): string {
  const safe = items.slice(0, MAX_LIST_ITEMS);
  return safe.map((item, i) => `${i + 1}. ${truncateCell(item, MAX_CELL_LEN * 2)}`).join('\n');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const { options, rest } = parseFlags(ctx.args, ['s', 'sep']);
  const customSep = options.get('s') ?? options.get('sep');

  const { text, origin } = extractText(
    { ...ctx, args: rest },
    0,
  );

  if (text === "") {
    await session.reply(message, i18n.t('command.tabela.usage', {
      max_rows: MAX_ROWS, max_cols: MAX_COLS, max_cell: MAX_CELL_LEN,
    }));
    return;
  }

  const originNote = origin !== 'args' ? ' _(mensagem citada)_' : '';

  const firstSep = customSep ?? detectSeparator(text);
  const rawRows  = parseRows(text, firstSep);

  // Modo lista: cada linha tem apenas 1 coluna
  const isList = rawRows.every((r) => r.length === 1);

  if (isList) {
    const items      = rawRows.map((r) => r[0]!).filter(Boolean);
    const wasCut     = items.length > MAX_LIST_ITEMS;
    const safeItems  = items.slice(0, MAX_LIST_ITEMS);
    const cutNote    = wasCut ? i18n.t('command.tabela.list_truncated', { max: MAX_LIST_ITEMS }) : '';

    const body = i18n.t('command.tabela.list_result', { origin_note: originNote, list: buildList(safeItems), cut_note: cutNote });

    if (body.length > MAX_OUTPUT) {
      await session.reply(message, i18n.t('command.tabela.list_too_big', { max: MAX_LIST_ITEMS }));
      return;
    }

    await session.reply(message, body);
    return;
  }

  // Modo tabela
  const { rows: safeRows, wasTruncated } = sanitizeRows(rawRows);

  const table = buildTable(safeRows);
  if (table === "") {
    await session.reply(message, i18n.t('command.tabela.no_structure'));
    return;
  }

  const truncNote = wasTruncated
    ? i18n.t('command.tabela.data_truncated', { max_rows: MAX_ROWS, max_cols: MAX_COLS, max_cell: MAX_CELL_LEN })
    : '';

  const full = i18n.t('command.tabela.table_result', { origin_note: originNote, table, trunc_note: truncNote });

  // Verificação final de tamanho - proteção contra casos extremos
  if (full.length > MAX_OUTPUT) {
    await session.reply(message, i18n.t('command.tabela.table_too_big', {
      length: full.length, max_rows: MAX_ROWS, max_cols: MAX_COLS,
    }));
    return;
  }

  await session.reply(message, full);
}

export const meta = {
  name:        'Tabela',
  aliases:     ['tabela', 'table', 'csv', 'formatar', 'grid', 'lista'],
  description: `Formata texto CSV/lista como tabela ASCII (máx ${MAX_ROWS}×${MAX_COLS}).`,
  usage:       '!tabela [dados] | !tabela -s ; | responda dados com !tabela',
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;