// Trabalhos para ganhar coins sem picareta.
//
//   !trabalhar [categoria]  → trabalha na categoria escolhida (ou mostra menu)
import type { CommandModule, CommandContext } from '../contracts.js';
import { getCooldownReduction } from '../../../utils/modules/effects.js';
import { randomFloat } from '../../../utils/numbers.js';

const SERVER = 'default';
const COOLDOWN_SEC = 60 * 60; // 1h

interface JobDef {
  readonly id:        string;
  readonly emoji:      string;
  readonly name:       string;
  readonly minReward:  number;
  readonly maxReward:  number;
  readonly failChance: number; // 0..1
}

const JOBS: readonly JobDef[] = [
  { id: 'minerador',   emoji: '⛏️', name: 'Minerador',   minReward: 100, maxReward: 250, failChance: 0.10 },
  { id: 'pescador',    emoji: '🎣', name: 'Pescador',    minReward: 80,  maxReward: 200, failChance: 0.15 },
  { id: 'comerciante', emoji: '💼', name: 'Comerciante', minReward: 150, maxReward: 320, failChance: 0.20 },
  { id: 'entregador',  emoji: '🛵', name: 'Entregador',  minReward: 60,  maxReward: 140, failChance: 0.05 },
] as const;

const JOBS_BY_ID = new Map(JOBS.map((j) => [j.id, j]));

interface JobStateRow { last_worked_at: number; }

async function initJobsTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.extras.execute(`
    CREATE TABLE IF NOT EXISTS jobs_state (
      user_id        TEXT    NOT NULL,
      server         TEXT    NOT NULL DEFAULT 'default',
      last_worked_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server)
    )
  `).catch(() => void 0);
}

function formatCooldown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m > 0 ? `${m}min${s}s` : `${s}s`;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n } = ctx;
  const userId = message.sender.id;
  const jobArg = (args[0] ?? '').toLowerCase();

  if (jobArg === '' || jobArg === 'help' || jobArg === '--help' || jobArg === 'ajuda' || jobArg === 'empregos') {
    const lines = JOBS.map((j) =>
      `${j.emoji} *${j.name}* (\`${j.id}\`) — ${j.minReward}-${j.maxReward} coins, ${Math.round(j.failChance * 100)}% de chance de não render nada`
    );
    await session.reply(message, i18n.t('command.trabalhar.menu', { list: lines.join('\n') }));
    return;
  }

  const job = JOBS_BY_ID.get(jobArg);
  if (job == null) {
    await session.reply(message, i18n.t('command.trabalhar.invalid_job', { list: JOBS.map((j) => j.id).join(', ') }));
    return;
  }

  await initJobsTable(ctx);
  const row = await sql.extras.queryOne<JobStateRow>(
    `SELECT last_worked_at FROM jobs_state WHERE user_id = ? AND server = ?`, [userId, SERVER],
  ).catch(() => undefined);

  const now     = Math.floor(Date.now() / 1_000);
  const elapsed = now - (row?.last_worked_at ?? 0);
  const reduction = await getCooldownReduction(userId, SERVER, sql.general);
  const effectiveCooldown = Math.round(COOLDOWN_SEC * (1 - reduction));
  if (elapsed < effectiveCooldown) {
    await session.reply(message, i18n.t('command.trabalhar.cooldown', { remaining: formatCooldown(effectiveCooldown - elapsed) }));
    return;
  }

  await sql.extras.execute(
    `INSERT INTO jobs_state (user_id, server, last_worked_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, server) DO UPDATE SET last_worked_at = ?`,
    [userId, SERVER, now, now],
  );

  const failed = randomFloat() < job.failChance;
  if (failed) {
    await session.reply(message, i18n.t('command.trabalhar.failed', { emoji: job.emoji, name: job.name }));
    return;
  }

  const reward = Math.round(job.minReward + randomFloat() * (job.maxReward - job.minReward));
  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, SERVER, reward);

  await session.reply(message, i18n.t('command.trabalhar.success', {
    emoji: job.emoji, name: job.name, reward: reward.toLocaleString('pt-BR'),
  }));
}

export const meta = {
  name:          'trabalhar',
  aliases:       ['trabalhar', 'trabalho', 'work', 'job', 'emprego'],
  description:   'Trabalhe numa categoria (minerador, pescador, comerciante, entregador) por coins, sem precisar de picareta.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!trabalhar [minerador|pescador|comerciante|entregador]',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
