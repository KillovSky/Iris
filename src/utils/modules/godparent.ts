// Apadrinhamento (`!shop apadrinhar`).

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export const SKIM_PCT       = 0.05;
export const DURATION_DAYS  = 14;
export const NOVICE_MAX_LEVEL = 5;

export interface GodparentRow {
  padrinho_id: string;
  afilhado_id: string;
  started_at:  number;
  expires_at:  number;
}

export async function initGodparentTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS godparents (
      padrinho_id TEXT    NOT NULL,
      afilhado_id TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      started_at  INTEGER NOT NULL,
      expires_at  INTEGER NOT NULL,
      PRIMARY KEY (afilhado_id, server)
    )
  `).catch(() => void 0);
}

export async function getActiveGodparent(afilhadoId: string, server: string, db: IDatabase): Promise<GodparentRow | undefined> {
  await initGodparentTable(db);
  const now = Math.floor(Date.now() / 1_000);
  return db.queryOne<GodparentRow>(
    `SELECT padrinho_id, afilhado_id, started_at, expires_at FROM godparents
     WHERE afilhado_id = ? AND server = ? AND expires_at > ?`,
    [afilhadoId as QueryParam, server as QueryParam, now as QueryParam],
  ).catch(() => undefined);
}

export async function createGodparentLink(padrinhoId: string, afilhadoId: string, server: string, db: IDatabase): Promise<void> {
  await initGodparentTable(db);
  const now = Math.floor(Date.now() / 1_000);
  await db.execute(
    `INSERT INTO godparents (padrinho_id, afilhado_id, server, started_at, expires_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(afilhado_id, server) DO UPDATE SET padrinho_id = ?, started_at = ?, expires_at = ?`,
    [padrinhoId as QueryParam, afilhadoId as QueryParam, server as QueryParam, now as QueryParam, now + DURATION_DAYS * 86_400 as QueryParam,
     padrinhoId as QueryParam, now as QueryParam, now + DURATION_DAYS * 86_400 as QueryParam],
  );
}

/** Credita o bônus do padrinho, se o `afilhadoId` tiver um padrinho ativo. */
export async function applyGodparentBonus(
  afilhadoId: string, server: string, amountEarned: number, db: IDatabase, creditFn: (userId: string, amount: number) => Promise<void>,
): Promise<void> {
  if (amountEarned <= 0) return;
  const link = await getActiveGodparent(afilhadoId, server, db).catch(() => undefined);
  if (link == null) return;
  const bonus = Math.round(amountEarned * SKIM_PCT);
  if (bonus <= 0) return;
  await creditFn(link.padrinho_id, bonus).catch(() => void 0);
}
