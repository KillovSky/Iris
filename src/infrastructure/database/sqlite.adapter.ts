// Adaptador padrão de banco de dados: SQLite via `better-sqlite3`.

import type {
  IDatabase,
  IDatabaseProvider,
  QueryParam,
  QueryRow,
  WriteResult,
  TransactionCallback,
} from '../../contracts/database.js';

/** Implementação de `IDatabase` sobre `better-sqlite3`. */
/** Minimal shape of a better-sqlite3 Database instance used by this adapter. */
interface BetterSQLiteDb {
  prepare(sql: string): { all(...p: unknown[]): unknown[]; get(...p: unknown[]): unknown; run(...p: unknown[]): { changes: number; lastInsertRowid: number | bigint } };
  exec(sql: string): void;
  pragma(s: string): void;
  close(): void;
  readonly open: boolean;
}

/** Constructor shape of the better-sqlite3 default export. */
interface BetterSQLiteConstructor {
  new (path: string, opts?: { readonly?: boolean; timeout?: number }): BetterSQLiteDb;
}

class SQLiteDatabase implements IDatabase {
  readonly #db: BetterSQLiteDb;
  readonly #path: string;

  constructor(db: BetterSQLiteDb, path: string) {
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
      const result = this.#db.prepare(sql).run(...params);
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
      transaction: async (nestedCb) => nestedCb(txProxy),
      close:       ()               => Promise.resolve(),
    };

    // better-sqlite3 provides a synchronous transaction wrapper; we use
    // manual BEGIN/COMMIT/ROLLBACK so the async callback can await sub-queries.
    try {
      this.#db.exec('BEGIN');
      const result = await callback(txProxy);
      this.#db.exec('COMMIT');
      return result;
    } catch (err) {
      try { this.#db.exec('ROLLBACK'); } catch { /* ignore rollback failure */ }
      throw err;
    }
  }

  close(): Promise<void> {
    try {
      this.#db.close();
    } catch {
      // best-effort - database may already be closed
    }
    return Promise.resolve();
  }

  // Privado

  #wrap(err: unknown, sql: string): Error {
    const msg = err instanceof Error ? err.message : String(err);
    const wrapped = new Error(`SQLite [${this.#path}]: ${msg}\nSQL: ${sql}`);
    wrapped.cause = err;
    return wrapped;
  }
}

/** Opções de criação do provider SQLite. */
export interface SQLiteProviderOptions {
  /** Se `true`, abre o banco em modo somente-leitura. */
  readonly?: boolean;

  /** Se `true`, ativa o modo WAL (Write-Ahead Logging). */
  wal?: boolean;

  /** Timeout em ms para aguardar o banco desbloquear. */
  timeout?: number;
}

/** Provider de banco de dados SQLite. */
export class SQLiteProvider implements IDatabaseProvider {
  readonly #opts: Required<SQLiteProviderOptions>;

  constructor(opts: SQLiteProviderOptions = {}) {
    this.#opts = {
      readonly: opts.readonly ?? false,
      wal:      opts.wal      ?? true,
      timeout:  opts.timeout  ?? 5_000,
    };
  }

  /** Cria uma conexão SQLite com o arquivo especificado. */
  async create(filePath: string): Promise<IDatabase> {
    let BetterSQLite: BetterSQLiteConstructor;
    try {
      BetterSQLite = ((await import('better-sqlite3')) as { default: BetterSQLiteConstructor }).default;
    } catch {
      throw new Error(
        'better-sqlite3 não encontrado. Instale com: npm install better-sqlite3',
      );
    }

    const db = new BetterSQLite(filePath, {
      readonly: this.#opts.readonly,
      timeout:  this.#opts.timeout,
    });

    // WAL mode: melhor performance em leituras concorrentes
    if (this.#opts.wal && !this.#opts.readonly) {
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
    }

    // Foreign keys habilitado por padrão (SQLite desabilita por compatibilidade)
    (db as { pragma: (s: string) => void }).pragma('foreign_keys = ON');

    return new SQLiteDatabase(db, filePath);
  }
}