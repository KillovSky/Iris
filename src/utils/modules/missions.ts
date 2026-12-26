// Missões diárias (`!missoes`).

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export type MissionType = 'fish_catch' | 'farm_harvest' | 'pet_battle_win' | 'treasure_found' | 'shop_purchase';

export interface MissionDef {
  readonly type:   MissionType;
  readonly emoji:  string;
  readonly label:  string; // template com {{target}}
  readonly minTarget: number;
  readonly maxTarget: number;
  readonly minReward: number;
  readonly maxReward: number;
}

export const MISSION_POOL: readonly MissionDef[] = [
  { type: 'fish_catch',      emoji: '🎣', label: 'Pescar {{target}}× (qualquer resultado)', minTarget: 2, maxTarget: 5,  minReward: 150, maxReward: 350 },
  { type: 'farm_harvest',    emoji: '🌾', label: 'Colher {{target}} canteiro(s)',            minTarget: 1, maxTarget: 3,  minReward: 150, maxReward: 350 },
  { type: 'pet_battle_win',  emoji: '⚔️', label: 'Vencer {{target}} batalha(s) de pet',      minTarget: 1, maxTarget: 2,  minReward: 200, maxReward: 400 },
  { type: 'treasure_found',  emoji: '🗺️', label: 'Achar {{target}} tesouro(s) no grupo',     minTarget: 1, maxTarget: 1,  minReward: 250, maxReward: 400 },
  { type: 'shop_purchase',   emoji: '🛍️', label: 'Comprar {{target}} item(ns) na loja',      minTarget: 1, maxTarget: 3,  minReward: 100, maxReward: 250 },
] as const;

export interface AssignedMission {
  type:    MissionType;
  emoji:   string;
  label:   string;
  target:  number;
  reward:  number;
}

interface DailyMissionsRow { missions_json: string; claimed_json: string; }

function todayKey(): string {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export async function initMissionTables(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS daily_missions (
      user_id       TEXT NOT NULL,
      server        TEXT NOT NULL DEFAULT 'default',
      date          TEXT NOT NULL,
      missions_json TEXT NOT NULL DEFAULT '[]',
      claimed_json  TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (user_id, server, date)
    )
  `).catch(() => void 0);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS mission_progress (
      user_id TEXT    NOT NULL,
      server  TEXT    NOT NULL DEFAULT 'default',
      date    TEXT    NOT NULL,
      type    TEXT    NOT NULL,
      count   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server, date, type)
    )
  `).catch(() => void 0);
}

function rollMissions(): AssignedMission[] {
  const shuffled = [...MISSION_POOL].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 3).map((def) => {
    const target = def.minTarget + Math.floor(Math.random() * (def.maxTarget - def.minTarget + 1));
    const reward = Math.round((def.minReward + Math.random() * (def.maxReward - def.minReward)) / 10) * 10;
    return { type: def.type, emoji: def.emoji, label: def.label.replace('{{target}}', String(target)), target, reward };
  });
}

/**
 * Garante que o usuário tem missões sorteadas pra hoje, e retorna elas (nunca reembaralha se já
 * existirem).
 */
export async function getOrAssignMissions(userId: string, server: string, db: IDatabase): Promise<AssignedMission[]> {
  await initMissionTables(db);
  const date = todayKey();
  const row = await db.queryOne<DailyMissionsRow>(
    `SELECT missions_json, claimed_json FROM daily_missions WHERE user_id = ? AND server = ? AND date = ?`,
    [userId as QueryParam, server as QueryParam, date as QueryParam],
  ).catch(() => undefined);

  if (row != null) {
    try { return JSON.parse(row.missions_json); } catch { /* fall through e resorteia */ }
  }

  const missions = rollMissions();
  await db.execute(
    `INSERT INTO daily_missions (user_id, server, date, missions_json, claimed_json) VALUES (?, ?, ?, ?, '[]')
     ON CONFLICT(user_id, server, date) DO NOTHING`,
    [userId as QueryParam, server as QueryParam, date as QueryParam, JSON.stringify(missions) as QueryParam],
  );
  return missions;
}

export async function getClaimed(userId: string, server: string, db: IDatabase): Promise<MissionType[]> {
  await initMissionTables(db);
  const date = todayKey();
  const row = await db.queryOne<DailyMissionsRow>(
    `SELECT claimed_json FROM daily_missions WHERE user_id = ? AND server = ? AND date = ?`,
    [userId as QueryParam, server as QueryParam, date as QueryParam],
  ).catch(() => undefined);
  if (row == null) return [];
  try { return JSON.parse(row.claimed_json); } catch { return []; }
}

export async function markClaimed(userId: string, server: string, type: MissionType, db: IDatabase): Promise<void> {
  const claimed = new Set(await getClaimed(userId, server, db));
  claimed.add(type);
  await db.execute(
    `UPDATE daily_missions SET claimed_json = ? WHERE user_id = ? AND server = ? AND date = ?`,
    [JSON.stringify([...claimed]) as QueryParam, userId as QueryParam, server as QueryParam, todayKey() as QueryParam],
  );
}

/** Progresso atual (hoje) de um tipo de missão pro usuário. */
export async function getProgress(userId: string, server: string, type: MissionType, db: IDatabase): Promise<number> {
  await initMissionTables(db);
  const row = await db.queryOne<{ count: number }>(
    `SELECT count FROM mission_progress WHERE user_id = ? AND server = ? AND date = ? AND type = ?`,
    [userId as QueryParam, server as QueryParam, todayKey() as QueryParam, type as QueryParam],
  ).catch(() => undefined);
  return row?.count ?? 0;
}

/**
 * Reporta progresso numa missão - chamado a partir de OUTROS sistemas (pesca, fazenda, pets, tesouro,
 * loja) no exato ponto onde a ação já acontece.
 */
export async function reportMissionProgress(userId: string, server: string, type: MissionType, amount: number, db: IDatabase): Promise<void> {
  await initMissionTables(db);
  await db.execute(
    `INSERT INTO mission_progress (user_id, server, date, type, count) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, server, date, type) DO UPDATE SET count = count + ?`,
    [userId as QueryParam, server as QueryParam, todayKey() as QueryParam, type as QueryParam, amount as QueryParam, amount as QueryParam],
  ).catch(() => void 0);
}
