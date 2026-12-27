// Torneio mata-mata entre pets.
//
//   !torneio            → abre inscrição (ou mostra status se já tiver uma)
//   !torneio entrar      → entra na disputa (precisa ter um pet)
//   !torneio iniciar      → resolve o bracket inteiro (mín. 2 participantes)
//   !torneio cancelar     → cancela e reembolsa (só quem abriu)
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';
import { getSpecies, computeBattlePower, type PetRecord } from '../../../utils/modules/pets.js';
import { randomFloat } from '../../../utils/numbers.js';

const ENTRY_FEE = 200;
const MAX_PLAYERS = 8;

interface TournamentState {
  chatId:       string;
  openedBy:     string;
  participants: string[];
  prizePool:    number;
}

const TOURNAMENTS = new Map<string, TournamentState>();

async function getPet(ctx: CommandContext, userId: string): Promise<PetRecord | undefined> {
  return ctx.sql.extras.queryOne<PetRecord>(
    `SELECT * FROM pets WHERE user_id = ? AND server = 'default'`, [userId],
  );
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(randomFloat() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

async function handleOpenOrStatus(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, i18n } = ctx;
  const chatId = message.chat.id;
  const existing = TOURNAMENTS.get(chatId);

  if (existing != null) {
    await session.reply(message, i18n.t('command.torneio.status', {
      count: existing.participants.length, max: MAX_PLAYERS,
      list: existing.participants.map((p) => `@${shortJid(p)}`).join(', '),
      prize: existing.prizePool.toLocaleString('pt-BR'),
    }));
    return;
  }

  TOURNAMENTS.set(chatId, { chatId, openedBy: userId, participants: [], prizePool: 0 });
  await session.reply(message, i18n.t('command.torneio.opened', {
    fee: ENTRY_FEE.toLocaleString('pt-BR'), max: MAX_PLAYERS,
  }));
}

async function handleJoin(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const chatId = message.chat.id;
  const t = TOURNAMENTS.get(chatId);

  if (t == null) { await session.reply(message, i18n.t('command.torneio.none_open')); return; }
  if (t.participants.includes(userId)) { await session.reply(message, i18n.t('command.torneio.already_joined')); return; }
  if (t.participants.length >= MAX_PLAYERS) { await session.reply(message, i18n.t('command.torneio.full')); return; }

  const pet = await getPet(ctx, userId);
  if (pet == null) { await session.reply(message, i18n.t('command.torneio.no_pet')); return; }

  const user = await sql.users.upsert(userId);
  if (user.coins < ENTRY_FEE) {
    await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
      cost: ENTRY_FEE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, 'default', -(ENTRY_FEE));
  t.participants.push(userId);
  t.prizePool += ENTRY_FEE;

  await session.reply(message, i18n.t('command.torneio.joined', {
    count: t.participants.length, max: MAX_PLAYERS, prize: t.prizePool.toLocaleString('pt-BR'),
  }));
}

async function handleCancel(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const chatId = message.chat.id;
  const t = TOURNAMENTS.get(chatId);

  if (t?.openedBy !== userId) { await session.reply(message, i18n.t('command.torneio.cannot_cancel')); return; }

  for (const p of t.participants) {
    await sql.users.upsert(p);
    await sql.users.addCoins(p, 'default', ENTRY_FEE);
  }
  TOURNAMENTS.delete(chatId);
  await session.reply(message, i18n.t('command.torneio.cancelled'));
}

async function handleStart(ctx: CommandContext): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const chatId = message.chat.id;
  const t = TOURNAMENTS.get(chatId);

  if (t == null) { await session.reply(message, i18n.t('command.torneio.none_open')); return; }
  if (t.participants.length < 2) { await session.reply(message, i18n.t('command.torneio.not_enough_players')); return; }

  TOURNAMENTS.delete(chatId); // já reserva o "slot" do grupo antes de qualquer await

  let round = shuffle(t.participants);
  const log: string[] = [];
  let roundNum = 1;

  while (round.length > 1) {
    const next: string[] = [];
    log.push(`*Rodada ${roundNum}:*`);

    for (let i = 0; i < round.length; i += 2) {
      const p1 = round[i]!;
      const p2 = round[i + 1];

      if (p2 == null) { // bye — avança sozinho
        next.push(p1);
        log.push(`  @${shortJid(p1)} avança de bye 🎫`);
        continue;
      }

      const [pet1, pet2] = await Promise.all([getPet(ctx, p1), getPet(ctx, p2)]);
      const sp1 = pet1 != null ? getSpecies(pet1.species) : undefined;
      const sp2 = pet2 != null ? getSpecies(pet2.species) : undefined;
      const power1 = pet1 != null && sp1 != null ? computeBattlePower(pet1, sp1) : 0;
      const power2 = pet2 != null && sp2 != null ? computeBattlePower(pet2, sp2) : 0;
      const winner = power1 >= power2 ? p1 : p2;

      next.push(winner);
      log.push(`  @${shortJid(p1)} (${power1.toFixed(1)}) 🆚 @${shortJid(p2)} (${power2.toFixed(1)}) → vence @${shortJid(winner)}`);
    }

    round = next;
    roundNum++;
  }

  const champion = round[0]!;
  await sql.users.upsert(champion);
  await sql.users.addCoins(champion, 'default', t.prizePool);

  await session.sendText(chatId, i18n.t('command.torneio.result', {
    log: log.join('\n'), champion: shortJid(champion), prize: t.prizePool.toLocaleString('pt-BR'),
  }), { mentions: t.participants });
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (!message.chat.isGroup) {
    await session.reply(message, i18n.t('command.torneio.group_only'));
    return;
  }

  if (['entrar', 'join'].includes(sub))     { await handleJoin(ctx, userId); return; }
  if (['iniciar', 'start'].includes(sub))   { await handleStart(ctx); return; }
  if (['cancelar', 'cancel'].includes(sub)) { await handleCancel(ctx, userId); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.torneio.help'));
    return;
  }

  await handleOpenOrStatus(ctx, userId);
}

export const meta = {
  name:          'torneio',
  aliases:       ['torneio', 'tournament', 'campeonato'],
  description:   'Torneio mata-mata entre pets: abra, entre, e resolva o bracket inteiro na hora.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!torneio | entrar | iniciar | cancelar',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
