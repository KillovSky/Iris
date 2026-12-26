// Loteria coletiva (`!shop bilhete`).

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export const LOTTERY_TICKET_PRICE   = 200;
/** Pote mínimo (em coins) pra disparar sorteio automático a cada compra. */
export const LOTTERY_MIN_POT_TO_DRAW = 20_000;
/** Cooldown mínimo entre sorteios manuais (`!shop bilhete sortear`) por grupo. */
export const LOTTERY_DRAW_COOLDOWN_SEC = 6 * 60 * 60;

export interface LotteryPool {
  chat_id:      string;
  pot:          number;
  tickets:      string[]; // 1 entrada por bilhete comprado (pode repetir userId)
  last_draw_at: number;
}

interface LotteryRow { chat_id: string; pot: number; tickets_json: string; last_draw_at: number; }

/** Cria a tabela de pote de loteria se não existir - idempotente. */
export async function initLotteryTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS lottery_pool (
      chat_id      TEXT    NOT NULL PRIMARY KEY,
      pot          INTEGER NOT NULL DEFAULT 0,
      tickets_json TEXT    NOT NULL DEFAULT '[]',
      last_draw_at INTEGER NOT NULL DEFAULT 0
    )
  `).catch(() => void 0);
}

function rowToPool(row: LotteryRow | undefined, chatId: string): LotteryPool {
  if (row == null) return { chat_id: chatId, pot: 0, tickets: [], last_draw_at: 0 };
  let tickets: string[] = [];
  try { tickets = JSON.parse(row.tickets_json); } catch { tickets = []; }
  return { chat_id: chatId, pot: row.pot, tickets, last_draw_at: row.last_draw_at };
}

/** Lê o pote atual de um grupo (vazio se ninguém comprou bilhete ainda). */
export async function getPool(chatId: string, db: IDatabase): Promise<LotteryPool> {
  await initLotteryTable(db);
  const row = await db.queryOne<LotteryRow>(
    `SELECT * FROM lottery_pool WHERE chat_id = ?`, [chatId as QueryParam],
  ).catch(() => undefined);
  return rowToPool(row, chatId);
}

async function savePool(pool: LotteryPool, db: IDatabase): Promise<void> {
  await db.execute(
    `INSERT INTO lottery_pool (chat_id, pot, tickets_json, last_draw_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(chat_id) DO UPDATE SET pot = ?, tickets_json = ?, last_draw_at = ?`,
    [pool.chat_id as QueryParam, pool.pot as QueryParam, JSON.stringify(pool.tickets) as QueryParam, pool.last_draw_at as QueryParam,
     pool.pot as QueryParam, JSON.stringify(pool.tickets) as QueryParam, pool.last_draw_at as QueryParam],
  );
}

/** Compra `qty` bilhete(s) pro pote do grupo. */
export async function buyTicket(chatId: string, userId: string, qty: number, db: IDatabase): Promise<LotteryPool> {
  const pool = await getPool(chatId, db);
  const n    = Math.max(1, Math.floor(qty));
  pool.pot += n * LOTTERY_TICKET_PRICE;
  for (let i = 0; i < n; i++) pool.tickets.push(userId);
  await savePool(pool, db);
  return pool;
}

/** Soma coins ao pote sem gerar bilhete (imposto do `!eco pagar`). */
export async function addToPot(chatId: string, amount: number, db: IDatabase): Promise<LotteryPool> {
  const pool = await getPool(chatId, db);
  pool.pot += Math.max(0, Math.floor(amount));
  await savePool(pool, db);
  return pool;
}

/** `true` se o pote já pode ser sorteado agora mesmo (automático). */
export function isDrawReady(pool: LotteryPool): boolean {
  return pool.tickets.length > 0 && pool.pot >= LOTTERY_MIN_POT_TO_DRAW;
}

/** `true` se um sorteio manual é permitido (tem bilhete e passou o cooldown desde o último sorteio). */
export function canManualDraw(pool: LotteryPool): boolean {
  if (pool.tickets.length === 0) return false;
  const now = Math.floor(Date.now() / 1_000);
  return now - pool.last_draw_at >= LOTTERY_DRAW_COOLDOWN_SEC;
}

/**
 * Sorteia um vencedor entre os bilhetes comprados, zera o pote do grupo e retorna `{ winner, amount
 * }`.
 */
export async function drawWinner(chatId: string, db: IDatabase): Promise<{ winner: string; amount: number } | null> {
  const pool = await getPool(chatId, db);
  if (pool.tickets.length === 0) return null;

  const winner = pool.tickets[Math.floor(Math.random() * pool.tickets.length)]!;
  const amount = pool.pot;

  await savePool({ chat_id: chatId, pot: 0, tickets: [], last_draw_at: Math.floor(Date.now() / 1_000) }, db);
  return { winner, amount };
}
