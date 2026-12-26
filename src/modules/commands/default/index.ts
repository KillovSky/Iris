// Comando padrão (fallback) - menu dinâmico e sugestão fuzzy de comandos.

import type { CommandModule, CommandContext } from '../contracts.js';
import { COMMAND_REGISTRY }                   from '../registry.js';
import { CATEGORY_META, CATEGORY_ORDER, categoryMeta } from '../category-meta.js';

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const row  = dp[i]!;
      const prev = dp[i - 1]!;
      row[j] =
        a[i - 1] === b[j - 1]
          ? (prev[j - 1] ?? 0)
          : 1 + Math.min(prev[j - 1] ?? 0, prev[j] ?? 0, row[j - 1] ?? 0);
    }
  }
  return dp[m]?.[n] ?? Math.max(m, n);
}

/** Retorna o alias mais próximo do input, ou null se muito distante. */
function findClosest(input: string, candidates: string[], maxDist = 3): string | null {
  let best: string | null = null;
  let bestDist            = Infinity;
  for (const c of candidates) {
    const d = editDistance(input, c);
    if (d < bestDist) { bestDist = d; best = c; }
  }
  return bestDist <= maxDist ? best : null;
}

/** Todas as aliases conhecidas (para sugestão fuzzy). */
function allKnownAliases(): string[] {
  return Object.values(COMMAND_REGISTRY).flatMap((e) => [...e.alias]);
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 6)  return 'Boa madrugada';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function buildDynamicMenu(prefix: string, botName: string): string {
  // Agrupa comandos por categoria, contando entradas + coletando 1-2 exemplos
  const byCategory: Record<string, { count: number; examples: string[] }> = {};
  for (const entry of Object.values(COMMAND_REGISTRY)) {
    const cat  = entry.category ?? 'misc';
    const name = entry.alias[0] ?? 'cmd';
    const slot = (byCategory[cat] ??= { count: 0, examples: [] });
    slot.count++;
    if (slot.examples.length < 2) slot.examples.push(name);
  }

  let totalCmds = 0;
  const lines: string[] = [
    `🌸 *${greeting()}! Eu sou a ${botName}.*`,
    `_Aqui está tudo que eu sei fazer, organizado por categoria._`,
    '',
    '┏━━━━━━━━━━━━━━━━━━━━┓',
    '┃   📖 *MENU DE COMANDOS*',
    '┗━━━━━━━━━━━━━━━━━━━━┛',
    '',
  ];

  for (const cat of CATEGORY_ORDER) {
    const data = byCategory[cat];
    if (data == null || data.count === 0) continue;
    totalCmds += data.count;

    const meta     = CATEGORY_META[cat]!;
    const examples = data.examples.map((c) => `${prefix}${c}`).join(', ');

    lines.push(`${meta.emoji} *${meta.label}*  _(${String(data.count)})_`);
    lines.push(`   ${meta.tagline}`);
    lines.push(`   ↳ ex: ${examples}  —  ver tudo: *${prefix}ajuda ${cat}*`);
    lines.push('');
  }

  // Categorias fora da ordem canônica (defensivo - não deveria acontecer,
  // mas garante que nada some silenciosamente se um comando novo usar uma
  // categoria ainda não cadastrada em category-meta.ts)
  for (const [cat, data] of Object.entries(byCategory)) {
    if (CATEGORY_ORDER.includes(cat)) continue;
    totalCmds += data.count;
    const meta = categoryMeta(cat);
    lines.push(`${meta.emoji} *${meta.label}*  _(${String(data.count)})_`);
    lines.push(`   ↳ ver tudo: *${prefix}ajuda ${cat}*`);
    lines.push('');
  }

  lines.push('┄'.repeat(24));
  lines.push(`🔍 *${prefix}ajuda <comando>* — detalhes de um comando`);
  lines.push(`📚 *${prefix}ajuda all* — lista completa, sem enrolação`);
  lines.push(`🔎 *${prefix}ajuda --search <termo>* — buscar por nome`);
  lines.push('┄'.repeat(24));
  lines.push(`✨ *${String(totalCmds)}* comandos em *${String(Object.keys(byCategory).length)}* categorias  •  prefixo: \`${prefix}\``);

  return lines.join('\n');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, args } = ctx;
  const prefix = message.prefix ?? '!';
  const typed  = args[0]?.toLowerCase();

  if (typed != null && typed !== 'help' && typed !== 'ajuda' && typed !== 'menu') {
    // Sugestão fuzzy contra o registry completo
    const all        = allKnownAliases();
    const suggestion = findClosest(typed, all);

    if (suggestion != null) {
      await session.reply(message, i18n.t('command.default.suggestion', { typed, suggestion, prefix }));
    } else {
      await session.reply(message, i18n.t('command.default.not_found', { typed, prefix }));
    }
    return;
  }

  // Exibe menu dinâmico
  const botName = session.botName ?? 'Íris';
  await session.reply(message, buildDynamicMenu(prefix, botName));
}

export const meta = {
  name:          'default',
  aliases:       ['default'],
  description:   'Exibe menu de comandos e sugere comandos próximos.',
  requiredLevel: 'user' as const,
  usage:         '!menu | !help [comando]',
  category:      'system',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
