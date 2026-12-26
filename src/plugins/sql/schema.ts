// Schema completo do banco de dados da Íris - rico e fortemente tipado.

export const GENERAL_SCHEMA = Object.freeze({

  /** Usuários globais - todos os dados de perfil, recursos e permissões. */
  USERS: `
    CREATE TABLE IF NOT EXISTS users (
      id          TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      pn          TEXT,
      xp          INTEGER NOT NULL DEFAULT 0   CHECK (xp >= 0),
      level       INTEGER NOT NULL DEFAULT 1   CHECK (level >= 1),
      messages    INTEGER NOT NULL DEFAULT 0   CHECK (messages >= 0),
      coins       INTEGER NOT NULL DEFAULT 0   CHECK (coins >= 0),
      bank        INTEGER NOT NULL DEFAULT 0   CHECK (bank >= 0),
      diamond     INTEGER NOT NULL DEFAULT 0   CHECK (diamond >= 0),
      rubi        INTEGER NOT NULL DEFAULT 0   CHECK (rubi >= 0),
      gold        INTEGER NOT NULL DEFAULT 0   CHECK (gold >= 0),
      iron        INTEGER NOT NULL DEFAULT 0   CHECK (iron >= 0),
      stone       INTEGER NOT NULL DEFAULT 0   CHECK (stone >= 0),
      wood        INTEGER NOT NULL DEFAULT 0   CHECK (wood >= 0),
      ban         INTEGER NOT NULL DEFAULT 0   CHECK (ban IN (0, 1)),
      vip         INTEGER NOT NULL DEFAULT 0   CHECK (vip IN (0, 1)),
      moderator   INTEGER NOT NULL DEFAULT 0   CHECK (moderator IN (0, 1)),
      meta        TEXT    NOT NULL DEFAULT '{}',
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (id, server)
    )
  `,

  USERS_UPDATE_TS: `
    CREATE TRIGGER IF NOT EXISTS users_updated_at
    AFTER UPDATE ON users
    BEGIN
      UPDATE users SET updated_at = strftime('%s','now') WHERE id = new.id AND server = new.server;
    END
  `,

  /** Grupos - configurações por grupo com colunas booleanas para features. */
  GROUPS: `
    CREATE TABLE IF NOT EXISTS groups (
      id           TEXT    NOT NULL,
      server       TEXT    NOT NULL DEFAULT 'default',
      antilink     INTEGER NOT NULL DEFAULT 0 CHECK (antilink    IN (0, 1)),
      welcome      INTEGER NOT NULL DEFAULT 0 CHECK (welcome     IN (0, 1)),
      farewell     INTEGER NOT NULL DEFAULT 0 CHECK (farewell    IN (0, 1)),
      antispam     INTEGER NOT NULL DEFAULT 0 CHECK (antispam    IN (0, 1)),
      muteall      INTEGER NOT NULL DEFAULT 0 CHECK (muteall     IN (0, 1)),
      leveling     INTEGER NOT NULL DEFAULT 0 CHECK (leveling    IN (0, 1)),
      antifake     INTEGER NOT NULL DEFAULT 0 CHECK (antifake    IN (0, 1)),
      nsfw         INTEGER NOT NULL DEFAULT 0 CHECK (nsfw        IN (0, 1)),
      autolink     INTEGER NOT NULL DEFAULT 0 CHECK (autolink    IN (0, 1)),
      ignore_group INTEGER NOT NULL DEFAULT 0 CHECK (ignore_group IN (0, 1)),
      lang         TEXT    NOT NULL DEFAULT 'pt-BR',
      prefix       TEXT    NOT NULL DEFAULT '!',
      prefix_locked INTEGER NOT NULL DEFAULT 0 CHECK (prefix_locked IN (0, 1)),
      meta         TEXT    NOT NULL DEFAULT '{}',
      created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (id, server)
    )
  `,

  GROUPS_UPDATE_TS: `
    CREATE TRIGGER IF NOT EXISTS groups_updated_at
    AFTER UPDATE ON groups
    BEGIN
      UPDATE groups SET updated_at = strftime('%s','now') WHERE id = new.id AND server = new.server;
    END
  `,

  /** Leveling por grupo - XP, level e materiais ganhos por mensagem. */
  LEVELING: `
    CREATE TABLE IF NOT EXISTS leveling (
      user_id     TEXT    NOT NULL,
      group_id    TEXT    NOT NULL DEFAULT 'global',
      server      TEXT    NOT NULL DEFAULT 'default',
      xp          INTEGER NOT NULL DEFAULT 0   CHECK (xp >= 0),
      level       INTEGER NOT NULL DEFAULT 1   CHECK (level >= 1),
      messages    INTEGER NOT NULL DEFAULT 0   CHECK (messages >= 0),
      coins       INTEGER NOT NULL DEFAULT 0   CHECK (coins >= 0),
      diamond     INTEGER NOT NULL DEFAULT 0   CHECK (diamond >= 0),
      rubi        INTEGER NOT NULL DEFAULT 0   CHECK (rubi >= 0),
      gold        INTEGER NOT NULL DEFAULT 0   CHECK (gold >= 0),
      iron        INTEGER NOT NULL DEFAULT 0   CHECK (iron >= 0),
      stone       INTEGER NOT NULL DEFAULT 0   CHECK (stone >= 0),
      wood        INTEGER NOT NULL DEFAULT 0   CHECK (wood >= 0),
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (user_id, group_id, server)
    )
  `,

  LEVELING_UPDATE_TS: `
    CREATE TRIGGER IF NOT EXISTS leveling_updated_at
    AFTER UPDATE ON leveling
    BEGIN
      UPDATE leveling SET updated_at = strftime('%s','now')
      WHERE user_id = new.user_id AND group_id = new.group_id AND server = new.server;
    END
  `,

  /** Sistema de avisos persistido no banco. */
  WARNS: `
    CREATE TABLE IF NOT EXISTS warns (
      user_id     TEXT    NOT NULL,
      group_id    TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      amount      INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
      last_time   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      reason      TEXT    NOT NULL DEFAULT '',
      warned_by   TEXT    NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, group_id, server)
    )
  `,

  /** Estado e metadados do bot (chave-valor genérico). */
  BOT: `
    CREATE TABLE IF NOT EXISTS bot (
      key         TEXT    PRIMARY KEY NOT NULL,
      value       TEXT    NOT NULL,
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  /** Configurações globais do bot: stealth, rate-limit, react, presença. */
  BOT_CONFIG: `
    CREATE TABLE IF NOT EXISTS bot_config (
      key         TEXT    PRIMARY KEY NOT NULL,
      value       TEXT    NOT NULL,
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  /** Contadores de sessão: messages.groups, messages.private, messages.bot */
  STATS: `
    CREATE TABLE IF NOT EXISTS stats (
      key         TEXT    PRIMARY KEY NOT NULL,
      value       INTEGER NOT NULL DEFAULT 0,
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  /** Inventário da loja (chave uid, items em JSON). */
  SHOP_INV: `
    CREATE TABLE IF NOT EXISTS shop_inv (
      uid  TEXT NOT NULL PRIMARY KEY,
      inv  TEXT NOT NULL DEFAULT '{}'
    )
  `,

  /** Bans explícitos por grupo (complementar ao campo ban na tabela users). */
  BANS: `
    CREATE TABLE IF NOT EXISTS bans (
      user_id   TEXT NOT NULL,
      chat_id   TEXT NOT NULL,
      banned_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, chat_id)
    )
  `,

  IDX_USERS_BAN:   `CREATE INDEX IF NOT EXISTS idx_users_ban   ON users   (server, ban)`,
  IDX_USERS_XP:    `CREATE INDEX IF NOT EXISTS idx_users_xp    ON users   (server, xp DESC)`,
  IDX_USERS_PN:    `CREATE INDEX IF NOT EXISTS idx_users_pn    ON users   (server, pn)`,
  IDX_LEVELING_XP: `CREATE INDEX IF NOT EXISTS idx_leveling_xp ON leveling (group_id, server, xp DESC)`,
  IDX_WARNS:       `CREATE INDEX IF NOT EXISTS idx_warns        ON warns   (group_id, server, amount DESC)`,
  IDX_BANS:        `CREATE INDEX IF NOT EXISTS idx_bans         ON bans    (chat_id)`,

  IRIS_EVENTS: `
    CREATE TABLE IF NOT EXISTS iris_events (
      id              TEXT    NOT NULL PRIMARY KEY DEFAULT 'global',
      server          TEXT    NOT NULL DEFAULT 'default',
      active          INTEGER NOT NULL DEFAULT 0,
      event_index     INTEGER NOT NULL DEFAULT 0,
      event_name      TEXT    NOT NULL DEFAULT '',
      event_type      TEXT    NOT NULL DEFAULT 'xp',
      multiplier      REAL    NOT NULL DEFAULT 1.0,
      started_at      INTEGER NOT NULL DEFAULT 0,
      ends_at         INTEGER NOT NULL DEFAULT 0,
      last_index      INTEGER NOT NULL DEFAULT 0,
      last_name       TEXT    NOT NULL DEFAULT '',
      last_type       TEXT    NOT NULL DEFAULT '',
      last_started    INTEGER NOT NULL DEFAULT 0,
      notified_groups TEXT    NOT NULL DEFAULT '[]'
    )
  `,

  /** Efeitos ativos por usuário (itens de poder do `!shop`). */
  USER_EFFECTS: `
    CREATE TABLE IF NOT EXISTS user_effects (
      user_id     TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      kind        TEXT    NOT NULL,
      value       REAL    NOT NULL DEFAULT 0,
      expires_at  INTEGER,
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (user_id, server, kind)
    )
  `,
  IDX_EFFECTS:      `CREATE INDEX IF NOT EXISTS idx_effects        ON user_effects       (user_id, server)`,

} as const);

export const EXTRAS_SCHEMA = Object.freeze({

  GIVEAWAYS: `
    CREATE TABLE IF NOT EXISTS giveaways (
      id            TEXT    NOT NULL PRIMARY KEY,
      group_id      TEXT    NOT NULL,
      prize         TEXT    NOT NULL,
      participants  TEXT    NOT NULL DEFAULT '[]',
      winner        TEXT,
      ends_at       INTEGER NOT NULL,
      created_by    TEXT    NOT NULL,
      created_at    INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  SHOP_ITEMS: `
    CREATE TABLE IF NOT EXISTS shop_items (
      id          TEXT    NOT NULL PRIMARY KEY,
      name        TEXT    NOT NULL,
      description TEXT    NOT NULL DEFAULT '',
      price       INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
      category    TEXT    NOT NULL DEFAULT 'misc',
      active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
    )
  `,

  INVENTORIES: `
    CREATE TABLE IF NOT EXISTS inventories (
      user_id     TEXT    NOT NULL,
      item_id     TEXT    NOT NULL,
      quantity    INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
      PRIMARY KEY (user_id, item_id)
    )
  `,

  /** Ações agendadas: softban temporário, desbloqueio, lembretes. */
  SCHEDULED_ACTIONS: `
    CREATE TABLE IF NOT EXISTS scheduled_actions (
      id          TEXT    NOT NULL PRIMARY KEY,
      action_type TEXT    NOT NULL,
      target_id   TEXT    NOT NULL,
      chat_id     TEXT    NOT NULL,
      payload     TEXT    NOT NULL DEFAULT '{}',
      execute_at  INTEGER NOT NULL,
      executed    INTEGER NOT NULL DEFAULT 0 CHECK (executed IN (0, 1)),
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  /** Sessões ativas de mineração. */
  MINING_SESSIONS: `
    CREATE TABLE IF NOT EXISTS mining_sessions (
      user_id     TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      pickaxe     TEXT    NOT NULL,
      power       INTEGER NOT NULL DEFAULT 1,
      started_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      finish_at   INTEGER NOT NULL,
      gain_dima   INTEGER NOT NULL DEFAULT 0,
      gain_rubi   INTEGER NOT NULL DEFAULT 0,
      gain_iron   INTEGER NOT NULL DEFAULT 0,
      gain_gold   INTEGER NOT NULL DEFAULT 0,
      gain_stone  INTEGER NOT NULL DEFAULT 0,
      gain_wood   INTEGER NOT NULL DEFAULT 0,
      gain_xp     INTEGER NOT NULL DEFAULT 0,
      active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      PRIMARY KEY (user_id, server)
    )
  `,

  /** Bichinhos de estimação (`!pet`) - sistema novo, independente da economia de itens da loja. */
  PETS: `
    CREATE TABLE IF NOT EXISTS pets (
      user_id         TEXT    NOT NULL,
      server          TEXT    NOT NULL DEFAULT 'default',
      name            TEXT    NOT NULL,
      species         TEXT    NOT NULL,
      level           INTEGER NOT NULL DEFAULT 1,
      xp              INTEGER NOT NULL DEFAULT 0,
      hunger          INTEGER NOT NULL DEFAULT 100,
      happiness       INTEGER NOT NULL DEFAULT 100,
      wins            INTEGER NOT NULL DEFAULT 0,
      losses          INTEGER NOT NULL DEFAULT 0,
      last_fed_at     INTEGER NOT NULL DEFAULT 0,
      last_played_at  INTEGER NOT NULL DEFAULT 0,
      last_decay_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (user_id, server)
    )
  `,

  /**
   * Varas de pesca do usuário (`!pescar comprar`) - mesmo padrão de `pickaxe_inventory` (durabilidade
   * que desgasta por uso).
   */
  FISHING_RODS: `
    CREATE TABLE IF NOT EXISTS fishing_rods (
      user_id    TEXT    NOT NULL,
      server     TEXT    NOT NULL DEFAULT 'default',
      rod        TEXT    NOT NULL,
      durability INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server, rod)
    )
  `,

  /**
   * Estado/estatísticas de pesca - cooldown entre lances e placar acumulado pro ranking (`!pescar
   * top`).
   */
  FISHING_STATE: `
    CREATE TABLE IF NOT EXISTS fishing_state (
      user_id        TEXT    NOT NULL,
      server         TEXT    NOT NULL DEFAULT 'default',
      last_cast_at   INTEGER NOT NULL DEFAULT 0,
      total_catches  INTEGER NOT NULL DEFAULT 0,
      total_earnings INTEGER NOT NULL DEFAULT 0,
      best_catch     TEXT    NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, server)
    )
  `,
  IDX_FISHING_EARNINGS: `CREATE INDEX IF NOT EXISTS idx_fishing_earnings ON fishing_state (total_earnings DESC)`,

  /** Inventário de picaretas por usuário. */
  PICKAXE_INVENTORY: `
    CREATE TABLE IF NOT EXISTS pickaxe_inventory (
      user_id     TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      pickaxe     TEXT    NOT NULL,
      durability  INTEGER NOT NULL DEFAULT 24 CHECK (durability >= 0),
      acquired_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      PRIMARY KEY (user_id, server, pickaxe)
    )
  `,

  /** Armazém (`!mine armazem`): cada nível aumenta os materiais por sessão. */
  WAREHOUSE: `
    CREATE TABLE IF NOT EXISTS warehouse (
      user_id TEXT    NOT NULL,
      server  TEXT    NOT NULL DEFAULT 'default',
      level   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server)
    )
  `,

  /** Fazenda (`!fazenda`) - canteiros individuais por usuário. */
  FARM_PLOTS: `
    CREATE TABLE IF NOT EXISTS farm_plots (
      user_id     TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      plot_index  INTEGER NOT NULL,
      crop        TEXT,
      planted_at  INTEGER NOT NULL DEFAULT 0,
      watered     INTEGER NOT NULL DEFAULT 0 CHECK (watered IN (0, 1)),
      PRIMARY KEY (user_id, server, plot_index)
    )
  `,

  /** Mercado entre jogadores (`!shop vender-jogador`, `mercado`, `comprar-de`). */
  MARKET_LISTINGS: `
    CREATE TABLE IF NOT EXISTS market_listings (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      server     TEXT    NOT NULL DEFAULT 'default',
      seller_id  TEXT    NOT NULL,
      item       TEXT    NOT NULL,
      qty        INTEGER NOT NULL,
      price      INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    )
  `,
  IDX_MARKET_SERVER: `CREATE INDEX IF NOT EXISTS idx_market_server ON market_listings (server)`,

  /** Bolsa de valores fictícia (`!bolsa`). */
  STOCKS: `
    CREATE TABLE IF NOT EXISTS stocks (
      user_id TEXT    NOT NULL,
      server  TEXT    NOT NULL DEFAULT 'default',
      company TEXT    NOT NULL,
      qty     INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, server, company)
    )
  `,

  IDX_SCHEDULED:    `CREATE INDEX IF NOT EXISTS idx_scheduled_at   ON scheduled_actions (execute_at, executed)`,
  IDX_GIVEAWAYS:    `CREATE INDEX IF NOT EXISTS idx_giveaways_ends ON giveaways          (ends_at)`,
  IDX_MINING_ACTIVE:`CREATE INDEX IF NOT EXISTS idx_mining_active  ON mining_sessions    (active, finish_at)`,
  IDX_PICKAXE:      `CREATE INDEX IF NOT EXISTS idx_pickaxe        ON pickaxe_inventory  (user_id, server)`,

} as const);

/** Migrações incrementais - executadas após o CREATE IF NOT EXISTS. */
export const GENERAL_MIGRATIONS: readonly string[] = Object.freeze([
  // ignore_group: o bot ignora o grupo quando = 1
  `ALTER TABLE groups ADD COLUMN ignore_group INTEGER NOT NULL DEFAULT 0`,
  // Colunas que podem faltar em bancos existentes
  `ALTER TABLE groups ADD COLUMN antifake INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE groups ADD COLUMN nsfw    INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE groups ADD COLUMN autolink INTEGER NOT NULL DEFAULT 0`,
  // users.pn: PN/JID separado do `id` (LID). Ver `plugins/sql/identity.ts`.
  `ALTER TABLE users ADD COLUMN pn TEXT`,
  // groups.prefix_locked: prefixo do grupo como único aceito.
  `ALTER TABLE groups ADD COLUMN prefix_locked INTEGER NOT NULL DEFAULT 0`,
]);

/** Migrações incrementais do banco `extras` - mesma regra das do `general`. */
export const EXTRAS_MIGRATIONS: readonly string[] = Object.freeze([
  // mining_sessions.gain_wood
  `ALTER TABLE mining_sessions ADD COLUMN gain_wood INTEGER NOT NULL DEFAULT 0`,
]);

// Re-export dialogue schema
export { DIALOGUE_SCHEMA, DIALOGUE_QUERIES, DIALOGUE_SEEDS, PERSONALITY_SEEDS } from './dialogue-schema.js';
export type { DialogueSeed, PersonalitySeed } from './dialogue-schema.js';
export { DIALOGUE_SCHEMA as DIALOGUES_SCHEMA } from './dialogue-schema.js';