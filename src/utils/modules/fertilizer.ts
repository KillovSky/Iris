// Adubo (🌱💩) - ponte de interação entre `!pet` e `!fazenda`.

import type { IDatabase, QueryParam } from '../../contracts/database.js';

/** Chance de ganhar adubo a cada `!pet alimentar` bem-sucedido. */
export const FERTILIZER_FEED_CHANCE = 0.5;
/** Quantidade mínima/máxima de adubo ganho quando a chance acima acerta. */
export const FERTILIZER_FEED_MIN = 1;
export const FERTILIZER_FEED_MAX = 2;

export async function initFertilizerTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS farm_fertilizer (
      user_id TEXT    NOT NULL,
      server  TEXT    NOT NULL DEFAULT 'default',
      amount  INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server)
    )
  `).catch(() => void 0);
}

/** Lê o estoque de adubo do usuário (0 se nunca teve nenhum). */
export async function getFertilizer(userId: string, server: string, db: IDatabase): Promise<number> {
  await initFertilizerTable(db);
  const row = await db.queryOne<{ amount: number }>(
    `SELECT amount FROM farm_fertilizer WHERE user_id=? AND server=?`,
    [userId as QueryParam, server as QueryParam],
  ).catch(() => undefined);
  return row?.amount ?? 0;
}

/** Credita (ou debita, com delta negativo) adubo - nunca deixa o saldo ficar negativo. */
export async function addFertilizer(userId: string, server: string, delta: number, db: IDatabase): Promise<number> {
  await initFertilizerTable(db);
  await db.execute(
    `INSERT INTO farm_fertilizer(user_id,server,amount) VALUES(?,?,MAX(0,?))
     ON CONFLICT(user_id,server) DO UPDATE SET amount = MAX(0, amount + ?)`,
    [userId as QueryParam, server as QueryParam, delta as QueryParam, delta as QueryParam],
  ).catch(() => void 0);
  return getFertilizer(userId, server, db);
}

/** Consome 1 adubo de forma atômica, sem deixar o saldo negativo. */
export async function consumeFertilizer(userId: string, server: string, db: IDatabase): Promise<boolean> {
  await initFertilizerTable(db);
  const result = await db.execute(
    `UPDATE farm_fertilizer SET amount = amount - 1 WHERE user_id=? AND server=? AND amount >= 1`,
    [userId as QueryParam, server as QueryParam],
  ).catch(() => null);
  return result != null && result.affectedRows > 0;
}

/** Chamado depois de um `!pet alimentar` bem-sucedido. */
export async function maybeProduceFertilizer(userId: string, server: string, db: IDatabase): Promise<number> {
  if (Math.random() >= FERTILIZER_FEED_CHANCE) return 0;
  const amount = FERTILIZER_FEED_MIN + Math.floor(Math.random() * (FERTILIZER_FEED_MAX - FERTILIZER_FEED_MIN + 1));
  await addFertilizer(userId, server, amount, db);
  return amount;
}
