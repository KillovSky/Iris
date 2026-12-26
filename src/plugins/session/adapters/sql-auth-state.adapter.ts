// Auth state do Baileys persistido em SQLite - substitui o `useMultiFileAuthState` de produção com
// consumo de IO mínimo.

import { loadBaileys } from './load-baileys.js';

/** Opaque type for Baileys credentials and key blobs (serialised JSON). */
type BaileysBlob = Record<string, unknown>;

/** Estrutura mínima do AuthenticationState do Baileys. */
export interface BaileysAuthState {
  creds: BaileysBlob;
  keys: {
    get(type: string, ids: string[]): Promise<{ [id: string]: BaileysBlob }>;
    set(data: { [category: string]: { [id: string]: BaileysBlob } | undefined }): Promise<void>;
    /** Remove todas as chaves Signal da sessão, preservando as credenciais. */
    clear?(): Promise<void>;
    /** Enumera `[id, valor]` de um tipo de chave (usado por `migrateAuthState`). */
    list?(type: string): AsyncIterable<readonly [string, BaileysBlob]>;
    /** Enumera apenas os ids de um tipo de chave, sem ler os valores. */
    listIds?(type: string): AsyncIterable<string>;
  };
}

export interface BaileysAuthResult {
  state:     BaileysAuthState;
  saveCreds: () => Promise<void>;
}

/** Serializa valor para armazenamento (trata Buffer/Uint8Array). */
function serialize(value: unknown): string {
  return JSON.stringify(value, (_key, val: unknown) => {
    if (val instanceof Buffer || val instanceof Uint8Array) {
      return { type: 'Buffer', data: Array.from(val) };
    }
    return val;
  });
}

/** Desserializa valor do banco (restaura Buffer/Uint8Array). */
function deserialize(raw: string): unknown {
  return JSON.parse(raw, (_key, val: unknown) => {
    if (
      val != null &&
      typeof val === 'object' &&
      (val as Record<string, unknown>)['type'] === 'Buffer' &&
      Array.isArray((val as Record<string, unknown>)['data'])
    ) {
      return Buffer.from((val as Record<string, unknown>)['data'] as number[]);
    }
    return val;
  });
}

/** Linha crua de `baileys_auth`. */
interface KeyRow {
  key:   string;
  value: string;
}

/** Quantas linhas cada consulta de enumeração traz por vez. */
const LIST_PAGE_SIZE = 500;

/** Tipos cujo nome é prefixo do nome de outro tipo. */
const PREFIX_COLLISIONS: Readonly<Record<string, readonly string[]>> = {
  'sender-key': ['sender-key-memory'],
};

function belongsToType(key: string, type: string): boolean {
  if (!key.startsWith(`${type}-`)) return false;
  return !(PREFIX_COLLISIONS[type] ?? []).some((longer) => key.startsWith(`${longer}-`));
}

/**
 * Percorre as linhas de um tipo de chave em páginas ordenadas, evitando carregar a tabela inteira na
 * memória.
 */
async function* iterateType(
  type:     string,
  readPage: (after: string, limit: number) => KeyRow[],
): AsyncGenerator<KeyRow> {
  const prefix = `${type}-`;
  let after = prefix;
  for (;;) {
    const page = readPage(after, LIST_PAGE_SIZE);
    for (const row of page) {
      if (!row.key.startsWith(prefix)) return;
      if (belongsToType(row.key, type)) yield row;
    }
    const last = page[page.length - 1];
    if (last == null || page.length < LIST_PAGE_SIZE) return;
    after = last.key;
    // Os drivers SQLite são síncronos: cede o event loop entre as páginas.
    await new Promise<void>((resolve) => { setImmediate(resolve); });
  }
}

export const BAILEYS_AUTH_SCHEMA = `
  CREATE TABLE IF NOT EXISTS baileys_auth (
    session_id TEXT NOT NULL,
    key        TEXT NOT NULL,
    value      TEXT NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    PRIMARY KEY (session_id, key)
  )
`;

export const BAILEYS_AUTH_IDX = `
  CREATE INDEX IF NOT EXISTS idx_baileys_auth_session
  ON baileys_auth (session_id)
`;

