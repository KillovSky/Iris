// Plugin de banco de dados da Íris.

import { parseConfig } from '../../utils/config.js';

import { resolve as pathResolve } from 'node:path';
import { mkdir }                  from 'node:fs/promises';
import { BasePlugin }             from '../base-plugin.js';
import { NodeSQLiteProvider }     from '../../infrastructure/database/node-sqlite.adapter.js';
import {
  BotConfigRepository,
  UserRepository,
  GroupRepository,
  LevelingRepository,
  WarnRepository,
  StatsRepository,
  ExtendedDialogueRepository,
  BankRepository,
  PersonalRepository,
  ShopRepository,
  GiveawayRepository,
  SystemUiRepository,
} from './repositories.js';
import {
  GENERAL_SCHEMA,
  GENERAL_MIGRATIONS,
  DIALOGUES_SCHEMA,
  EXTRAS_SCHEMA,
  EXTRAS_MIGRATIONS,
} from './schema.js';
import type { PluginContext }              from '../../contracts/plugin.js';
import type { IDatabase, IDatabaseProvider } from '../../contracts/database.js';

/** Interface exposta pelo SqlPlugin para consumo por outros plugins. */
export interface ISqlPlugin {
  /** Banco de dados principal (users, groups, leveling, bot). */
  readonly general:    IDatabase;
  /** Banco de diálogos do chatbot (conexão raw). */
  readonly dialoguesDb: IDatabase;
  /** Banco de dados extras (giveaways, shop, etc.). */
  readonly extras:     IDatabase;

  /** Repositório tipado de usuários. */
  readonly users:     UserRepository;
  /** Repositório tipado de grupos. */
  readonly groups:    GroupRepository;
  /** Repositório tipado de leveling. */
  readonly leveling:  LevelingRepository;
  /** Repositório tipado de avisos (warns). */
  readonly warns:     WarnRepository;
  /** Repositório tipado de estatísticas globais. */
  readonly stats:     StatsRepository;
  /** Repositório tipado de diálogos (com FTS e personalidade). */
  readonly dialogues: ExtendedDialogueRepository;
  /** Repositório de banco e carteira. */
  readonly bank:      BankRepository;
  /** Repositório de dados pessoais. */
  readonly personal:  PersonalRepository;
  readonly shop:      ShopRepository;
  readonly giveaways: GiveawayRepository;
  readonly systemUi:  SystemUiRepository;
  /** Configuração global do bot - stealth, rate-limit, automação. */
  readonly botConfig: BotConfigRepository;
}

interface SqlConfig {
  /** Diretório base dos bancos de dados. */
  databaseDir?: string;
  /** Nome do banco principal. */
  generalDb?: string;
  /** Nome do banco de diálogos. */
  dialoguesDb?: string;
  /** Nome do banco de extras. */
  extrasDb?: string;
  /** Habilita WAL mode. */
  wal?: boolean;
}

/** Plugin de banco de dados da Íris. */
export class SqlPlugin extends BasePlugin implements ISqlPlugin {
  readonly meta = {
    id:           'iris/sql',
    version:      '2.0.0',
    description:  'Gerenciamento de banco de dados SQLite',
    dependencies: [] as string[],
  } as const;

  #general:   IDatabase | null = null;
  #dialogues: IDatabase | null = null;
  #extras:    IDatabase | null = null;

  #bank:     BankRepository    | null = null;
  #personal: PersonalRepository| null = null;
  #shop:     ShopRepository    | null = null;
  #giveaway: GiveawayRepository| null = null;
  #systemUi: SystemUiRepository| null = null;
  #users:    UserRepository    | null = null;
  #groups:   GroupRepository   | null = null;
  #leveling: LevelingRepository| null = null;
  #warns:    WarnRepository    | null = null;
  #stats:    StatsRepository   | null = null;
  #dialogue: ExtendedDialogueRepository | null = null;
  #botConfig: BotConfigRepository | null = null;

  /** Provider injetável - padrão node:sqlite (built-in), fallback better-sqlite3. */
  #provider: IDatabaseProvider = new NodeSQLiteProvider({ wal: true });

  /** Injeta um provider customizado antes do init(). */
  useProvider(provider: IDatabaseProvider): void {
    this.#provider = provider;
  }

  // ISqlPlugin

