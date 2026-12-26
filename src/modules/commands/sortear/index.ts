// Sorteio de membros do grupo ou de itens.
//
//   !sortear                        1 membro do grupo
//   !sortear 3                      3 membros
//   !sortear pizza, sushi, burger   1 item (itens separados por vírgula podem ter várias palavras)
//   !sortear A B C                  1 item (sem vírgula, cada palavra é um item)
//   !sortear @a @b @c               1 dos mencionados
//   !sortear -n 2 A, B, C, D        2 itens diferentes
//   !sortear -ordem A, B, C         ordem aleatória (ranking, fila, ordem de jogo)
//   !sortear -times 2               divide os membros em 2 times (também vale para itens e menções)
//   !sortear -semeu                 tira quem chamou o comando do sorteio de membros
//   (responda a uma mensagem com uma lista separada por vírgula ou linhas)
import type { CommandModule, CommandContext } from '../contracts.js';
import { makeTeams, parseItems, pick, shuffle } from '../../../utils/draw.js';
import { shortJid }    from '../../../utils/jid.js';
import { extractText } from '../../../utils/smart-input.js';

const MAX_PICK  = 20;
const MAX_TEAMS = 10;

interface Options {
  count:     number | null;
  order:     boolean;
  teams:     number | null;
  withoutMe: boolean;
  rest:      string[];
}

function readOptions(args: readonly string[]): Options {
  const out: Options = { count: null, order: false, teams: null, withoutMe: false, rest: [] };
  for (let i = 0; i < args.length; i++) {
    const token = (args[i] ?? '').toLowerCase();
    const next  = parseInt(args[i + 1] ?? '', 10);
    if (['-n', '-qtd', '-quantos'].includes(token) && Number.isFinite(next)) { out.count = next; i++; }
    else if (['-times', '-time', '-equipes', '-teams'].includes(token) && Number.isFinite(next)) { out.teams = next; i++; }
    else if (['-ordem', '-ordenar', '-order', '-fila'].includes(token)) out.order = true;
    else if (['-semeu', '-sem-eu'].includes(token)) out.withoutMe = true;
    else out.rest.push(args[i] ?? '');
  }
  return out;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;
  const chatId = message.chat.id;
  const t = (key: string, vars: Record<string, string | number> = {}): string => i18n.t(`command.sortear.${key}`, vars);

  if (argl.includes('--help') || argl.includes('help')) {
    await session.reply(message, t('usage'));
    return;
  }

  const options = readOptions(ctx.args);
  const sendList = async (text: string, mentions: readonly string[]): Promise<void> => {
    await session.sendText(chatId, text, { mentions: [...mentions], quotedMessage: message });
  };
  const label = (jid: string): string => `@${shortJid(jid)}`;

  // Fonte do sorteio: menções (2 ou mais) > itens digitados ou citados > membros do grupo.
  const mentions = (message.mentions ?? []).filter((jid) => !(options.withoutMe && jid === message.sender.id));
  const typed    = options.rest.filter((a) => !a.startsWith('@')).join(' ');
  let items: string[] = mentions.length >= 2 ? [] : parseItems(typed);

  // Um número sozinho é a quantidade de membros a sortear.
  let legacyCount: number | null = null;
  if (items.length === 1 && /^\d+$/.test(items[0] ?? '')) { legacyCount = Number(items[0]); items = []; }

  if (mentions.length < 2 && items.length < 2) {
    const quoted = extractText({ ...ctx, args: [] }, 0).text;
    if (/[,;|\n]/.test(quoted)) items = parseItems(quoted);
  }

  let pool: string[];
  let kind: 'mentions' | 'items' | 'members';
  if (mentions.length >= 2) { pool = [...mentions]; kind = 'mentions'; }
  else if (items.length >= 2) { pool = items; kind = 'items'; }
  else {
    if (!message.chat.isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
    pool = ctx.chat.members.filter((jid) => !(options.withoutMe && jid === message.sender.id));
    kind = 'members';
    if (pool.length === 0) { await session.reply(message, t('no_members')); return; }
  }

  const show   = (value: string): string => (kind === 'items' ? value : label(value));
  const people = kind === 'items' ? [] : pool;

  // Times
  if (options.teams != null) {
    const teams = Math.min(MAX_TEAMS, Math.max(2, options.teams));
    if (pool.length < teams) { await session.reply(message, t('few_for_teams', { teams, total: pool.length })); return; }
    const lines = makeTeams(pool, teams).map((team, i) => `*${t('team', { n: i + 1 })}*\n${team.map((m) => `• ${show(m)}`).join('\n')}`);
    await sendList(t('result_teams', { teams, total: pool.length, list: lines.join('\n\n') }), people);
    return;
  }

  // Ordem aleatória
  if (options.order) {
    const ordered = shuffle(pool).slice(0, MAX_PICK * 5);
    await sendList(t('result_order', { total: pool.length, list: ordered.map((m, i) => `${String(i + 1)}. ${show(m)}`).join('\n') }), people);
    return;
  }

  const wanted = Math.min(Math.max(1, options.count ?? legacyCount ?? 1), MAX_PICK, pool.length);
  const winners = pick(pool, wanted);

  if (wanted === 1) {
    const winner = winners[0] ?? '';
    if (kind === 'mentions') {
      await sendList(t('result_mentions', { participants: pool.map(label).join(', '), winner: shortJid(winner) }), pool);
    } else if (kind === 'items') {
      await session.reply(message, t('result_items', { options: pool.join(', '), winner }));
    } else {
      await sendList(t('result_one', { total: pool.length, winner: shortJid(winner) }), [winner]);
    }
    return;
  }

  const list = winners.map((w, i) => `${String(i + 1)}. ${show(w)}`).join('\n');
  if (kind === 'items') await session.reply(message, t('result_items_many', { count: wanted, options: pool.join(', '), list }));
  else await sendList(t('result_many', { count: wanted, total: pool.length, list }), winners);
}

export const meta = {
  name:        'Sortear',
  aliases:     ['sortear','sorteia','pick','escolher'],
  description: 'Sorteia membros ou itens, define ordem aleatória e divide em times.',
  usage:       '!sortear [itens, separados, por vírgula] | !sortear 3 | !sortear -n 2 A, B, C | !sortear -ordem A, B | !sortear -times 2',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
