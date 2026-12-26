// Sistema de votação interativo para grupos WhatsApp.
//
// Subcomandos:
//   !poll create "<título>" [kick|promote|demote|nada] [maxVotos]
//                             → cria nova votação
//   !poll add <opção|@user>   → adiciona candidato (admin ou criador)
//   !poll vote <nº>           → votar em candidato pelo número
//   !poll view                → ver estado atual da urna
//   !poll end                 → encerrar e declarar vencedor (admin)
//   !poll cancel              → cancelar sem resultado (admin)
//   !poll help                → ajuda

import type { CommandModule, CommandContext } from '../contracts.js';
import { groupOnlyReply }                     from '../../../utils/dialogue.js';
import type { QueryParam }                    from '../../../contracts/database.js';

type PollType = 'kick' | 'promote' | 'demote' | 'nada';

interface PollOption {
  label:  string;          // display name
  jid?:   string;          // JID se for pessoa real
  votes:  number;
}

interface Poll {
  readonly chatId:   string;
  readonly title:    string;
  readonly type:     PollType;
  readonly creator:  string;
  readonly maxVotes: number;
  readonly options:  PollOption[];
  readonly voters:   Set<string>;
  readonly startedAt: number;
  /** Encerramento automático por tempo - setado em `create()` quando um prazo é informado. */
  timer?: ReturnType<typeof setTimeout>;
}

/** Cache de admins por grupo - TTL de 2 minutos para evitar getGroupMetadata repetido. */
const ADMIN_CACHE = new Map<string, { jids: string[]; expiresAt: number }>();

async function getCachedAdmins(chatId: string, groups: CommandContext['groups']): Promise<string[]> {
  const cached = ADMIN_CACHE.get(chatId);
  if (cached != null && Date.now() < cached.expiresAt) return cached.jids;
  try {
    const jids = await groups.getAdmins(chatId);
    ADMIN_CACHE.set(chatId, { jids, expiresAt: Date.now() + 120_000 });
    return jids;
  } catch {
    return cached?.jids ?? [];
  }
}