/** Cria auth state usando `better-sqlite3`. */
export async function createSqliteAuthState(
  dbPath:    string,
  sessionId: string,
): Promise<BaileysAuthResult> {
  type BetterSqliteDb = { prepare(s: string): { all(...a: unknown[]): unknown[]; get(...a: unknown[]): unknown; run(...a: unknown[]): { changes: number } }; exec(s: string): void; pragma?(s: string): void; close(): void; transaction<T>(fn: () => T): () => T };
  type BetterSqliteCtor = { new(p: string, o?: Record<string, unknown>): BetterSqliteDb };
  let Database: BetterSqliteCtor | undefined;
  try {
    const mod = await import('better-sqlite3') as unknown as { default?: BetterSqliteCtor } & BetterSqliteCtor;
    Database  = mod.default ?? mod;
  } catch {
    throw new Error(
      'better-sqlite3 não encontrado. Instale: npm install better-sqlite3\n' +
      'Ou use createNodeSqliteAuthState() (requer Node >= 22.5) ou createMultiFileAuthStateFallback().',
    );
  }

  const db = new Database(dbPath);
  db.pragma?.('journal_mode = WAL');
  db.pragma?.('synchronous = NORMAL');
  db.exec(BAILEYS_AUTH_SCHEMA);
  db.exec(BAILEYS_AUTH_IDX);

  const stmtGet = db.prepare(
    'SELECT value FROM baileys_auth WHERE session_id = ? AND key = ? LIMIT 1',
  );
  const stmtSet = db.prepare(
    `INSERT INTO baileys_auth (session_id, key, value, updated_at)
     VALUES (?, ?, ?, strftime('%s','now'))
     ON CONFLICT(session_id, key) DO UPDATE
     SET value = excluded.value, updated_at = strftime('%s','now')`,
  );
  const stmtDel = db.prepare(
    'DELETE FROM baileys_auth WHERE session_id = ? AND key = ?',
  );
  const stmtGetCreds = db.prepare(
    `SELECT value FROM baileys_auth WHERE session_id = ? AND key = 'creds' LIMIT 1`,
  );
  const stmtPage = db.prepare(
    'SELECT key, value FROM baileys_auth WHERE session_id = ? AND key > ? ORDER BY key LIMIT ?',
  );
  const stmtPageIds = db.prepare(
    `SELECT key, '' AS value FROM baileys_auth WHERE session_id = ? AND key > ? ORDER BY key LIMIT ?`,
  );
  const stmtClear = db.prepare(
    `DELETE FROM baileys_auth WHERE session_id = ? AND key <> 'creds'`,
  );

  // Importa Baileys para obter initAuthCreds
  interface BaileysModule {
    initAuthCreds(): BaileysBlob;
    proto?: {
      Message?: {
        AppStateSyncKeyData?: {
          fromObject(obj: unknown): unknown;
        };
      };
    };
  }
  let B: BaileysModule | undefined;
  try {
    B = await loadBaileys<BaileysModule>();
  } catch {
    throw new Error('Baileys não encontrado. Instale: npm install baileys');
  }

  // Carrega ou inicializa credenciais
  const credsRow = stmtGetCreds.get(sessionId) as { value: string } | undefined;
  const creds: BaileysBlob = (credsRow != null
    ? deserialize(credsRow.value)
    : B.initAuthCreds()) as BaileysBlob;

  function writeKey(key: string, value: unknown): void {
    stmtSet.run(sessionId, key, serialize(value));
  }

  function readKey(key: string): unknown {
    const row = stmtGet.get(sessionId, key) as { value: string } | undefined;
    return row != null ? deserialize(row.value) : null;
  }

  function deleteKey(key: string): void {
    stmtDel.run(sessionId, key);
  }

  function reviveValue(type: string, value: unknown): unknown {
    if (type === 'app-state-sync-key' && value != null && B?.proto?.Message?.AppStateSyncKeyData != null) {
      return B.proto.Message.AppStateSyncKeyData.fromObject(value);
    }
    return value;
  }

  const state: BaileysAuthState = {
    creds,
    keys: {
      async get(type: string, ids: string[]): Promise<{ [id: string]: BaileysBlob }> {
        const result: { [id: string]: BaileysBlob } = {};
        for (const id of ids) {
          const value = reviveValue(type, readKey(`${type}-${id}`));
          if (value !== null) result[id] = value as BaileysBlob;
        }
        return result;
      },
      async set(data: { [category: string]: { [id: string]: BaileysBlob } | undefined }): Promise<void> {
        const upsert = db.transaction(() => {
          for (const category of Object.keys(data)) {
            const entries = data[category];
            if (entries == null) continue;
            for (const id of Object.keys(entries)) {
              const value = entries[id];
              const key   = `${category}-${id}`;
              if (value != null) {
                writeKey(key, value);
              } else {
                deleteKey(key);
              }
            }
          }
        });
        upsert();
      },
      clear(): Promise<void> {
        stmtClear.run(sessionId);
        return Promise.resolve();
      },
      async *list(type: string): AsyncGenerator<readonly [string, BaileysBlob]> {
        const rows = iterateType(type, (after, limit) => stmtPage.all(sessionId, after, limit) as KeyRow[]);
        for await (const row of rows) {
          yield [row.key.slice(type.length + 1), reviveValue(type, deserialize(row.value)) as BaileysBlob] as const;
        }
      },
      async *listIds(type: string): AsyncGenerator<string> {
        const rows = iterateType(type, (after, limit) => stmtPageIds.all(sessionId, after, limit) as KeyRow[]);
        for await (const row of rows) yield row.key.slice(type.length + 1);
      },
    },
  };

  const saveCreds = async (): Promise<void> => {
    writeKey('creds', creds);
  };

  return { state, saveCreds };
}

