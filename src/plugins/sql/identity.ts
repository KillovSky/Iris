// Resolução e fusão de identidade de usuário - LID vs PN vs JID legado.

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export interface MergeTableSpec {
  /** Nome da tabela. */
  readonly table: string;
  /** Coluna que guarda o identificador de usuário (JID/LID/PN) a renomear. */
  readonly column: string;
  /**
   * Outras colunas que, junto com `column`, formam a chave de unicidade da linha (ex.: `group_id`,
   * `server`).
   */
  readonly keyColumns?: readonly string[];
  /** Colunas numéricas somadas quando há conflito (linha destino já existe). */
  readonly sumColumns?: readonly string[];
  /** Colunas numéricas que ficam com o MAIOR valor entre origem/destino. */
  readonly maxColumns?: readonly string[];
  /** Colunas numéricas que ficam com o MENOR valor entre origem/destino (ex.: recorde de tempo). */
  readonly minColumns?: readonly string[];
  /**
   * Colunas de texto: se a linha destino estiver vazia (`''`/`NULL`) e a origem tiver valor, o valor
   * da origem é aproveitado.
   */
  readonly fillTextColumns?: readonly string[];
}

/**
 * Tabelas do banco `general` (`plugins/sql/schema.ts` + módulos de comando que usam `ctx.sql.general`)
 * com coluna de identidade de usuário.
 */
export const GENERAL_MERGE_TABLES: readonly MergeTableSpec[] = Object.freeze([
  // Núcleo - leveling/warns oficiais (schema.ts)
  { table: 'leveling', column: 'user_id', keyColumns: ['group_id', 'server'],
    sumColumns: ['xp', 'messages', 'coins', 'diamond', 'rubi', 'gold', 'iron', 'stone', 'wood'],
    maxColumns: ['level'] },
  { table: 'warns', column: 'user_id', keyColumns: ['group_id', 'server'],
    sumColumns: ['amount'], maxColumns: ['last_time'],
    fillTextColumns: ['reason', 'warned_by'] },
  // Histórico de avisos do modules/commands/manager (um registro por aviso).
  { table: 'warn_history', column: 'uid', keyColumns: [] },
  { table: 'ban_list', column: 'uid', keyColumns: ['group_id'] },
  { table: 'bans', column: 'user_id', keyColumns: ['chat_id'] },
  { table: 'prison', column: 'uid', keyColumns: [], maxColumns: ['until'] },
  { table: 'afk_users', column: 'uid', keyColumns: [], maxColumns: ['since'] },
  { table: 'user_effects', column: 'user_id', keyColumns: ['server', 'kind'], sumColumns: ['value'], maxColumns: ['expires_at'] },
  { table: 'shop_inv', column: 'uid', keyColumns: [] },
  { table: 'user_message_stats', column: 'uid', keyColumns: ['chat_id'], sumColumns: ['msg_count'], maxColumns: ['last_seen'] },

  // Economia / RPG / jogos (modules/commands/*, todos em sql.general)
  { table: 'rpg_characters', column: 'user_id', keyColumns: ['server'], sumColumns: ['xp', 'wins', 'losses'] },
  { table: 'marriages', column: 'uid', keyColumns: [] },
  { table: 'marriages', column: 'spouse_id', keyColumns: [] },
  { table: 'giveaways', column: 'started_by', keyColumns: [] },
  { table: 'giveaways', column: 'winner_uid', keyColumns: [] },
  { table: 'giveaway_participants', column: 'uid', keyColumns: ['giveaway_id'], sumColumns: ['tickets', 'coins_spent'] },
  { table: 'mix_scores', column: 'uid', keyColumns: ['group_id'],
    sumColumns: ['score', 'games_played', 'hints_used'], maxColumns: ['streak', 'best_streak'],
    minColumns: ['fastest_ms'] },
  { table: 'blackjack_scores', column: 'uid', keyColumns: ['group_id'], sumColumns: ['wins', 'losses', 'draws'] },
  { table: 'quiz_scores', column: 'uid', keyColumns: ['group_id'], sumColumns: ['score', 'correct', 'wrong'] },
  { table: 'guild_members', column: 'user_id', keyColumns: [] },
  { table: 'guilds', column: 'owner_id', keyColumns: [] },
  { table: 'season_score', column: 'user_id', keyColumns: ['server', 'season_key'], sumColumns: ['score'], maxColumns: ['claimed'] },
  { table: 'godparents', column: 'afilhado_id', keyColumns: ['server'] },
  { table: 'godparents', column: 'padrinho_id', keyColumns: [] },
  { table: 'daily_missions', column: 'user_id', keyColumns: ['server', 'date'] },
  { table: 'mission_progress', column: 'user_id', keyColumns: ['server', 'date', 'type'], sumColumns: ['count'] },
  { table: 'achievements', column: 'user_id', keyColumns: ['server', 'key'], minColumns: ['unlocked_at'] },
  { table: 'pvp_log', column: 'caster', keyColumns: [] },
  { table: 'pvp_log', column: 'target', keyColumns: [] },
]);