const POLLS = new Map<string, Poll>();

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS poll_history (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id   TEXT    NOT NULL,
      title      TEXT    NOT NULL,
      winner     TEXT,
      poll_type  TEXT    NOT NULL DEFAULT 'nada',
      ended_at   INTEGER NOT NULL
    )
  `).catch(() => void 0);
}

async function saveHistory(poll: Poll, winner: string | null, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    'INSERT INTO poll_history(group_id,title,winner,poll_type,ended_at) VALUES(?,?,?,?,?)',
    [
      poll.chatId    as QueryParam,
      poll.title     as QueryParam,
      (winner ?? '') as QueryParam,
      poll.type      as QueryParam,
      Date.now()     as QueryParam,
    ],
  ).catch(() => void 0);
}

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }

function isAdmin(jid: string, admins: string[]): boolean {
  return admins.some((a) => a === jid || a.startsWith(jid.replace(/@.*/, '')));
}

function buildBoard(poll: Poll): { text: string; mentions: string[] } {
  const total = poll.options.reduce((s, o) => s + o.votes, 0);
  const mentions: string[] = [];
  const lines = poll.options.map((o, i) => {
    const pct = total > 0 ? Math.round((o.votes / total) * 100) : 0;
    const bar = '█'.repeat(Math.floor(pct / 10)) + '░'.repeat(10 - Math.floor(pct / 10));
    const who = o.jid != null ? `@${shortJid(o.jid)}` : o.label;
    if (o.jid != null) mentions.push(o.jid);
    return `[${i + 1}] ${who}\n    ${bar} ${o.votes}v (${pct}%)`;
  });
  const text = [
    `🗳️ *${poll.title.toUpperCase()}*`,
    `👤 Votos: ${total} / ${poll.maxVotes}   🎯 Efeito: ${poll.type.toUpperCase()}`,
    ``,
    ...lines,
    ``,
    `📌 Vote: *!poll vote <nº>*`,
  ].join('\n');
  return { text, mentions };
}

async function create(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const chatId  = message.chat.id;
  const userId  = message.sender.id;

  if (POLLS.has(chatId)) {
    await session.reply(message, i18n.t('command.poll.already_active')); return;
  }

  // Parsing: !poll create "Título da enquete" [tipo] [maxVotos]
  const raw        = args.slice(1).join(' ');
  const titleMatch = raw.match(/^[""](.+?)[""]|^'(.+?)'|^(\S+)/);
  const title      = titleMatch != null ? (titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? '') : '';
  if (title === "") {
    await session.reply(message, i18n.t('command.poll.create_usage')); return;
  }

  const validTypes: PollType[] = ['kick', 'promote', 'demote', 'nada'];
  const typeArg  = args.find((a) => validTypes.includes(a as PollType)) as PollType;
  const maxMatch = args.find((a) => /^\d+$/.test(a) && parseInt(a) > 1);
  const maxVotes = maxMatch != null ? Math.min(parseInt(maxMatch), 1000) : 5;

  // Prazo automático: token tipo "30m" ou "2h", nunca confundido
  // com maxVotos (que é só dígitos, sem sufixo de unidade).
  const durationMatch = args.find((a) => /^\d+[mh]$/i.test(a));
  const durationMs = durationMatch != null
    ? parseInt(durationMatch) * (durationMatch.toLowerCase().endsWith('h') ? 3_600_000 : 60_000)
    : null;

  const poll: Poll = {
    chatId, title, type: typeArg, creator: userId,
    maxVotes, options: [], voters: new Set(), startedAt: Date.now(),
  };
  POLLS.set(chatId, poll);

  if (durationMs != null && durationMs > 0) {
    poll.timer = setTimeout(() => {
      // Ainda é a MESMA enquete (ninguém cancelou/recriou nesse meio-tempo)?
      if (POLLS.get(chatId) === poll) {
        endPoll(ctx, poll).catch((err: unknown) => { ctx.logger.error('poll auto-encerramento por prazo', { err }); });
      }
    }, Math.min(durationMs, 7 * 24 * 60 * 60 * 1000)); // teto de segurança: 7 dias
  }

  await initTable(ctx);
  await session.reply(message,
    i18n.t(durationMs != null ? 'command.poll.created_with_deadline' : 'command.poll.created',
      { title, type: typeArg, max: String(maxVotes), deadline: durationMatch ?? '' })
  );
}

async function addOption(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, groups } = ctx;
  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const poll    = POLLS.get(chatId);

  if (poll == null) { await session.reply(message, i18n.t('command.poll.no_active')); return; }

  // Apenas admin ou criador pode adicionar
  const admins = await getCachedAdmins(chatId, groups);
  if (userId !== poll.creator && !isAdmin(userId, admins)) {
    await session.reply(message, i18n.t('command.poll.not_creator')); return;
  }

  const mentions = (message.mentions ?? []);
  const label    = args.slice(1).join(' ').replace(/@\S+/g, '').trim();

  if (poll.type !== 'nada' && mentions.length > 0) {
    // Modo pessoa real
    for (const jid of mentions) {
      if (!poll.options.some((o) => o.jid === jid)) {
        poll.options.push({ label: shortJid(jid), jid, votes: 0 });
      }
    }
    await session.reply(message, i18n.t('command.poll.option_added_mention'));
  } else if (label !== "") {
    if (!poll.options.some((o) => o.label.toLowerCase() === label.toLowerCase())) {
      poll.options.push({ label, votes: 0 });
    }
    await session.reply(message, i18n.t('command.poll.option_added', { label }));
  } else {
    await session.reply(message, i18n.t('command.poll.add_usage'));
  }
}

async function vote(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const chatId = message.chat.id;
  const userId = message.sender.id;
  const poll   = POLLS.get(chatId);

  if (poll == null) { await session.reply(message, i18n.t('command.poll.no_active')); return; }
  if (poll.voters.has(userId)) {
    await session.reply(message, i18n.t('command.poll.already_voted')); return;
  }
  if (poll.options.length === 0) {
    await session.reply(message, i18n.t('command.poll.no_options')); return;
  }

  const idx = parseInt(args[1] ?? '0', 10) - 1;
  if (isNaN(idx) || idx < 0 || idx >= poll.options.length) {
    await session.reply(message, i18n.t('command.poll.invalid_option', { max: String(poll.options.length) }));
    return;
  }

  poll.voters.add(userId);
  poll.options[idx]!.votes++;

  const winner = poll.options.find((o) => o.votes >= poll.maxVotes);
  if (winner != null) {
    // Auto-encerrar
    await endPoll(ctx, poll, winner);
    return;
  }

  const board = buildBoard(poll);
  await session.replyWithMentions(message,
    `${i18n.t('command.poll.voted', { option: poll.options[idx]!.label })}\n\n${board.text}`,
    board.mentions,
  );
}

async function endPoll(ctx: CommandContext, poll: Poll, winner?: PollOption): Promise<void> {
  const { session, groups, i18n } = ctx;
  const chatId = poll.chatId;

  if (winner == null) {
    winner = poll.options.reduce((a, b) => a.votes >= b.votes ? a : b, poll.options[0] ?? { label: 'N/A', votes: 0 });
  }

  POLLS.delete(chatId);
  if (poll.timer != null) clearTimeout(poll.timer);
  await saveHistory(poll, winner.label ?? null, ctx);

  const board = buildBoard(poll);
  await session.sendWithMentions(chatId,
    i18n.t('command.poll.ended', { board: board.text, winner: winner?.label }),
    board.mentions,
  ).catch(() => void 0);

  // Efeitos automáticos
  if (winner.jid != null) {
    try {
      if (poll.type === 'kick')    await groups.removeParticipant(chatId, winner.jid);
      if (poll.type === 'promote') await groups.promoteParticipant(chatId, winner.jid);
      if (poll.type === 'demote')  await groups.demoteParticipant(chatId, winner.jid);
    } catch (err) {
      ctx.logger.warn('poll: group action failed', { err: String(err) });
    }
  }
}

async function view(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const poll = POLLS.get(message.chat.id);
  if (poll == null) { await session.reply(message, i18n.t('command.poll.no_active')); return; }
  const board = buildBoard(poll);
  await session.replyWithMentions(message, board.text, board.mentions);
}

async function cancel(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, groups } = ctx;
  const chatId = message.chat.id;
  const userId = message.sender.id;
  const poll   = POLLS.get(chatId);
  if (poll == null) { await session.reply(message, i18n.t('command.poll.no_active')); return; }

  const admins = await getCachedAdmins(chatId, groups);
  if (userId !== poll.creator && !isAdmin(userId, admins)) {
    await session.reply(message, i18n.t('command.poll.not_creator')); return;
  }
  POLLS.delete(chatId);
  if (poll.timer != null) clearTimeout(poll.timer);
  await session.reply(message, i18n.t('command.poll.cancelled'));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, await groupOnlyReply(ctx.sql, i18n)); return;
  }

  const sub = args[0]?.toLowerCase();

  // Atalho: !votar 2 → !poll vote 2 (quando invocado via alias "votar")
  const cmdUsed = message.body?.split(' ')[0]?.replace(/^[!/]/, '').toLowerCase() ?? '';
  if ((cmdUsed === 'votar' || cmdUsed === 'voto') && args[0] != null && /^\d+$/.test(args[0])) {
    await vote(ctx);
    return;
  }

  // Atalho: !poll "titulo" → cria diretamente (sem escrever create)
  // Se o primeiro arg começa com aspas ou não é um subcomando conhecido
  const knownSubs = new Set(['create','criar','add','adicionar','vote','votar','view','ver',
                              'end','fin','encerrar','cancel','cancelar','help','--help',
                              'resultado','urna','status']);
  if (sub != null && !knownSubs.has(sub)) {
    // Redireciona para create com os args como título
    await create(ctx);
    return;
  }

  switch (sub) {
    case 'create':  case 'criar':  await create(ctx);    break;
    case 'add':     case 'add':    await addOption(ctx);  break;
    case 'vote':    case 'votar':  await vote(ctx);       break;
    case 'view':    case 'ver':    await view(ctx);       break;
    case 'end':     case 'fin':
    case 'encerrar': {
      const poll = POLLS.get(message.chat.id);
      if (poll == null) { await session.reply(message, i18n.t('command.poll.no_active')); break; }
      await endPoll(ctx, poll);
      break;
    }
    case 'cancel':  case 'cancelar': await cancel(ctx);  break;
    case '--help':  case 'help':
    default:
      await session.reply(message, i18n.t('command.poll.help'));
  }
}

export const meta = {
  name:          'poll',
  aliases:       ['poll', 'votacao', 'eleicao', 'urna', 'enquete'],
  description:   'Sistema de votação interativo com efeitos automáticos (kick/promote/demote).',
  requiredLevel: 'moderator',
  groupOnly:     true,
  usage:         '!poll create "<título>" [kick|promote|demote] [maxVotos]',
  category:      'moderation',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
