// Adaptador SQLite usando o módulo nativo `node:sqlite` (Node.js >= 22.13).

import type {
  IDatabase,
  IDatabaseProvider,
  QueryParam,
  QueryRow,
  WriteResult,
  TransactionCallback,
} from '../../contracts/database.js';

/** Minimal shape of a node:sqlite DatabaseSync instance used by this adapter. */
interface NodeSQLiteDb {
  prepare(sql: string): { all(...params: unknown[]): unknown[]; get(...params: unknown[]): unknown; run(...params: unknown[]): { changes: number } };
  exec(sql: string): void;
  close(): void;
}

/** Constructor shape returned by the experimental node:sqlite module. */
interface NodeSQLiteConstructor {
  new (path: string): NodeSQLiteDb;
}

class NodeSQLiteDatabase implements IDatabase {
  readonly #db:   NodeSQLiteDb;
  readonly #path: string;

  constructor(db: NodeSQLiteDb, path: string) {
    this.#db   = db;
    this.#path = path;
  }

  query<T extends object = QueryRow>(
    sql: string,
    params: QueryParam[] = [],
  ): Promise<T[]> {
    try {
      return Promise.resolve(this.#db.prepare(sql).all(...params) as T[]);
    } catch (err) {
      return Promise.reject(this.#wrap(err, sql));
    }
  }

  queryOne<T extends object = QueryRow>(
    sql: string,
    params: QueryParam[] = [],
  ): Promise<T | undefined> {
    try {
      return Promise.resolve(this.#db.prepare(sql).get(...params) as T | undefined);
    } catch (err) {
      return Promise.reject(this.#wrap(err, sql));
    }
  }

  execute(sql: string, params: QueryParam[] = []): Promise<WriteResult> {
    try {
      const result = this.#db.prepare(sql).run(...params) as unknown as { changes: number; lastInsertRowid?: number | bigint };
      return Promise.resolve({
        affectedRows: result.changes,
        lastInsertId: result.lastInsertRowid as number | bigint,
      });
    } catch (err) {
      return Promise.reject(this.#wrap(err, sql));
    }
  }

  async transaction<T>(callback: TransactionCallback<T>): Promise<T> {
    const txProxy: IDatabase = {
      query:       (sql, params = []) => this.query(sql, params),
      queryOne:    (sql, params = []) => this.queryOne(sql, params),
      execute:     (sql, params = []) => this.execute(sql, params),
      transaction: async (cb)         => cb(txProxy),
      close:       ()           => Promise.resolve(),
    };

    this.#db.exec('BEGIN');
    try {
      const result = await callback(txProxy);
      this.#db.exec('COMMIT');
      return result;
    } catch (err) {
      try { this.#db.exec('ROLLBACK'); } catch { /* ignore double-fault */ }
      throw err;
    }
  }

  close(): Promise<void> {
    try { this.#db.close(); } catch { /* ignore */ }
    return Promise.resolve();
  }

  #wrap(err: unknown, sql: string): Error {
    const msg     = err instanceof Error ? err.message : String(err);
    const wrapped = new Error(`NodeSQLite [${this.#path}]: ${msg}\nSQL: ${sql}`);
    wrapped.cause = err;
    return wrapped;
  }
}

/** Opções de criação do provider SQLite nativo. */
export interface NodeSQLiteProviderOptions {
  /** Ativa WAL (Write-Ahead Logging). */
  readonly wal?: boolean;
  /** Habilita foreign_keys. */
  readonly foreignKeys?: boolean;
}

/** Provider SQLite usando `node:sqlite` (built-in, Node >= 22.13). */
export class NodeSQLiteProvider implements IDatabaseProvider {
  readonly #opts: Required<NodeSQLiteProviderOptions>;

  constructor(opts: NodeSQLiteProviderOptions = {}) {
    this.#opts = {
      wal:         opts.wal         ?? true,
      foreignKeys: opts.foreignKeys ?? true,
    };
  }

  async create(filePath: string): Promise<IDatabase> {
    let DatabaseConstructor: NodeSQLiteConstructor | undefined;
    try {
      // node:sqlite está disponível como experimental sem flag desde o Node 22.13
      const mod = await import('node:sqlite') as { DatabaseSync?: NodeSQLiteConstructor; default?: { DatabaseSync?: NodeSQLiteConstructor } };
      DatabaseConstructor = mod.DatabaseSync ?? mod.default?.DatabaseSync;
    } catch {
      throw new Error(
        'node:sqlite não disponível. Requer Node.js >= 22.13. ' +
        'Para versões antigas, use SQLiteProvider (better-sqlite3).',
      );
    }

    if (DatabaseConstructor == null) {
      throw new Error('node:sqlite: DatabaseSync não encontrado no módulo.');
    }

    const db = new DatabaseConstructor(filePath);

    if (this.#opts.wal) {
      db.exec('PRAGMA journal_mode = WAL');
      db.exec('PRAGMA synchronous = NORMAL');
    }

    if (this.#opts.foreignKeys) {
      db.exec('PRAGMA foreign_keys = ON');
    }

    return new NodeSQLiteDatabase(db, filePath);
  }
}