/** Cria auth state usando `node:sqlite` built-in (Node.js >= 22.5). */
export async function createNodeSqliteAuthState(
  dbPath:    string,
  sessionId: string,
): Promise<BaileysAuthResult> {
  type DbInstance = { prepare(s: string): { all(...a: unknown[]): unknown[]; get(...a: unknown[]): unknown; run(...a: unknown[]): unknown }; exec(s: string): void; close(): void; transaction<T>(fn: () => T): () => T };
  type NodeSQLiteModule = { DatabaseSync: { new(p: string, o?: { readonly?: boolean }): DbInstance } };
  let NodeSQLite: NodeSQLiteModule | undefined;
  try {
    NodeSQLite = await import('node:sqlite') as unknown as NodeSQLiteModule;
  } catch {
    throw new Error(
      'node:sqlite não disponível. Requer Node.js >= 22.5.\n' +
      'Use createSqliteAuthState() ou createMultiFileAuthStateFallback().',
    );
  }

  const { DatabaseSync } = NodeSQLite;
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec(BAILEYS_AUTH_SCHEMA);
  db.exec(BAILEYS_AUTH_IDX);

  interface BaileysModule2 {
    initAuthCreds(): BaileysBlob;
    proto?: {
      Message?: {
        AppStateSyncKeyData?: {
          fromObject(obj: unknown): unknown;
        };
      };
    };
  }
  let B: BaileysModule2 | undefined;
  try {
    B = await loadBaileys<BaileysModule2>();
  } catch {
    throw new Error('Baileys não encontrado. Instale: npm install baileys');
  }

  function readKey(key: string): unknown {
      const stmt = db.prepare('SELECT value FROM baileys_auth WHERE session_id = ? AND key = ? LIMIT 1');
    const row  = stmt.get(sessionId, key) as { value: string } | undefined;
    return row != null ? deserialize(row.value) : null;
  }

  function writeKey(key: string, value: unknown): void {
    const stmt = db.prepare(
      `INSERT INTO baileys_auth (session_id, key, value, updated_at)
       VALUES (?, ?, ?, strftime('%s','now'))
       ON CONFLICT(session_id, key) DO UPDATE
       SET value = excluded.value, updated_at = strftime('%s','now')`,
      );
    stmt.run(sessionId, key, serialize(value));
  }

  function deleteKey(key: string): void {
      const stmt = db.prepare('DELETE FROM baileys_auth WHERE session_id = ? AND key = ?');
    stmt.run(sessionId, key);
  }

  function readPage(after: string, limit: number, withValue: boolean): KeyRow[] {
    const columns = withValue ? 'key, value' : `key, '' AS value`;
    const stmt = db.prepare(
      `SELECT ${columns} FROM baileys_auth WHERE session_id = ? AND key > ? ORDER BY key LIMIT ?`,
    );
    return stmt.all(sessionId, after, limit) as KeyRow[];
  }

  function reviveValue(type: string, value: unknown): unknown {
    if (type === 'app-state-sync-key' && value != null && B?.proto?.Message?.AppStateSyncKeyData != null) {
      return B.proto.Message.AppStateSyncKeyData.fromObject(value);
    }
    return value;
  }

  const credsRaw = readKey('creds');
  const creds: BaileysBlob = (credsRaw ?? (B as { initAuthCreds?(): BaileysBlob } | undefined)?.initAuthCreds?.() ?? {}) as BaileysBlob;

  const state: BaileysAuthState = {
    creds,
    keys: {
      async get(type: string, ids: string[]): Promise<{ [id: string]: BaileysBlob }> {
        const result: { [id: string]: BaileysBlob } = {};
        for (const id of ids) {
          const value = reviveValue(type, readKey(`${type}-${id}`));
          if (value !== null) result[id] = value as BaileysBlob;
        }
        return result;
      },
      async set(data: { [category: string]: { [id: string]: BaileysBlob } | undefined }): Promise<void> {
        for (const category of Object.keys(data)) {
          const entries = data[category];
          if (entries == null) continue;
          for (const id of Object.keys(entries)) {
            const value = entries[id];
            const key   = `${category}-${id}`;
            if (value != null) {
              writeKey(key, value);
            } else {
              deleteKey(key);
            }
          }
        }
      },
      clear(): Promise<void> {
        db.prepare(`DELETE FROM baileys_auth WHERE session_id = ? AND key <> 'creds'`).run(sessionId);
        return Promise.resolve();
      },
      async *list(type: string): AsyncGenerator<readonly [string, BaileysBlob]> {
        const rows = iterateType(type, (after, limit) => readPage(after, limit, true));
        for await (const row of rows) {
          yield [row.key.slice(type.length + 1), reviveValue(type, deserialize(row.value)) as BaileysBlob] as const;
        }
      },
      async *listIds(type: string): AsyncGenerator<string> {
        const rows = iterateType(type, (after, limit) => readPage(after, limit, false));
        for await (const row of rows) yield row.key.slice(type.length + 1);
      },
    },
  };

  const saveCreds = async (): Promise<void> => {
    writeKey('creds', creds);
  };

  return { state, saveCreds };
}

