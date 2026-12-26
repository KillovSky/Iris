// Temporadas (`!temporada`).

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export const SEASON_REWARDS: Record<number, number> = { 1: 10_000, 2: 5_000, 3: 2_500 };

export function currentSeasonKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 7); // YYYY-MM
}

export function previousSeasonKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
  return currentSeasonKey(d);
}

/** Quantos dias faltam pro fim do mês civil atual (UTC). */
export function daysRemainingInSeason(date: Date = new Date()): number {
  const nextMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return Math.ceil((nextMonth.getTime() - date.getTime()) / 86_400_000);
}

export async function initSeasonTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS season_score (
      user_id    TEXT    NOT NULL,
      server     TEXT    NOT NULL DEFAULT 'default',
      season_key TEXT    NOT NULL,
      score      INTEGER NOT NULL DEFAULT 0,
      claimed    INTEGER NOT NULL DEFAULT 0 CHECK (claimed IN (0, 1)),
      PRIMARY KEY (user_id, server, season_key)
    )
  `).catch(() => void 0);
}

/** Soma pontos na temporada ATUAL do usuário. */
export async function reportSeasonScore(userId: string, server: string, amount: number, db: IDatabase): Promise<void> {
  if (amount <= 0) return;
  await initSeasonTable(db);
  const key = currentSeasonKey();
  await db.execute(
    `INSERT INTO season_score (user_id, server, season_key, score) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, server, season_key) DO UPDATE SET score = score + ?`,
    [userId as QueryParam, server as QueryParam, key as QueryParam, amount as QueryParam, amount as QueryParam],
  ).catch(() => void 0);
}

export interface SeasonRankRow { user_id: string; score: number; }

export async function getSeasonLeaderboard(server: string, seasonKey: string, db: IDatabase, limit = 10): Promise<SeasonRankRow[]> {
  await initSeasonTable(db);
  return db.query<SeasonRankRow>(
    `SELECT user_id, score FROM season_score WHERE server = ? AND season_key = ? ORDER BY score DESC LIMIT ?`,
    [server as QueryParam, seasonKey as QueryParam, limit as QueryParam],
  ).catch(() => []);
}

/** Posição (1-based) do usuário na temporada informada, ou null se não pontuou. */
export async function getUserRank(userId: string, server: string, seasonKey: string, db: IDatabase): Promise<number | null> {
  await initSeasonTable(db);
  const rows = await db.query<SeasonRankRow>(
    `SELECT user_id, score FROM season_score WHERE server = ? AND season_key = ? ORDER BY score DESC`,
    [server as QueryParam, seasonKey as QueryParam],
  ).catch(() => []);
  const idx = rows.findIndex((r) => r.user_id === userId);
  return idx === -1 ? null : idx + 1;
}

export async function getUserScore(userId: string, server: string, seasonKey: string, db: IDatabase): Promise<number> {
  await initSeasonTable(db);
  const row = await db.queryOne<{ score: number }>(
    `SELECT score FROM season_score WHERE user_id = ? AND server = ? AND season_key = ?`,
    [userId as QueryParam, server as QueryParam, seasonKey as QueryParam],
  ).catch(() => undefined);
  return row?.score ?? 0;
}

export async function isClaimed(userId: string, server: string, seasonKey: string, db: IDatabase): Promise<boolean> {
  await initSeasonTable(db);
  const row = await db.queryOne<{ claimed: number }>(
    `SELECT claimed FROM season_score WHERE user_id = ? AND server = ? AND season_key = ?`,
    [userId as QueryParam, server as QueryParam, seasonKey as QueryParam],
  ).catch(() => undefined);
  return (row?.claimed ?? 0) === 1;
}

export async function markSeasonClaimed(userId: string, server: string, seasonKey: string, db: IDatabase): Promise<void> {
  await db.execute(
    `UPDATE season_score SET claimed = 1 WHERE user_id = ? AND server = ? AND season_key = ?`,
    [userId as QueryParam, server as QueryParam, seasonKey as QueryParam],
  ).catch(() => void 0);
}