  get general():    IDatabase                  { return this.#assertDb(this.#general,   'general');   }
  get dialoguesDb(): IDatabase                 { return this.#assertDb(this.#dialogues, 'dialogues'); }
  get extras():     IDatabase                  { return this.#assertDb(this.#extras,    'extras');    }
  get users():      UserRepository             { return this.#assertRepo(this.#users,     'users');     }
  get groups():     GroupRepository            { return this.#assertRepo(this.#groups,    'groups');    }
  get leveling():   LevelingRepository         { return this.#assertRepo(this.#leveling,  'leveling');  }
  get warns():      WarnRepository             { return this.#assertRepo(this.#warns,     'warns');     }
  get stats():      StatsRepository            { return this.#assertRepo(this.#stats,     'stats');     }
  get dialogues():  ExtendedDialogueRepository { return this.#assertRepo(this.#dialogue,  'dialogues'); }
  get bank():       BankRepository             { return this.#assertRepo(this.#bank,      'bank');      }
  get personal():   PersonalRepository         { return this.#assertRepo(this.#personal,  'personal');  }
  get shop():       ShopRepository             { return this.#assertRepo(this.#shop,      'shop');      }
  get botConfig():  BotConfigRepository        { return this.#assertRepo(this.#botConfig, 'botConfig'); }
  get giveaways():  GiveawayRepository         { return this.#assertRepo(this.#giveaway,  'giveaways'); }
  get systemUi():   SystemUiRepository          { return this.#assertRepo(this.#systemUi,  'systemUi');  }

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: cfg } = parseConfig<SqlConfig>(ctx.config, { databaseDir: './databases', generalDb: 'general.db', dialoguesDb: 'dialogues.db', extrasDb: 'extras.db', wal: true });
    const baseDir = pathResolve(cfg.databaseDir ?? './databases');

    await mkdir(baseDir, { recursive: true });

    ctx.logger.info('Abrindo conexões SQLite...', { baseDir });

    [this.#general, this.#dialogues, this.#extras] = await Promise.all([
      this.#provider.create(pathResolve(baseDir, cfg.generalDb   ?? 'general.db')),
      this.#provider.create(pathResolve(baseDir, cfg.dialoguesDb ?? 'dialogues.db')),
      this.#provider.create(pathResolve(baseDir, cfg.extrasDb ?? 'extras.db')),
    ]);

    ctx.logger.info('Aplicando schemas...');
    await this.#applySchemas();

    this.#users    = new UserRepository(this.#general, this.#extras);
    this.#botConfig = new BotConfigRepository(this.#general);
    this.#groups   = new GroupRepository(this.#general);
    this.#leveling = new LevelingRepository(this.#general);
    this.#warns    = new WarnRepository(this.#general);
    this.#stats    = new StatsRepository(this.#general);
    this.#dialogue = new ExtendedDialogueRepository(this.#dialogues);
    this.#bank     = new BankRepository(this.#general);
    this.#personal = new PersonalRepository(this.#general);
    this.#shop     = new ShopRepository(this.#extras);
    this.#giveaway = new GiveawayRepository(this.#extras);
    this.#systemUi = new SystemUiRepository(this.#dialogues);

    ctx.logger.info('Banco de dados pronto.');
  }

  protected override async onDispose(): Promise<void> {
    await Promise.allSettled([
      this.#general?.close(),
      this.#dialogues?.close(),
      this.#extras?.close(),
    ]);

    this.#general   = null;
    this.#dialogues = null;
    this.#extras    = null;
    this.#users     = null;
    this.#groups    = null;
    this.#leveling  = null;
    this.#warns     = null;
    this.#stats     = null;
    this.#dialogue  = null;
    this.#bank      = null;
    this.#personal  = null;
    this.#shop      = null;
    this.#giveaway  = null;
  }

  // Privado

  async #applySchemas(): Promise<void> {
    for (const sql of Object.values(GENERAL_SCHEMA))   await this.#general!.execute(sql);

    // Migrações incrementais - ALTER TABLE ADD COLUMN; erros de coluna duplicada são silenciados.
    for (const sql of GENERAL_MIGRATIONS) {
      try { await this.#general!.execute(sql); } catch { /* coluna já existe — ignorar */ }
    }

    // FTS5 pode não estar disponível em todas as builds do SQLite - trata graciosamente
    for (const [key, sql] of Object.entries(DIALOGUES_SCHEMA)) {
      try {
        await this.#dialogues!.execute(sql);
      } catch (err) {
        if (key.startsWith('FTS')) {
          // Silencia: ambiente sem FTS5 (ex.: Termux com SQLite padrão)
        } else {
          throw err;
        }
      }
    }
    for (const sql of Object.values(EXTRAS_SCHEMA))    await this.#extras!.execute(sql);
    for (const sql of EXTRAS_MIGRATIONS) {
      try { await this.#extras!.execute(sql); } catch { /* coluna já existe — ignorar */ }
    }
  }

  #assertDb(db: IDatabase | null, name: string): IDatabase {
    if (db == null) throw new Error(`SqlPlugin: banco "${name}" não inicializado.`);
    return db;
  }

  #assertRepo<T>(repo: T | null, name: string): T {
    if (repo == null) {
      // Retorna stub que rejeita todas as operações com erro descritivo.
      // Evita crash síncrono quando um plugin acessa o repositório durante
      // a janela de inicialização (entre onInit do SqlPlugin e o evento chegar).\
      // O dispatcher usa Promise.allSettled, então rejeições são tratadas graciosamente.
      const err = new Error(`SqlPlugin: repositório "${name}" ainda não inicializado. Aguarde onInit().`);
      return new Proxy({}, {
        get: (_t, prop) => {
          if (prop === 'then' || prop === 'catch' || prop === 'finally') return undefined;
          return (..._args: unknown[]) => Promise.reject(err);
        },
      }) as T;
    }
    return repo;
  }
}