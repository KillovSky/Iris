// Proteções contra abuso dos itens de PvP da loja.

import type { IDatabase, QueryParam } from '../../contracts/database.js';

/** 1x por dia por par de usuários, por padrão. */
export const PVP_COOLDOWN_SEC = 24 * 60 * 60;

export type PvpAttackKind = 'sabotage' | 'curse' | 'pet_battle';

/** Cria a tabela de cooldown PvP se não existir - idempotente. */
export async function initPvpTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS pvp_cooldowns (
      pair_kind TEXT    NOT NULL PRIMARY KEY,
      last_at   INTEGER NOT NULL
    )
  `).catch(() => void 0);
}

/** Chave determinística e simétrica pra um ataque de `caster` sobre `target`. */
function pairKey(caster: string, target: string, kind: PvpAttackKind): string {
  const [a, b] = [caster, target].sort();
  return `${kind}:${a}::${b}`;
}

/** Verifica se `caster` pode atacar `target` com `kind` agora. */
export async function checkPvpCooldown(
  caster: string, target: string, kind: PvpAttackKind, db: IDatabase,
): Promise<{ allowed: true } | { allowed: false; remainingSec: number }> {
  await initPvpTable(db);
  const key = pairKey(caster, target, kind);
  const row = await db.queryOne<{ last_at: number }>(
    `SELECT last_at FROM pvp_cooldowns WHERE pair_kind = ?`, [key as QueryParam],
  ).catch(() => undefined);

  if (row == null) return { allowed: true };

  const now      = Math.floor(Date.now() / 1_000);
  const elapsed  = now - row.last_at;
  if (elapsed >= PVP_COOLDOWN_SEC) return { allowed: true };

  return { allowed: false, remainingSec: PVP_COOLDOWN_SEC - elapsed };
}

/** Marca que `caster` acabou de atacar `target` com `kind` (reinicia o cooldown do par). */
export async function markPvpUsed(caster: string, target: string, kind: PvpAttackKind, db: IDatabase): Promise<void> {
  await initPvpTable(db);
  const key = pairKey(caster, target, kind);
  const now = Math.floor(Date.now() / 1_000);
  await db.execute(
    `INSERT INTO pvp_cooldowns (pair_kind, last_at) VALUES (?, ?)
     ON CONFLICT(pair_kind) DO UPDATE SET last_at = ?`,
    [key as QueryParam, now as QueryParam, now as QueryParam],
  );
}

/** Formata segundos restantes em texto curto (`"3h12min"`, `"45min"`, `"30s"`). */
export function formatRemaining(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h${m}min`;
  if (m > 0) return `${m}min`;
  return `${s}s`;
}

export interface PvpLogEntry {
  caster:     string;
  target:     string;
  kind:       PvpAttackKind;
  created_at: number;
}

/** Cria a tabela de histórico de ataques PvP se não existir - idempotente. */
export async function initPvpLogTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS pvp_log (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      caster     TEXT    NOT NULL,
      target     TEXT    NOT NULL,
      kind       TEXT    NOT NULL,
      created_at INTEGER NOT NULL
    )
  `).catch(() => void 0);
}

/** Registra um ataque PvP no histórico - só pra fins de moderação (`!shop historico`). */
export async function logPvpAction(caster: string, target: string, kind: PvpAttackKind, db: IDatabase): Promise<void> {
  await initPvpLogTable(db);
  await db.execute(
    `INSERT INTO pvp_log (caster, target, kind, created_at) VALUES (?, ?, ?, ?)`,
    [caster as QueryParam, target as QueryParam, kind as QueryParam, Math.floor(Date.now() / 1_000) as QueryParam],
  ).catch(() => void 0);
}

/** Últimas `limit` entradas do histórico, mais recentes primeiro - pra moderação de admins. */
export async function getPvpHistory(db: IDatabase, limit = 15): Promise<PvpLogEntry[]> {
  await initPvpLogTable(db);
  return db.query<PvpLogEntry>(
    `SELECT caster, target, kind, created_at FROM pvp_log ORDER BY created_at DESC LIMIT ?`,
    [limit as QueryParam],
  ).catch(() => []);
}