/** Tabelas do banco `extras` (`ctx.sql.extras`). */
export const EXTRAS_MERGE_TABLES: readonly MergeTableSpec[] = Object.freeze([
  { table: 'inventories', column: 'user_id', keyColumns: ['item_id'], sumColumns: ['quantity'] },
  { table: 'mining_sessions', column: 'user_id', keyColumns: ['server'] },
  { table: 'pets', column: 'user_id', keyColumns: ['server'] },
  { table: 'fishing_rods', column: 'user_id', keyColumns: ['server', 'rod'], sumColumns: ['durability'] },
  { table: 'fishing_state', column: 'user_id', keyColumns: ['server'],
    sumColumns: ['total_catches', 'total_earnings'], maxColumns: ['last_cast_at'],
    fillTextColumns: ['best_catch'] },
  { table: 'pickaxe_inventory', column: 'user_id', keyColumns: ['server', 'pickaxe'], sumColumns: ['durability'] },
  { table: 'warehouse', column: 'user_id', keyColumns: ['server'], maxColumns: ['level'] },
  { table: 'farm_plots', column: 'user_id', keyColumns: ['server', 'plot_index'] },
  { table: 'stocks', column: 'user_id', keyColumns: ['server', 'company'], sumColumns: ['qty'] },
  { table: 'market_listings', column: 'seller_id', keyColumns: [] },
  { table: 'loans', column: 'user_id', keyColumns: ['server'] },
  { table: 'jobs_state', column: 'user_id', keyColumns: ['server'], maxColumns: ['last_worked_at'] },
  { table: 'gifts', column: 'from_id', keyColumns: [] },
  { table: 'gifts', column: 'to_id', keyColumns: [] },
  { table: 'farm_fertilizer', column: 'user_id', keyColumns: ['server'], sumColumns: ['amount'] },
]);

const tableColumnCache = new Map<string, Set<string>>();

