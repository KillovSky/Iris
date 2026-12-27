// Menu de ajuda interativo e paginado da Íris.
//
// Subcomandos:
//   !ajuda              → categorias disponíveis + comandos mais usados
//   !ajuda <categoria>  → lista comandos da categoria
//   !ajuda <comando>    → detalhes do comando específico
//   !ajuda all          → lista completa (sem descrição, apenas nomes)
//   !ajuda --search X   → busca por nome/descrição
import type { CommandModule, CommandContext, CommandMeta } from '../contracts.js';
import { COMMAND_REGISTRY }                   from '../registry.js';
import { CATEGORY_META, categoryMeta }        from '../category-meta.js';
import { buildDynamicMenu }                   from '../default/index.js';
import { orElse } from '../../../utils/or-else.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, indexer, i18n } = ctx;
  const chatId  = message.chat.id;
  const prefix  = message.prefix ?? '!';

  // Carrega todos os comandos do registry
  const cmdList = Object.entries(COMMAND_REGISTRY).map(([name, entry]) => ({
    name:     name.toLowerCase(),
    aliases:  entry.alias,
    place:    entry.place,
    category: (entry as unknown as Record<string, unknown>)['category'] as string | undefined ?? 'misc',
  }));

  // Busca por texto
  const searchIdx = argl.indexOf('--search') !== -1
    ? argl.indexOf('--search')
    : argl.indexOf('-s') !== -1 ? argl.indexOf('-s') : -1;

  if (searchIdx >= 0) {
    const query = argl[searchIdx + 1]?.toLowerCase() ?? '';
    if (query === "") {
      await session.reply(message, i18n.t('command.ajuda.search_hint'));
      return;
    }
    const found = cmdList.filter((c) =>
      c.name.includes(query) ||
      c.aliases.some((a) => a.includes(query)) ||
      c.category.includes(query),
    );
    if (found.length === 0) {
      await session.reply(message, i18n.t('command.ajuda.no_results', { query }));
      return;
    }
    const lines = found.map((c) =>
      `${categoryMeta(c.category).emoji} \`${prefix}${c.aliases[0] ?? c.name}\``,
    );
    await session.reply(message, i18n.t('command.ajuda.search_results', {
      query, separator: '┄'.repeat(24), list: lines.join('\n'), count: found.length,
    }));
    return;
  }

  // Lista completa
  if (argl[0] === 'all' || argl[0] === 'todos') {
    const groups: Record<string, string[]> = {};
    for (const cmd of cmdList) {
      const cat = cmd.category;
      groups[cat] ??= [];
      groups[cat].push(`${prefix}${cmd.aliases[0] ?? cmd.name}`);
    }
    const lines: string[] = [
      '📚 *TODOS OS COMANDOS*',
      '┄'.repeat(24),
      '',
    ];
    for (const [cat, cmds] of Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))) {
      const meta = categoryMeta(cat);
      lines.push(`${meta.emoji} *${meta.label}*`);
      // Colunas com espaços não alinham na fonte proporcional do WhatsApp;
      // separar por ponto médio mantém a lista legível em qualquer tela.
      lines.push(cmds.join(' · '));
      lines.push('');
    }
    lines.push('┄'.repeat(24));
    lines.push(`✨ _Total: ${String(cmdList.length)} comandos_`);
    await session.sendText(chatId, lines.join('\n'), { quotedMessage: message });
    return;
  }

  // Detalhe de um comando específico
  const query = argl[0]?.toLowerCase();
  if (query != null && query !== 'categorias' && query !== 'cats') {
    const regEntry = COMMAND_REGISTRY[query]
                  ?? Object.values(COMMAND_REGISTRY).find(
                       (e) => (e.alias).includes(query),
                     );
    if (regEntry != null) {
      const catKey  = (regEntry as unknown as Record<string, unknown>)['category'] as string | undefined ?? 'misc';
      const meta    = categoryMeta(catKey);
      const aliases = (regEntry.alias as string[]).map((a) => `\`${prefix}${a}\``).join(', ');
      const primary = regEntry.alias[0] ?? query;

      // Carrega o módulo para exibir a descrição e o uso do próprio comando.
      let description = '';
      let usage        = '';
      let hasHelp       = false;
      // O namespace de i18n é o nome da pasta do comando, não o alias digitado.
      const namespace = /^\.\/([^/]+)\//.exec(regEntry.place)?.[1] ?? primary;
      try {
        const mod  = await indexer.load(primary) as Record<string, unknown>;
        const cMeta = ((mod['meta'] ?? (mod['default'] as Record<string, unknown> | undefined)?.['meta']) ?? {}) as CommandMeta;
        description = orElse(cMeta.description, '');
        usage       = cMeta.usage ?? '';
      } catch { /* módulo não carregou — segue com o card básico mesmo assim */ }
      const helpKey = `command.${namespace}.help`;
      hasHelp = i18n.t(helpKey) !== helpKey;

      await session.reply(message, i18n.t('command.ajuda.command_detail', {
        emoji: meta.emoji, prefix, query, separator: '┄'.repeat(24),
        category: meta.label, aliases,
        description: description !== '' ? description : i18n.t('command.ajuda.no_description'),
        usage_block: usage !== '' ? i18n.t('command.ajuda.usage_line', { usage }) : '',
        help_hint: hasHelp ? i18n.t('command.ajuda.help_hint', { prefix, query }) : '',
      }));
      return;
    }

    // Verifica se é uma categoria
    const matchedCat = Object.keys(CATEGORY_META).find(
      (k) => k === query || CATEGORY_META[k]?.label.toLowerCase().includes(query) === true,
    );
    if (matchedCat != null) {
      const meta = CATEGORY_META[matchedCat]!;
      const cmds = cmdList.filter((c) => c.category === matchedCat);
      // As crases não podem ter espaço colado: o WhatsApp deixa de formatar e
      // mostra as crases literalmente. Por isso nada de `padEnd` dentro delas.
      const lines = cmds.map((c) => {
        const others = c.aliases.slice(1, 4).map((a) => `${prefix}${a}`).join(' · ');
        return `• \`${prefix}${c.aliases[0] ?? c.name}\`${others !== '' ? ` — ${others}` : ''}`;
      });
      await session.reply(message, i18n.t('command.ajuda.category_detail', {
        emoji: meta.emoji, label: meta.label, tagline: meta.tagline,
        separator: '┄'.repeat(24), list: lines.join('\n'), count: cmds.length, prefix,
      }));
      return;
    }

    await session.reply(message, i18n.t('command.ajuda.not_found', { query, prefix }));
    return;
  }

  // Menu principal, com o mesmo renderer do prefixo vazio.
  const botName = ctx.session.botName ?? 'Íris';
  await session.reply(message, buildDynamicMenu(prefix, botName));
}

export const meta = {
  name:        'Ajuda',
  aliases:     ['ajuda','help','menu','comandos','commands','start'],
  description: 'Menu de ajuda com categorias, busca e detalhes de comandos.',
  usage:       '!ajuda | !ajuda <categoria> | !ajuda <cmd> | !ajuda all | !ajuda --search X',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
