// Contrato do adaptador de banco de dados - completamente tool-agnostic.

/** Valor primitivo seguro para uso em queries parametrizadas. */
export type QueryParam = string | number | boolean | null | Buffer;

/** Linha retornada por uma query SELECT. */
// QueryRow: valores de coluna são unknown em runtime; cada query pode narrowar via genérico T.
export type QueryRow = Readonly<Record<string, unknown>>;

/** Resultado de uma operação de escrita (INSERT, UPDATE, DELETE). */
export interface WriteResult {
  /** Número de linhas afetadas. */
  readonly affectedRows: number;
  /** ID da última linha inserida (quando aplicável). */
  readonly lastInsertId?: number | bigint;
}

/** Callback executado dentro de uma transação. */
export type TransactionCallback<T> = (db: IDatabase) => Promise<T>;

/** Contrato mínimo de banco de dados relacional. */
export interface IDatabase {
  /** Executa uma query SELECT retornando múltiplas linhas. */
  query<T extends object = QueryRow>(
    sql: string,
    params?: QueryParam[],
  ): Promise<T[]>;

  /** Executa uma query SELECT retornando no máximo uma linha. */
  queryOne<T extends object = QueryRow>(
    sql: string,
    params?: QueryParam[],
  ): Promise<T | undefined>;

  /** Executa uma operação de escrita (INSERT, UPDATE, DELETE, CREATE). */
  execute(sql: string, params?: QueryParam[]): Promise<WriteResult>;

  /** Executa múltiplas operações em uma transação atômica. */
  transaction<T>(callback: TransactionCallback<T>): Promise<T>;

  /** Fecha a conexão e libera todos os recursos do provider. */
  close(): Promise<void>;
}

/** Factory para criação de instâncias de banco de dados. */
export interface IDatabaseProvider {
  /** Cria e retorna uma conexão pronta para uso. */
  create(connectionString: string): Promise<IDatabase>;
}