/** Lê as colunas reais de uma tabela via PRAGMA - cacheado por `db+table`. */
async function getTableColumns(db: IDatabase, table: string, cacheKey: string): Promise<Set<string>> {
  const key = `${cacheKey}::${table}`;
  const cached = tableColumnCache.get(key);
  if (cached != null) return cached;
  let cols = new Set<string>();
  try {
    const rows = await db.query<{ name: string }>(`PRAGMA table_info(${table})`);
    cols = new Set(rows.map((r) => r.name));
  } catch { /* tabela pode não existir ainda — spec é pulada */ }
  tableColumnCache.set(key, cols);
  return cols;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isEmptyText(v: unknown): boolean {
  return v == null || v === '';
}

/** Renomeia `oldId` para `newId` na tabela, mesclando as linhas em conflito. */
async function applyMergeSpec(
  db: IDatabase, spec: MergeTableSpec, oldId: string, newId: string, cacheKey: string,
): Promise<void> {
  if (oldId === newId || oldId === '' || newId === '') return;
  try {
    const cols = await getTableColumns(db, spec.table, cacheKey);
    if (!cols.has(spec.column)) return; // tabela não existe ou schema diverge — pula com segurança

    const keyCols = (spec.keyColumns ?? []).filter((c) => cols.has(c));
    const rows = await db.query(
      `SELECT * FROM ${spec.table} WHERE ${spec.column} = ?`,
      [oldId],
    );
    if (rows.length === 0) return;

    for (const row of rows) {
      const whereParts: string[] = [`${spec.column} = ?`];
      const whereParams: QueryParam[] = [oldId];
      for (const kc of keyCols) {
        whereParts.push(`${kc} = ?`);
        whereParams.push(row[kc] as QueryParam);
      }
      const rowWhere = whereParts.join(' AND ');

      // Existe uma linha destino com o mesmo (newId + demais chaves)?
      const destWhereParts: string[] = [`${spec.column} = ?`];
      const destWhereParams: QueryParam[] = [newId];
      for (const kc of keyCols) {
        destWhereParts.push(`${kc} = ?`);
        destWhereParams.push(row[kc] as QueryParam);
      }
      const dest = await db.queryOne(
        `SELECT * FROM ${spec.table} WHERE ${destWhereParts.join(' AND ')} LIMIT 1`,
        destWhereParams,
      );

      if (dest == null) {
        // Sem conflito - renomeação simples e segura.
        await db.execute(
          `UPDATE ${spec.table} SET ${spec.column} = ? WHERE ${rowWhere}`,
          [newId, ...whereParams],
        );
        continue;
      }

      // Conflito - mescla valores na linha destino e remove a de origem.
      const setParts: string[] = [];
      const setParams: QueryParam[] = [];

      for (const c of spec.sumColumns ?? []) {
        if (!cols.has(c)) continue;
        setParts.push(`${c} = ?`);
        setParams.push(num(dest[c]) + num(row[c]));
      }
      for (const c of spec.maxColumns ?? []) {
        if (!cols.has(c)) continue;
        setParts.push(`${c} = ?`);
        setParams.push(Math.max(num(dest[c]), num(row[c])));
      }
      for (const c of spec.minColumns ?? []) {
        if (!cols.has(c)) continue;
        const destN = dest[c] == null ? undefined : num(dest[c]);
        const rowN  = row[c]  == null ? undefined : num(row[c]);
        const chosen = destN == null ? rowN : (rowN == null ? destN : Math.min(destN, rowN));
        if (chosen != null) { setParts.push(`${c} = ?`); setParams.push(chosen); }
      }
      for (const c of spec.fillTextColumns ?? []) {
        if (!cols.has(c)) continue;
        if (isEmptyText(dest[c]) && !isEmptyText(row[c])) {
          setParts.push(`${c} = ?`);
          setParams.push(row[c] as QueryParam);
        }
      }

      if (setParts.length > 0) {
        await db.execute(
          `UPDATE ${spec.table} SET ${setParts.join(', ')} WHERE ${destWhereParts.join(' AND ')}`,
          [...setParams, ...destWhereParams],
        );
      }
      // Remove a linha órfã de origem (já mesclada, ou "existência apenas"
      // - nesse caso a linha destino, mais recente, prevalece).
      await db.execute(`DELETE FROM ${spec.table} WHERE ${rowWhere}`, whereParams);
    }
  } catch { /* melhor esforço — uma tabela não deve travar as demais */ }
}

/**
 * Executa a fusão de identidade `oldId → newId` em todas as tabelas de um registro
 * (`GENERAL_MERGE_TABLES` ou `EXTRAS_MERGE_TABLES`).
 */
export async function mergeUserAcrossTables(
  db: IDatabase, specs: readonly MergeTableSpec[], oldId: string, newId: string, dbLabel: string,
): Promise<void> {
  if (oldId === newId || oldId === '' || newId === '') return;
  for (const spec of specs) {
    await applyMergeSpec(db, spec, oldId, newId, dbLabel);
  }
}