/** Fallback para `useMultiFileAuthState` do Baileys. */
export async function createMultiFileAuthStateFallback(
  sessionDir: string,
): Promise<BaileysAuthResult> {
  const B = await loadBaileys<{ useMultiFileAuthState?: (dir: string) => Promise<BaileysAuthResult> }>();

  if (typeof B.useMultiFileAuthState !== 'function') {
    throw new Error('useMultiFileAuthState não encontrado no Baileys instalado.');
  }

  return B.useMultiFileAuthState(sessionDir);
}

export type AuthStateMode = 'sqlite' | 'node-sqlite' | 'multi-file';

export interface SqlAuthStateOptions {
  /** Caminho do arquivo SQLite. */
  dbPath?: string;
  /** ID de sessão único (permite multi-login no mesmo banco). */
  sessionId?: string;
  /** Diretório para modo `multi-file`. */
  sessionDir?: string;
  /** Modo preferido. */
  preferredMode?: AuthStateMode;
}

/** Cria auth state com fallback automático. */
export async function createAuthState(
  opts: SqlAuthStateOptions = {},
): Promise<BaileysAuthResult & { mode: AuthStateMode }> {
  const sessionId  = opts.sessionId  ?? 'default';
  const dbPath     = opts.dbPath     ?? './databases/baileys_auth.db';
  const sessionDir = opts.sessionDir ?? `./auth_sessions/${sessionId}`;
  const preferred  = opts.preferredMode ?? 'sqlite';

  const order: AuthStateMode[] = preferred === 'sqlite'
    ? ['sqlite', 'node-sqlite', 'multi-file']
    : preferred === 'node-sqlite'
      ? ['node-sqlite', 'sqlite', 'multi-file']
      : ['multi-file', 'sqlite', 'node-sqlite'];

  const errors: string[] = [];

  for (const mode of order) {
    try {
      switch (mode) {
        case 'sqlite': {
          const result = await createSqliteAuthState(dbPath, sessionId);
          return { ...result, mode };
        }
        case 'node-sqlite': {
          const result = await createNodeSqliteAuthState(dbPath, sessionId);
          return { ...result, mode };
        }
        case 'multi-file': {
          const result = await createMultiFileAuthStateFallback(sessionDir);
          return { ...result, mode };
        }
      }
    } catch (err) {
      errors.push(`[${mode}] ${String(err)}`);
    }
  }

  throw new Error(
    `Nenhum modo de auth state disponível. Erros:\n${errors.join('\n')}`,
  );
}
