// Sistema de guildas.

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export type GuildType = 'roubo' | 'aposta' | 'geral';

export const GUILD_TYPES: readonly GuildType[] = ['roubo', 'aposta', 'geral'] as const;

export const GUILD_TYPE_LABELS: Record<GuildType, string> = {
  roubo:  '🦹 Roubo — aumenta a chance de sucesso em !roubar',
  aposta: '🎰 Aposta — aumenta os ganhos nos jogos de cassino',
  geral:  '🏳️ Geral — comunidade, sem bônus mecânico',
};

export function isGuildType(v: string): v is GuildType {
  return (GUILD_TYPES as readonly string[]).includes(v);
}

export interface GuildRecord {
  id:         number;
  name:       string;
  type:       GuildType;
  owner_id:   string;
  created_at: number;
}

/** Bônus fixo de chance de roubo (pontos percentuais) para guilda tipo 'roubo'. */
export const GUILD_STEAL_BONUS_PCT = 8;

/** Multiplicador de ganhos em jogos de aposta para guilda tipo 'aposta'. */
export const GUILD_BET_MULTIPLIER = 1.15;

// Qualquer membro pode investir coins na guilda; o bônus vale para todos.

/** Coins necessários pra render, em média, 1pp adicional de bônus (linear até o teto). */
export const GUILD_INVEST_UNIT_PRICE = 2_000;

/** Teto de bônus ADICIONAL (em pontos percentuais / multiplicador) vindo de investimento coletivo. */
export const GUILD_INVEST_CAP_PCT = 15;

export interface GuildBonusRecord {
  guild_id:   number;
  invested:   number;
  bonus_pct:  number;
  updated_at: number;
}

/** Cria a tabela de bônus coletivo de guilda se não existir - idempotente. */
export async function initGuildBonusTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS guild_bonus (
      guild_id   INTEGER NOT NULL PRIMARY KEY,
      invested   INTEGER NOT NULL DEFAULT 0,
      bonus_pct  REAL    NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    )
  `).catch(() => void 0);
}

/** Calcula o bônus (pp) a partir do total investido - cresce até `GUILD_INVEST_CAP_PCT`. */
function bonusFromInvestment(invested: number): number {
  const raw = invested / GUILD_INVEST_UNIT_PRICE;
  return Math.min(GUILD_INVEST_CAP_PCT, Math.round(raw * 10) / 10);
}

/** Lê o registro de bônus coletivo de uma guilda (0 se nunca investiram nada). */
export async function getGuildBonus(guildId: number, db: IDatabase): Promise<GuildBonusRecord> {
  const row = await db.queryOne<GuildBonusRecord>(
    `SELECT * FROM guild_bonus WHERE guild_id = ?`, [guildId as QueryParam],
  ).catch(() => undefined);
  return row ?? { guild_id: guildId, invested: 0, bonus_pct: 0, updated_at: 0 };
}

/** Investe `coins` no fundo coletivo da guilda. */
export async function investInGuild(guildId: number, coins: number, db: IDatabase): Promise<GuildBonusRecord> {
  await initGuildBonusTable(db);
  const current   = await getGuildBonus(guildId, db);
  const invested  = current.invested + Math.max(0, Math.floor(coins));
  const bonusPct  = bonusFromInvestment(invested);
  const now       = Math.floor(Date.now() / 1_000);

  await db.execute(
    `INSERT INTO guild_bonus (guild_id, invested, bonus_pct, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(guild_id) DO UPDATE SET invested = ?, bonus_pct = ?, updated_at = ?`,
    [guildId as QueryParam, invested as QueryParam, bonusPct as QueryParam, now as QueryParam,
     invested as QueryParam, bonusPct as QueryParam, now as QueryParam],
  );
  return { guild_id: guildId, invested, bonus_pct: bonusPct, updated_at: now };
}

/** Cria as tabelas de guildas se não existirem - idempotente, chamar sempre antes de usar. */
export async function initGuildTables(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS guilds (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT    NOT NULL UNIQUE,
      type       TEXT    NOT NULL DEFAULT 'geral',
      owner_id   TEXT    NOT NULL,
      created_at INTEGER NOT NULL
    )
  `).catch(() => void 0);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS guild_members (
      guild_id  INTEGER NOT NULL,
      user_id   TEXT    NOT NULL PRIMARY KEY,
      joined_at INTEGER NOT NULL
    )
  `).catch(() => void 0);
  await initGuildBonusTable(db);
}

/** Retorna a guilda do usuário (via tabela de membros), ou undefined se não estiver em nenhuma. */
export async function getUserGuild(userId: string, db: IDatabase): Promise<GuildRecord | undefined> {
  try {
    return await db.queryOne<GuildRecord>(
      `SELECT g.* FROM guilds g
       INNER JOIN guild_members m ON m.guild_id = g.id
       WHERE m.user_id = ?`,
      [userId as QueryParam],
    );
  } catch { return undefined; }
}

export async function findGuildByName(name: string, db: IDatabase): Promise<GuildRecord | undefined> {
  try {
    return await db.queryOne<GuildRecord>(
      `SELECT * FROM guilds WHERE name = ? COLLATE NOCASE`, [name as QueryParam],
    );
  } catch { return undefined; }
}

export async function countMembers(guildId: number, db: IDatabase): Promise<number> {
  try {
    const row = await db.queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?`, [guildId as QueryParam],
    );
    return row?.n ?? 0;
  } catch { return 0; }
}

/** Bônus em pontos percentuais somado à chance de sucesso, incluindo o investimento coletivo. */
export async function getStealBonus(userId: string, db: IDatabase): Promise<number> {
  const guild = await getUserGuild(userId, db);
  if (guild == null) return 0;
  const base       = guild.type === 'roubo' ? GUILD_STEAL_BONUS_PCT : 0;
  const collective = (await getGuildBonus(guild.id, db)).bonus_pct;
  return base + collective;
}

/**
 * Multiplicador de ganhos (1.0 = sem bônus) para jogos de aposta caso o usuário pertença a uma guilda
 * do tipo 'aposta'.
 */
export async function getBetMultiplier(userId: string, db: IDatabase): Promise<number> {
  const guild = await getUserGuild(userId, db);
  if (guild == null) return 1.0;
  const base       = guild.type === 'aposta' ? GUILD_BET_MULTIPLIER : 1.0;
  const collective = (await getGuildBonus(guild.id, db)).bonus_pct / 100;
  return base + collective;
}
