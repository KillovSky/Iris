// Sistema de casamento para grupos WhatsApp.
//
// Subcomandos:
//   !marry @user       → propõe casamento
//   !accept            → aceita proposta pendente
//   !reject            → rejeita proposta pendente
//   !divorce           → divorcia do cônjuge atual
//   !married           → exibe estado conjugal próprio
//   !married @user     → exibe estado conjugal de outra pessoa
//   !couples           → lista casais do grupo
//   !marry help        → ajuda

import type { CommandModule, CommandContext } from '../contracts.js';
import type { QueryParam }                    from '../../../contracts/database.js';

interface Proposal {
  readonly from:      string;
  readonly to:        string;
  readonly chatId:    string;
  readonly expiresAt: number;
}

const PROPOSALS = new Map<string, Proposal>(); // key = `${chatId}:${to}`
const PROPOSAL_TTL = 5 * 60_000;

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS marriages (
      uid        TEXT NOT NULL PRIMARY KEY,
      spouse_id  TEXT NOT NULL,
      since      INTEGER NOT NULL,
      flowers    INTEGER NOT NULL DEFAULT 0
    )
  `).catch(() => void 0);
}

interface MarriageRow { uid: string; spouse_id: string; since: number; flowers: number }

async function getMarriage(uid: string, ctx: CommandContext): Promise<MarriageRow | null> {
  return (await ctx.sql.general.queryOne<MarriageRow>(
    'SELECT * FROM marriages WHERE uid=?', [uid as QueryParam],
  ).catch(() => undefined)) ?? null;
}

async function createMarriage(uid: string, spouse: string, ctx: CommandContext): Promise<void> {
  const now = Date.now();
  await ctx.sql.general.execute(
    'INSERT OR REPLACE INTO marriages(uid,spouse_id,since,flowers) VALUES(?,?,?,0)',
    [uid as QueryParam, spouse as QueryParam, now as QueryParam],
  ).catch(() => void 0);
  await ctx.sql.general.execute(
    'INSERT OR REPLACE INTO marriages(uid,spouse_id,since,flowers) VALUES(?,?,?,0)',
    [spouse as QueryParam, uid as QueryParam, now as QueryParam],
  ).catch(() => void 0);
}

async function dissolveMarriage(uid: string, ctx: CommandContext): Promise<string | null> {
  const row = await getMarriage(uid, ctx);
  if (row == null) return null;
  await ctx.sql.general.execute('DELETE FROM marriages WHERE uid=?', [uid as QueryParam]).catch(() => void 0);
  await ctx.sql.general.execute('DELETE FROM marriages WHERE uid=?', [row.spouse_id as QueryParam]).catch(() => void 0);
  return row.spouse_id;
}

async function addFlower(uid: string, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    'UPDATE marriages SET flowers = flowers + 1 WHERE uid=?', [uid as QueryParam],
  ).catch(() => void 0);
}

async function getCouplesByGroup(
  chatId: string, ctx: CommandContext,
): Promise<Array<{ uid: string; spouse_id: string; since: number }>> {
  // Busca todos os casamentos de membros do grupo (não temos join direto, usa leveling)
  const rows = await ctx.sql.general.query<{ uid: string; spouse_id: string; since: number }>(
    `SELECT m.uid, m.spouse_id, m.since
     FROM marriages m
     INNER JOIN leveling lv ON lv.user_id = m.uid AND lv.group_id = ?
     WHERE m.uid < m.spouse_id`,
    [chatId as QueryParam],
  ).catch(() => []);
  return rows;
}

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }

function formatSince(ms: number): string {
  const diff  = Date.now() - ms;
  const days  = Math.floor(diff / 86_400_000);
  const hours = Math.floor((diff % 86_400_000) / 3_600_000);
  if (days > 0) return `${days} dia(s) e ${hours}h`;
  return `${hours}h`;
}

async function propose(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId  = message.chat.id;
  const fromJid = message.sender.id;
  const rawMentions = (message.mentions ?? []).filter((j) => j !== fromJid);

  // Fallback: autor da mensagem citada
  const quotedAuthor =
    message.quotedMessage?.sender.id;
  const mentions = rawMentions.length > 0
    ? rawMentions
    : (quotedAuthor != null && quotedAuthor !== fromJid ? [quotedAuthor] : []);

  if (mentions.length === 0) {
    await session.reply(message, i18n.t('command.marry.propose_no_target')); return;
  }

  await initTable(ctx);
  const toJid = mentions[0]!;

  if (toJid === fromJid) {
    await session.reply(message, i18n.t('command.marry.propose_self')); return;
  }

  const fromMarriage = await getMarriage(fromJid, ctx);
  if (fromMarriage != null) {
    await session.reply(message, i18n.t('command.marry.already_married',
      { spouse: shortJid(fromMarriage.spouse_id) }
    )); return;
  }

  const toMarriage = await getMarriage(toJid, ctx);
  if (toMarriage != null) {
    await session.reply(message, i18n.t('command.marry.target_married',
      { user: shortJid(toJid) }
    )); return;
  }

  const key = `${chatId}:${toJid}`;
  PROPOSALS.set(key, { from: fromJid, to: toJid, chatId, expiresAt: Date.now() + PROPOSAL_TTL });

  setTimeout(() => { if (PROPOSALS.get(key)?.from === fromJid) PROPOSALS.delete(key); }, PROPOSAL_TTL);

  await session.reply(message, i18n.t('command.marry.proposed',
    { from: shortJid(fromJid), to: shortJid(toJid) }
  ));
}

async function accept(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const userId = message.sender.id;

  await initTable(ctx);

  const key      = `${chatId}:${userId}`;
  const proposal = PROPOSALS.get(key);
  if (proposal == null || Date.now() > proposal.expiresAt) {
    PROPOSALS.delete(key);
    await session.reply(message, i18n.t('command.marry.no_proposal')); return;
  }

  PROPOSALS.delete(key);
  await createMarriage(proposal.from, proposal.to, ctx);

  await session.reply(message, i18n.t('command.marry.married',
    { a: shortJid(proposal.from), b: shortJid(proposal.to) }
  ));
}

async function reject(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const key      = `${message.chat.id}:${message.sender.id}`;
  const proposal = PROPOSALS.get(key);
  if (proposal == null) { await session.reply(message, i18n.t('command.marry.no_proposal')); return; }
  PROPOSALS.delete(key);
  await session.reply(message, i18n.t('command.marry.rejected',
    { from: shortJid(proposal.from) }
  ));
}

async function divorce(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  await initTable(ctx);
  const spouse = await dissolveMarriage(message.sender.id, ctx);
  if (spouse == null) { await session.reply(message, i18n.t('command.marry.not_married')); return; }
  await session.reply(message, i18n.t('command.marry.divorced',
    { spouse: shortJid(spouse) }
  ));
}

async function showStatus(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  await initTable(ctx);

  const rawMentions = (message.mentions ?? []).filter((j) => j !== message.sender.id);
  const quotedAuthor =
    message.quotedMessage?.sender.id;
  const mentions = rawMentions.length > 0
    ? rawMentions
    : (quotedAuthor != null && quotedAuthor !== message.sender.id ? [quotedAuthor] : []);
  const target   = mentions[0] ?? message.sender.id;

  const row = await getMarriage(target, ctx);
  if (row == null) {
    await session.reply(message, i18n.t('command.marry.status_single',
      { user: shortJid(target) }
    )); return;
  }

  await session.reply(message, i18n.t('command.marry.status',
    {
      user:    shortJid(target),
      spouse:  shortJid(row.spouse_id),
      since:   formatSince(row.since),
      flowers: String(row.flowers),
    }
  ));
}

async function listCouples(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  await initTable(ctx);

  const couples = await getCouplesByGroup(message.chat.id, ctx);
  if (couples.length === 0) {
    await session.reply(message, i18n.t('command.marry.no_couples')); return;
  }

  const lines = couples.map((c, i) =>
    `${i + 1}. 💕 ${shortJid(c.uid)} × ${shortJid(c.spouse_id)} — ${formatSince(c.since)}`
  );

  await session.reply(message, i18n.t('command.marry.couples_list', { list: lines.join('\n') }));
}

async function sendFlower(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  await initTable(ctx);

  const row = await getMarriage(message.sender.id, ctx);
  if (row == null) { await session.reply(message, i18n.t('command.marry.not_married')); return; }

  await addFlower(message.sender.id, ctx);
  await session.reply(message, i18n.t('command.marry.flower_sent',
    { spouse: shortJid(row.spouse_id) }
  ));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const invoked = message.command?.toLowerCase();
  const SUB_WORDS = new Set([
    'accept', 'aceitar', 'sim', 'reject', 'recusar', 'nao',
    'divorce', 'divorcio', 'status', 'married',
    'couples', 'casais', 'flower', 'flor', 'help',
  ]);
  const sub = (invoked != null && SUB_WORDS.has(invoked)) ? invoked : args[0]?.toLowerCase();

  switch (sub) {
    case 'accept':   case 'aceitar': case 'sim': await accept(ctx);       break;
    case 'reject':   case 'recusar': case 'nao': await reject(ctx);       break;
    case 'divorce':  case 'divorcio':            await divorce(ctx);      break;
    case 'status':   case 'married':             await showStatus(ctx);   break;
    case 'couples':  case 'casais':              await listCouples(ctx);  break;
    case 'flower':   case 'flor':                await sendFlower(ctx);   break;
    case '--help':   case 'help':
      await session.reply(message, i18n.t('command.marry.help')); break;
    default:
      await propose(ctx);
  }
}

export const meta = {
  name:          'marry',
  aliases:       ['marry', 'casar', 'casamento', 'divorce', 'divorcio', 'couples', 'casais'],
  description:   'Sistema de casamento: pedidos, aceites, rejeições, flores e lista de casais.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!marry @user | !marry accept | !marry divorce | !couples',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
