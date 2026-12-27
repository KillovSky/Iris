// Repositórios da Íris - versão completa com materiais, warns, meta JSON.

import type { IDatabase, QueryParam } from '../../contracts/database.js';
import { mergeUserAcrossTables, GENERAL_MERGE_TABLES, EXTRAS_MERGE_TABLES } from './identity.js';

export interface LevelingMaterials {
  coins?: number; diamond?: number; rubi?: number; gold?: number;
  iron?:  number; stone?:   number; wood?:  number;
}

export interface UserMeta extends Record<string, unknown> {
  name?:     { text: string; number: string; firstEdition?: string; lastValue?: string; firstDate?: number; lastDate?: number };
  language?: { enable: boolean; text: string };
  ban?:      { enable: boolean; reason: string; bannedBy: string; bannedAt: number };
  vip?:      { enable: boolean; expiry: number; grantedBy: string };
  /** Título comprado via `!shop titulo`, exibido no `!perfil`. */
  title?:    string;
  /** Moldura do nome no `!perfil`, via `!shop moldura`. */
  frame?:    string;
  /** Skin do `!dado`, via `!shop skin-dado`. */
  diceSkin?: string;
  /** `!rep` - reputação/karma recebida de outros membros (soma líquida de +1/-1). */
  karma?:    number;
  /**
   * Timestamps (ms) das últimas vezes que este usuário DEU reputação a alguém, por dia (`YYYY-MM-DD` →
   * contagem).
   */
  karmaGivenToday?: { date: string; count: number };
  /** `!modosimples` - preferência pessoal por respostas mais curtas/diretas, sem "enfeite". */
  simpleMode?: boolean;
  /** `!padrinho` - mentor voluntário atribuído a um novato, e a lista de afilhados de quem apadrinha. */
  godparent?:  string;
  godchildren?: string[];
}

export interface GroupMeta extends Record<string, unknown> {
  antilink?:    { enable: boolean; mode: 'warn' | 'kick' | 'ban'; whitelist: string[] };
  antispam?:    { enable: boolean; limit: number; ban: boolean; mute: boolean };
  welcome?:     { enable: boolean; text: string; media: string };
  farewell?:    { enable: boolean; text: string; media: string };
  leveling?:    { enable: boolean; limit: number };
  vips?:        { enable: boolean; values: string[] };
  mods?:        { enable: boolean; values: string[] };
  prefix?:      { enable: boolean; values: string[] };
  language?:    { enable: boolean; text: string };
  spy?:         { enable: boolean };
  autostickers?:{ enable: boolean };
  ephemeral?:   { enable: boolean; seconds: number };
  addMode?:     'all_member_add' | 'admin_add';
  name?:        { text: string };
  /** Opt-in explícito por grupo para features automáticas do Autopilot. */
  autopilot?: {
    autoTranslate?:  boolean;
    autoTranscribe?: boolean;
    autoLottery?:    boolean;
    alerts?:         boolean;
    autoEvents?:     boolean;
    /** Últimas sugestões feitas no grupo, para o `autoEvents` não repeti-las. */
    eventHistory?:   string[];
  };

  /** `!mural` - quadro de avisos fixo do grupo (uma mensagem por vez). */
  mural?: { text: string; author: string; updatedAt: number };

  /** `!lista` - lista de compras/tarefas compartilhada do grupo. */
  shoppingList?: {
    items: Array<{ id: string; name: string; addedBy: string; addedAt: number }>;
  };

  /** `!elogiar` - quadro de elogios / "mural da fama" mensal. */
  praiseBoard?: {
    entries: Array<{ to: string; from: string; reason: string; at: number }>;
  };

  /** `!contagem` - contagem regressiva fixa do grupo (uma por vez, como o mural). */
  countdown?: { label: string; targetAt: number; createdBy: string };

  /** `!capsula` - cápsulas do tempo seladas até uma data futura. */
  timeCapsules?: Array<{
    id: string; author: string; message: string;
    createdAt: number; revealAt: number; revealed: boolean;
  }>;

  /** `!aniversario-grupo` - data de criação/fundação registrada manualmente. */
  groupBirthday?: { day: number; month: number; setBy: string; lastCelebratedYear?: number };

  /** Controle antiabuso do `!confissao` - nunca expõe o autor, só contagem por dia. */
  confessionRate?: { date: string; count: number };

  /** Log de auditoria do `!confissao` - só visível via `!confissao log` (nível owner). */
  confessionLog?: Array<{ author: string; text: string; at: number }>;

  /**
   * `!naoperturbe` - janela de horário (hora local do servidor, 0–23) em que NENHUM envio automático
   * da Íris (level up, giveaway, autopilot etc) sai neste grupo.
   */
  quietHours?: { enabled: boolean; startHour: number; endHour: number };

  /** `!agenda` - calendário de eventos compartilhado do grupo (múltiplos eventos futuros). */
  agenda?: Array<{ id: string; title: string; at: number; createdBy: string }>;

  /** `!quarentena` - membros novos ficam sem enviar mídia/link por N minutos . */
  quarantine?: { enabled: boolean; minutes: number; active?: Record<string, number> };

  /** `!agendarmsg` - mensagens recorrentes automáticas. */
  /**
   * `!everyone --cooldown <s>` - cooldown configurável (em segundos) entre usos do `!everyone` neste
   * grupo.
   */
  everyoneCooldownSec?: number;

  recurringMessages?: Array<{ id: string; text: string; intervalMs: number; createdBy: string }>;

  /** `!random loja` - controla o cooldown diário (1x/dia por grupo) do sorteio de material da loja. */
  randomLottery?: { lastDrawAt: number };
}

export interface UserRecord { id: string; server: string; pn: string | null; xp: number; level: number; messages: number;
  coins: number; bank: number; diamond: number; rubi: number; gold: number; iron: number; stone: number;
  wood: number; ban: number; vip: number; moderator: number; meta: string; created_at: number; updated_at: number; }

export interface GroupRecord { id: string; server: string; antilink: number; welcome: number; farewell: number;
  antispam: number; muteall: number; leveling: number; antifake: number; nsfw: number; autolink: number;
  /** Se 1, o bot ignora completamente este grupo - sem resposta, sem XP, sem eventos. */
  ignore_group: number;
  lang: string; prefix: string;
  /** Se 1, `prefix` é o ÚNICO prefixo aceito no grupo (bloqueia !, / e demais globais). */
  prefix_locked: number;
  meta: string;
  created_at: number; updated_at: number; }

export interface LevelingRecord { user_id: string; group_id: string; server: string; xp: number; level: number;
  messages: number; coins: number; diamond: number; rubi: number; gold: number; iron: number; stone: number;
  wood: number; updated_at: number; }

export interface WarnRecord { user_id: string; group_id: string; server: string; amount: number;
  last_time: number; reason: string; warned_by: string; }

export interface DialogueRecord { id: number; input: string; response: string; lang: string; source: string | null; }

function deepMerge<T extends Record<string, unknown>>(t: T, s: Partial<T>): T {
  const r = { ...t };
  for (const k of Object.keys(s) as (keyof T)[]) {
    const sv = s[k], tv = t[k];
    if (sv !== null && typeof sv === 'object' && !Array.isArray(sv) &&
        tv !== null && typeof tv === 'object' && !Array.isArray(tv))
      r[k] = deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>) as T[keyof T];
    else if (sv !== undefined) r[k] = sv as T[keyof T];
  }
  return r;
}

export class UserRepository {
  readonly #db: IDatabase;
  /** Conexão do banco `extras` (giveaways, loja, mineração, pesca, pets...). */
  readonly #extrasDb: IDatabase | undefined;

  constructor(db: IDatabase, extrasDb?: IDatabase) {
    this.#db = db;
    this.#extrasDb = extrasDb;
  }

  async findById(id: string, server = 'default'): Promise<UserRecord | undefined> {
    return this.#db.queryOne<UserRecord>('SELECT * FROM users WHERE id = ? AND server = ?', [id, server]);
  }

  /** Busca um usuário pelo PN/JID auxiliar (não pela chave primária). */
  async findByPn(pn: string, server = 'default'): Promise<UserRecord | undefined> {
    return this.#db.queryOne<UserRecord>('SELECT * FROM users WHERE pn = ? AND server = ?', [pn, server]);
  }

  /** Cria (ou apenas garante) a linha do usuário. */
  async upsert(id: string, server = 'default', pn?: string): Promise<UserRecord> {
    const cleanPn = pn != null && pn !== '' && pn !== id ? pn : undefined;

    if (cleanPn != null) {
      await this.#reconcileIdentity(id, cleanPn, server);
    }

    await this.#db.execute(`INSERT OR IGNORE INTO users (id, server, pn) VALUES (?, ?, ?)`, [id, server, cleanPn ?? null]);

    if (cleanPn != null) {
      // Preenche/atualiza `pn` se a linha já existia sem ele ou com um
      // valor desatualizado (ex.: usuário trocou de número, mas o LID —
      // que não muda - continua o mesmo).
      await this.#db.execute(
        `UPDATE users SET pn = ? WHERE id = ? AND server = ? AND (pn IS NULL OR pn <> ?)`,
        [cleanPn, id, server, cleanPn],
      ).catch(() => void 0);
    }

    return (await this.findById(id, server))!;
  }

  /** Unifica as linhas de `canonicalId` (LID) e `pn` em `users` e nas tabelas dependentes. */
  async #reconcileIdentity(canonicalId: string, pn: string, server: string): Promise<void> {
    try {
      const legacyRow = await this.findById(pn, server);
      if (legacyRow == null) return; // nunca existiu linha órfã por PN — nada a corrigir

      const canonicalRow = await this.findById(canonicalId, server);

      if (canonicalRow == null) {
        // Renomeação simples - a linha órfã "vira" a linha canônica.
        await this.#db.execute(
          `UPDATE users SET id = ?, pn = ? WHERE id = ? AND server = ?`,
          [canonicalId, pn, pn, server],
        );
      } else {
        // Já divergiram - mescla os valores numéricos/flags na linha
        // canônica; preserva `meta` do lado que tiver conteúdo real e o
        // `created_at` mais antigo (data real de primeiro contato).
        const canonicalMetaEmpty = canonicalRow.meta === '{}';
        const legacyMetaHasData  = legacyRow.meta !== '{}';
        const mergedMeta = canonicalMetaEmpty && legacyMetaHasData ? legacyRow.meta : canonicalRow.meta;

        await this.#db.execute(
          `UPDATE users SET
             xp = xp + ?, messages = messages + ?, coins = coins + ?, bank = bank + ?,
             diamond = diamond + ?, rubi = rubi + ?, gold = gold + ?, iron = iron + ?,
             stone = stone + ?, wood = wood + ?,
             level = MAX(level, ?), ban = MAX(ban, ?), vip = MAX(vip, ?), moderator = MAX(moderator, ?),
             created_at = MIN(created_at, ?), meta = ?, pn = ?
           WHERE id = ? AND server = ?`,
          [
            legacyRow.xp, legacyRow.messages, legacyRow.coins, legacyRow.bank,
            legacyRow.diamond, legacyRow.rubi, legacyRow.gold, legacyRow.iron,
            legacyRow.stone, legacyRow.wood,
            legacyRow.level, legacyRow.ban, legacyRow.vip, legacyRow.moderator,
            legacyRow.created_at, mergedMeta, pn,
            canonicalId, server,
          ],
        );
        await this.#db.execute(`DELETE FROM users WHERE id = ? AND server = ?`, [pn, server]);
      }

      // Propaga a mesma fusão pra todas as tabelas dependentes (economia,
      // RPG, jogos, moderação, fazenda, pesca, guildas...) - nos dois bancos.
      await mergeUserAcrossTables(this.#db, GENERAL_MERGE_TABLES, pn, canonicalId, 'general');
      if (this.#extrasDb != null) {
        await mergeUserAcrossTables(this.#extrasDb, EXTRAS_MERGE_TABLES, pn, canonicalId, 'extras');
      }
    } catch { /* melhor esforço — nunca deve travar o upsert principal */ }
  }

  async update(id: string, server: string, fields: Partial<Omit<UserRecord,'id'|'server'|'created_at'|'updated_at'>>): Promise<void> {
    const IMMUTABLE = new Set(['id', 'server', 'created_at', 'updated_at']);
    const entries = Object.entries(fields).filter(
      ([k, v]) => (v as unknown) !== undefined && !IMMUTABLE.has(k)
    );
    if (entries.length === 0) return;
    const set = entries.map(([k]) => `${k} = ?`).join(', ');
    await this.#db.execute(`UPDATE users SET ${set}, updated_at = ? WHERE id = ? AND server = ?`,
      [...entries.map(([,v]) => v as QueryParam), Date.now(), id, server]);
  }

  async addXp(id: string, server: string, xp: number): Promise<void> {
    await this.#db.execute(
      `UPDATE users SET xp = xp + ?, messages = messages + 1 WHERE id = ? AND server = ?`,
      [xp, id, server]);
  }

  /** Soma `amount` (pode ser negativo) ao saldo de coins, de forma atômica no SQL. */
  async addCoins(id: string, server: string, amount: number): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.execute(`INSERT OR IGNORE INTO users (id, server) VALUES (?, ?)`, [id, server]);
      await tx.execute(
        `UPDATE users SET coins = MAX(0, coins + ?), updated_at = ? WHERE id = ? AND server = ?`,
        [amount, Date.now(), id, server]);
    });
  }

  async levelUp(id: string, server: string, newLevel: number, mats: Partial<LevelingMaterials>): Promise<UserRecord> {
    await this.#db.transaction(async (tx) => {
      // MAX(level, ?) - previne regressão de nível se cheats já avançou mais
      await tx.execute(`UPDATE users SET level = MAX(level, ?) WHERE id = ? AND server = ?`, [newLevel, id, server]);
      const m = Object.entries(mats).filter(([, v]) => typeof v === 'number' && v !== 0);
      if (m.length > 0) await tx.execute(
        `UPDATE users SET ${m.map(([k]) => `${k} = ${k} + ?`).join(', ')} WHERE id = ? AND server = ?`,
        [...m.map(([,v]) => v as QueryParam), id, server]);
    });
    return (await this.findById(id, server))!;
  }

  async topByXp(server: string, limit = 10): Promise<UserRecord[]> {
    return this.#db.query<UserRecord>(`SELECT * FROM users WHERE server = ? AND ban = 0 ORDER BY xp DESC LIMIT ?`, [server, limit]);
  }

  async isBanned(id: string, server = 'default'): Promise<boolean> {
    const r = await this.#db.queryOne<{ ban: number }>('SELECT ban FROM users WHERE id = ? AND server = ?', [id, server]);
    return (r?.['ban'] ?? 0) === 1;
  }

  async getMeta(id: string, server = 'default'): Promise<UserMeta> {
    const r = await this.findById(id, server);
    try { return JSON.parse(r?.meta ?? '{}') as UserMeta; } catch { return {}; }
  }

  async updateMeta(id: string, server: string, meta: Partial<UserMeta>): Promise<void> {
    const merged = deepMerge(await this.getMeta(id, server), meta);
    await this.#db.execute(`UPDATE users SET meta = ? WHERE id = ? AND server = ?`, [JSON.stringify(merged), id, server]);
  }

  /** Remove uma chave de `meta` por completo (ex: `!titulo remover`). */
  async deleteMetaKey(id: string, server: string, key: keyof UserMeta): Promise<void> {
    const current = await this.getMeta(id, server);
    Reflect.deleteProperty(current, key);
    await this.#db.execute(`UPDATE users SET meta = ? WHERE id = ? AND server = ?`, [JSON.stringify(current), id, server]);
  }

  /** Sincroniza o pushname no meta JSON do usuário. */
  async syncName(id: string, server: string, pushname: string, number: string): Promise<void> {
    const meta = await this.getMeta(id, server);
    await this.updateMeta(id, server, {
      name: {
        text: pushname, number,
        firstEdition: meta.name?.firstEdition ?? pushname,
        lastValue:    meta.name?.text ?? '',
        firstDate:    meta.name?.firstDate ?? Date.now(),
        lastDate:     Date.now(),
      },
    });
  }
}

export class GroupRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async findById(id: string, server = 'default'): Promise<GroupRecord | undefined> {
    return this.#db.queryOne<GroupRecord>('SELECT * FROM groups WHERE id = ? AND server = ?', [id, server]);
  }

  async upsert(id: string, server = 'default'): Promise<GroupRecord> {
    await this.#db.execute(`INSERT OR IGNORE INTO groups (id, server) VALUES (?, ?)`, [id, server]);
    return (await this.findById(id, server))!;
  }

  async update(id: string, server: string, fields: Partial<Omit<GroupRecord,'id'|'server'|'meta'|'created_at'|'updated_at'>>): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return;
    await this.#db.execute(
      `UPDATE groups SET ${entries.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ? AND server = ?`,
      [...entries.map(([,v]) => v as QueryParam), id, server]);
  }

  async getMeta(id: string, server = 'default'): Promise<GroupMeta> {
    const r = await this.findById(id, server);
    try { return JSON.parse(r?.meta ?? '{}') as GroupMeta; } catch { return {}; }
  }

  async updateMeta(id: string, server: string, meta: Partial<GroupMeta>): Promise<void> {
    const merged = deepMerge(await this.getMeta(id, server), meta);
    await this.#db.execute(`UPDATE groups SET meta = ? WHERE id = ? AND server = ?`, [JSON.stringify(merged), id, server]);
  }

  /** Alias legível para updateMeta. */
  async setMeta(id: string, server: string, meta: Partial<GroupMeta>): Promise<void> {
    return this.updateMeta(id, server, meta);
  }

  /** Remove uma chave de `meta` por completo (ex: `!mural limpar`). */
  async deleteMetaKey(id: string, server: string, key: keyof GroupMeta): Promise<void> {
    const current = await this.getMeta(id, server);
    Reflect.deleteProperty(current, key);
    await this.#db.execute(`UPDATE groups SET meta = ? WHERE id = ? AND server = ?`, [JSON.stringify(current), id, server]);
  }

  /** Retorna true se o grupo estiver marcado como ignorado (ignore_group = 1). */
  async isIgnored(id: string, server = 'default'): Promise<boolean> {
    const r = await this.#db.queryOne<{ ignore_group: number }>(
      'SELECT ignore_group FROM groups WHERE id = ? AND server = ?', [id, server],
    );
    return (r?.['ignore_group'] ?? 0) === 1;
  }

  /** Define ou remove o flag de ignorar o grupo. */
  async setIgnored(id: string, server: string, ignored: boolean): Promise<void> {
    await this.upsert(id, server);
    await this.update(id, server, { ignore_group: ignored ? 1 : 0 });
  }

  /** Retorna todos os grupos que têm uma feature específica ativa (coluna = 1). */
  async findByFeature(
    feature: 'leveling' | 'antilink' | 'welcome' | 'farewell' | 'antispam' | 'muteall',
    server = 'default',
  ): Promise<GroupRecord[]> {
    return this.#db.query<GroupRecord>(
      `SELECT * FROM groups WHERE ${feature} = 1 AND ignore_group = 0 AND server = ?`, [server],
    );
  }

  /** Todos os grupos não-ignorados. */
  async findAll(server = 'default'): Promise<GroupRecord[]> {
    return this.#db.query<GroupRecord>(`SELECT * FROM groups WHERE ignore_group = 0 AND server = ?`, [server]);
  }
}

export class LevelingRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async findByUserAndGroup(userId: string, groupId: string, server = 'default'): Promise<LevelingRecord | undefined> {
    return this.#db.queryOne<LevelingRecord>('SELECT * FROM leveling WHERE user_id = ? AND group_id = ? AND server = ?', [userId, groupId, server]);
  }

  async upsert(userId: string, groupId: string, server = 'default'): Promise<LevelingRecord> {
    await this.#db.execute(`INSERT OR IGNORE INTO leveling (user_id, group_id, server) VALUES (?, ?, ?)`, [userId, groupId, server]);
    return (await this.findByUserAndGroup(userId, groupId, server))!;
  }

  async addXp(userId: string, groupId: string, server: string, xp: number): Promise<void> {
    await this.#db.execute(
      `UPDATE leveling SET xp = xp + ?, messages = messages + 1 WHERE user_id = ? AND group_id = ? AND server = ?`,
      [xp, userId, groupId, server]);
  }

  async levelUp(userId: string, groupId: string, server: string, newLevel: number, mats: Partial<LevelingMaterials>): Promise<LevelingRecord> {
    await this.#db.transaction(async (tx) => {
      await tx.execute(`UPDATE leveling SET level = MAX(level, ?) WHERE user_id = ? AND group_id = ? AND server = ?`, [newLevel, userId, groupId, server]);
      const m = Object.entries(mats).filter(([, v]) => typeof v === 'number' && v !== 0);
      if (m.length > 0) await tx.execute(
        `UPDATE leveling SET ${m.map(([k]) => `${k} = ${k} + ?`).join(', ')} WHERE user_id = ? AND group_id = ? AND server = ?`,
        [...m.map(([,v]) => v as QueryParam), userId, groupId, server]);
    });
    return (await this.findByUserAndGroup(userId, groupId, server))!;
  }

  async topByGroup(groupId: string, server: string, limit = 10): Promise<LevelingRecord[]> {
    return this.#db.query<LevelingRecord>(`SELECT * FROM leveling WHERE group_id = ? AND server = ? ORDER BY xp DESC LIMIT ?`, [groupId, server, limit]);
  }

  /** Totais para o `!groupstats`; exige `leveling` ativo no grupo. */
  async groupStats(groupId: string, server: string): Promise<{
    memberCount: number; totalMessages: number; totalXp: number; lastActivityAt: number | null;
  }> {
    const row = await this.#db.queryOne<{ member_count: number; total_messages: number; total_xp: number; last_activity: number | null }>(
      `SELECT COUNT(*) as member_count, COALESCE(SUM(messages), 0) as total_messages,
              COALESCE(SUM(xp), 0) as total_xp, MAX(updated_at) as last_activity
       FROM leveling WHERE group_id = ? AND server = ?`,
      [groupId, server],
    );
    return {
      memberCount:    row?.member_count ?? 0,
      totalMessages:  row?.total_messages ?? 0,
      totalXp:        row?.total_xp ?? 0,
      lastActivityAt: row?.last_activity ?? null,
    };
  }
}

export class WarnRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async find(userId: string, groupId: string, server = 'default'): Promise<WarnRecord | undefined> {
    return this.#db.queryOne<WarnRecord>('SELECT * FROM warns WHERE user_id = ? AND group_id = ? AND server = ?', [userId, groupId, server]);
  }

  /** Adiciona aviso e retorna total após adição. */
  async add(userId: string, groupId: string, server: string, reason: string, warnedBy: string): Promise<number> {
    await this.#db.execute(
      `INSERT INTO warns (user_id, group_id, server, amount, reason, warned_by, last_time) VALUES (?, ?, ?, 1, ?, ?, strftime('%s','now'))
       ON CONFLICT(user_id, group_id, server) DO UPDATE SET amount = amount + 1, reason = excluded.reason, warned_by = excluded.warned_by, last_time = strftime('%s','now')`,
      [userId, groupId, server, reason, warnedBy]);
    return (await this.find(userId, groupId, server))?.amount ?? 1;
  }

  async remove(userId: string, groupId: string, server: string): Promise<number> {
    await this.#db.execute(`UPDATE warns SET amount = MAX(0, amount - 1) WHERE user_id = ? AND group_id = ? AND server = ?`, [userId, groupId, server]);
    return (await this.find(userId, groupId, server))?.amount ?? 0;
  }

  async reset(userId: string, groupId: string, server: string): Promise<void> {
    await this.#db.execute(`DELETE FROM warns WHERE user_id = ? AND group_id = ? AND server = ?`, [userId, groupId, server]);
  }

  async topByGroup(groupId: string, server: string, limit = 10): Promise<WarnRecord[]> {
    return this.#db.query<WarnRecord>(`SELECT * FROM warns WHERE group_id = ? AND server = ? AND amount > 0 ORDER BY amount DESC LIMIT ?`, [groupId, server, limit]);
  }
}

export class StatsRepository {
  readonly #db: IDatabase;
  readonly #cache = new Map<string, number>();
  constructor(db: IDatabase) { this.#db = db; }

  async increment(key: string, by = 1): Promise<void> {
    this.#cache.set(key, (this.#cache.get(key) ?? 0) + by);
    await this.#db.execute(
      `INSERT INTO stats (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = value + ?, updated_at = strftime('%s','now')`,
      [key, by, by]);
  }

  async get(key: string): Promise<number> {
    const c = this.#cache.get(key);
    if (c !== undefined) return c;
    const r = await this.#db.queryOne<{ value: number }>('SELECT value FROM stats WHERE key = ?', [key]);
    const v = r?.['value'] ?? 0;
    this.#cache.set(key, v);
    return v;
  }

  async getAll(): Promise<Record<string, number>> {
    const rows = await this.#db.query<{ key: string; value: number }>('SELECT key, value FROM stats ORDER BY key');
    return Object.fromEntries(rows.map((r) => [r['key'], r['value']]));
  }
}

export interface DialogueRow { id: number; response: string; weight: number; }

export class ExtendedDialogueRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async findResponse(trigger: string, lang: string, persona: string): Promise<DialogueRow | undefined> {
    return this.#db.queryOne<DialogueRow>(
      `SELECT id, response, weight FROM dialogues WHERE lang = ? AND trigger = ? AND personality = ? AND (ABS(RANDOM()) % 100) < weight ORDER BY RANDOM() LIMIT 1`,
      [lang, trigger, persona]);
  }

  async findFts(query: string, lang: string, persona: string): Promise<DialogueRow | undefined> {
    try {
      return await this.#db.queryOne<DialogueRow>(
        `SELECT d.id, d.response, d.weight FROM dialogues_fts JOIN dialogues d ON dialogues_fts.rowid = d.id WHERE dialogues_fts MATCH ? AND d.lang = ? AND d.personality = ? ORDER BY bm25(dialogues_fts), RANDOM() LIMIT 1`,
        [query, lang, persona]);
    } catch { return undefined; }
  }

  async incrementUses(id: number): Promise<void> {
    await this.#db.execute('UPDATE dialogues SET uses = uses + 1 WHERE id = ?', [id]);
  }

  async getPersonality(lang: string, persona: string): Promise<Record<string, unknown> | undefined> {
    return this.#db.queryOne('SELECT * FROM iris_personality WHERE lang = ? AND persona = ? LIMIT 1', [lang, persona]);
  }

  /** Busca resposta por similaridade - alias para findFts com fallback para findResponse. */
  async findSimilar(text: string, lang: string, persona = 'default'): Promise<DialogueRow | undefined> {
    return await this.findFts(text, lang, persona) ?? await this.findResponse(text, lang, persona);
  }

  /** Busca uma resposta aleatória de plugin por categoria + trigger + idioma. */
  async getPluginDialogue(category: string, trigger: string, lang = 'pt-BR'): Promise<string | null> {
    const row = await this.#db.queryOne<{ response: string }>(
      `SELECT response FROM dialogues
       WHERE category = ? AND trigger = ? AND lang = ?
       ORDER BY RANDOM() LIMIT 1`,
      [category, trigger, lang],
    );
    return row?.response ?? null;
  }

  /** Busca todas as respostas de uma categoria + trigger. */
  async getAllPluginDialogues(category: string, trigger: string | null = null, lang = 'pt-BR'): Promise<{ trigger: string; response: string }[]> {
    if (trigger !== null) {
      return this.#db.query<{ trigger: string; response: string }>(
        `SELECT trigger, response FROM dialogues
         WHERE category = ? AND trigger = ? AND lang = ? ORDER BY RANDOM()`,
        [category, trigger, lang],
      );
    }
    return this.#db.query<{ trigger: string; response: string }>(
      `SELECT trigger, response FROM dialogues
       WHERE category = ? AND lang = ? ORDER BY RANDOM()`,
      [category, lang],
    );
  }

  /** Retorna os triggers distintos de uma categoria (ex: categorias da forca). */
  async getCategoryTriggers(category: string, lang = 'pt-BR'): Promise<string[]> {
    const rows = await this.#db.query<{ trigger: string }>(
      `SELECT DISTINCT trigger FROM dialogues WHERE category = ? AND lang = ? ORDER BY trigger`,
      [category, lang],
    );
    return rows.map((r) => r.trigger);
  }

  async execute(sql: string, params?: QueryParam[]): Promise<void> { await this.#db.execute(sql, params); }
  async queryOne<T extends Record<string, unknown>>(sql: string, params?: QueryParam[]): Promise<T | undefined> { return this.#db.queryOne<T>(sql, params); }
  async transaction<T>(fn: (db: IDatabase) => Promise<T>): Promise<T> { return this.#db.transaction(fn); }
}

export interface BankRecord {
  id: string;
  coins: number;
  bank: number;
  diamond: number;
  rubi: number;
  gold: number;
  iron: number;
  stone: number;
  wood: number;
  meta: string;
  updated_at: number;
}

/** Repositório de banco e carteira. */
export class BankRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async findById(id: string, server = 'default'): Promise<BankRecord | undefined> {
    return this.#db.queryOne<BankRecord>(
      `SELECT id, coins, bank, diamond, rubi, gold, iron, stone, wood, meta, updated_at
       FROM users WHERE id = ? AND server = ?`,
      [id, server]);
  }

  async upsert(id: string, server = 'default'): Promise<BankRecord> {
    await this.#db.execute(`INSERT OR IGNORE INTO users (id, server) VALUES (?, ?)`, [id, server]);
    return (await this.findById(id, server))!;
  }

  /** Incrementa saldo de moedas (coins = banco geral). */
  async addCoins(id: string, server: string, amount: number): Promise<void> {
    await this.#db.execute(
      `UPDATE users SET coins = coins + ?, updated_at = strftime('%s','now') WHERE id = ? AND server = ?`,
      [amount, id, server]);
  }

  /** Transfere moedas para bank (poupança). */
  async deposit(id: string, server: string, amount: number): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE users SET coins = coins - ?, bank = bank + ?, updated_at = strftime('%s','now')
         WHERE id = ? AND server = ? AND coins >= ?`,
        [amount, amount, id, server, amount]);
    });
  }

  /** Retira do bank para coins. */
  async withdraw(id: string, server: string, amount: number): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE users SET bank = bank - ?, coins = coins + ?, updated_at = strftime('%s','now')
         WHERE id = ? AND server = ? AND bank >= ?`,
        [amount, amount, id, server, amount]);
    });
  }

  /** Remove entradas com ID inválido. */
  async purgeInvalid(): Promise<number> {
    const result = await this.#db.execute(
      `DELETE FROM users WHERE id NOT LIKE '%@s.whatsapp.net%' AND id NOT LIKE '%@lid%'`);
    return result.affectedRows;
  }

  /** Remove entradas inativas há mais de N dias. */
  async purgeStale(days = 30): Promise<number> {
    const cutoff = Math.floor(Date.now() / 1000) - days * 86400;
    const result = await this.#db.execute(
      `DELETE FROM users WHERE updated_at < ?`, [cutoff]);
    return result.affectedRows;
  }

  /** Top N usuários por moedas. */
  async topByCoins(server: string, limit = 10): Promise<BankRecord[]> {
    return this.#db.query<BankRecord>(
      `SELECT id, coins, bank, diamond, rubi, gold, iron, stone, wood, meta, updated_at
       FROM users WHERE server = ? ORDER BY coins DESC LIMIT ?`,
      [server, limit]);
  }
}

export interface PersonalRecord {
  id: string;
  server: string;
  meta: string;
  updated_at: number;
}

/** Repositório de dados pessoais do usuário (preferências, nome, idioma). */
export class PersonalRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async findById(id: string, server = 'default'): Promise<PersonalRecord | undefined> {
    return this.#db.queryOne<PersonalRecord>(
      `SELECT id, server, meta, updated_at FROM users WHERE id = ? AND server = ?`,
      [id, server]);
  }

  async upsert(id: string, server = 'default'): Promise<PersonalRecord> {
    await this.#db.execute(`INSERT OR IGNORE INTO users (id, server) VALUES (?, ?)`, [id, server]);
    return (await this.findById(id, server))!;
  }

  async updateMeta(id: string, server: string, patch: Record<string, unknown>): Promise<void> {
    // Merge do JSON existente com o patch - preserva campos não mencionados
    const row = await this.findById(id, server);
    let current: Record<string, unknown> = {};
    try { current = JSON.parse(row?.meta ?? '{}') as Record<string, unknown>; } catch { /* ignore */ }
    const merged = { ...current, ...patch };
    await this.#db.execute(
      `UPDATE users SET meta = ?, updated_at = strftime('%s','now') WHERE id = ? AND server = ?`,
      [JSON.stringify(merged), id, server]);
  }

  async getMeta(id: string, server = 'default'): Promise<Record<string, unknown>> {
    const row = await this.findById(id, server);
    try { return JSON.parse(row?.meta ?? '{}') as Record<string, unknown>; } catch { return {}; }
  }
}

export interface ShopItemRecord { id: string; name: string; description: string; price: number; category: string; active: number; }
export interface InventoryRecord { user_id: string; item_id: string; quantity: number; }

export class ShopRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async listItems(activeOnly = true): Promise<ShopItemRecord[]> {
    const sql = activeOnly
      ? `SELECT * FROM shop_items WHERE active = 1 ORDER BY category, price`
      : `SELECT * FROM shop_items ORDER BY category, price`;
    return this.#db.query<ShopItemRecord>(sql);
  }

  async findItem(id: string): Promise<ShopItemRecord | undefined> {
    return this.#db.queryOne<ShopItemRecord>(`SELECT * FROM shop_items WHERE id = ?`, [id]);
  }

  async getUserInventory(userId: string): Promise<InventoryRecord[]> {
    return this.#db.query<InventoryRecord>(
      `SELECT * FROM inventories WHERE user_id = ? AND quantity > 0`, [userId]);
  }

  async addToInventory(userId: string, itemId: string, qty = 1): Promise<void> {
    await this.#db.execute(
      `INSERT INTO inventories (user_id, item_id, quantity) VALUES (?, ?, ?)
       ON CONFLICT(user_id, item_id) DO UPDATE SET quantity = quantity + ?`,
      [userId, itemId, qty, qty]);
  }

  async removeFromInventory(userId: string, itemId: string, qty = 1): Promise<boolean> {
    const result = await this.#db.execute(
      `UPDATE inventories SET quantity = quantity - ? WHERE user_id = ? AND item_id = ? AND quantity >= ?`,
      [qty, userId, itemId, qty]);
    return result.affectedRows > 0;
  }
}

/** Repositório de strings de UI fixas do sistema. */
export class SystemUiRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  /** Busca uma string de UI pelo domain+key+lang. */
  async get(domain: string, key: string, vars: Record<string, string> = {}, lang = 'pt-BR'): Promise<string | null> {
    let row = await this.#db.queryOne<{ value: string }>(
      `SELECT value FROM system_ui WHERE domain = ? AND key = ? AND lang = ? LIMIT 1`,
      [domain, key, lang],
    );
    // Fallback para pt-BR
    if (row == null && lang !== 'pt-BR') {
      row = await this.#db.queryOne<{ value: string }>(
        `SELECT value FROM system_ui WHERE domain = ? AND key = ? AND lang = 'pt-BR' LIMIT 1`,
        [domain, key],
      );
    }
    if (row == null) return null;
    return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, v), row.value);
  }

  /** Busca uma string de UI com fallback para um valor padrão. */
  async getOrDefault(domain: string, key: string, fallback: string, vars: Record<string, string> = {}, lang = 'pt-BR'): Promise<string> {
    return (await this.get(domain, key, vars, lang)) ?? fallback;
  }

  /** Retorna todos os textos de um domain por idioma. */
  async getDomain(domain: string, lang = 'pt-BR'): Promise<Record<string, string>> {
    const rows = await this.#db.query<{ key: string; value: string }>(
      `SELECT key, value FROM system_ui WHERE domain = ? AND lang = ? ORDER BY key`,
      [domain, lang],
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  /** Upsert de uma string de UI (usado por scripts de migração). */
  async set(domain: string, key: string, value: string, lang = 'pt-BR'): Promise<void> {
    await this.#db.execute(
      `INSERT INTO system_ui (domain, key, lang, value)
       VALUES (?, ?, ?, ?)
       ON CONFLICT (domain, key, lang) DO UPDATE SET value = excluded.value`,
      [domain, key, lang, value],
    );
  }

  /** Lista todos os idiomas disponíveis para um domain+key. */
  async listLanguages(domain: string, key: string): Promise<string[]> {
    const rows = await this.#db.query<{ lang: string }>(
      `SELECT lang FROM system_ui WHERE domain = ? AND key = ? ORDER BY lang`,
      [domain, key],
    );
    return rows.map((r) => r.lang);
  }
}

export interface GiveawayRecord {
  id: string; group_id: string; prize: string; participants: string;
  winner: string | null; ends_at: number; created_by: string; created_at: number;
}

export class GiveawayRepository {
  readonly #db: IDatabase;
  constructor(db: IDatabase) { this.#db = db; }

  async create(record: Omit<GiveawayRecord, 'created_at'>): Promise<void> {
    await this.#db.execute(
      `INSERT INTO giveaways (id, group_id, prize, participants, winner, ends_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [record.id, record.group_id, record.prize, record.participants, record.winner ?? null, record.ends_at, record.created_by]);
  }

  async findActive(groupId: string): Promise<GiveawayRecord[]> {
    return this.#db.query<GiveawayRecord>(
      `SELECT * FROM giveaways WHERE group_id = ? AND winner IS NULL AND ends_at > strftime('%s','now') ORDER BY ends_at`,
      [groupId]);
  }

  async findExpired(): Promise<GiveawayRecord[]> {
    return this.#db.query<GiveawayRecord>(
      `SELECT * FROM giveaways WHERE winner IS NULL AND ends_at <= strftime('%s','now')`);
  }

  async addParticipant(id: string, userId: string): Promise<boolean> {
    const row = await this.#db.queryOne<GiveawayRecord>(`SELECT participants FROM giveaways WHERE id = ?`, [id]);
    if (row == null) return false;
    let participants: string[] = [];
    try { participants = JSON.parse(row.participants) as string[]; } catch { /* ignore */ }
    if (participants.includes(userId)) return false;
    participants.push(userId);
    await this.#db.execute(`UPDATE giveaways SET participants = ? WHERE id = ?`, [JSON.stringify(participants), id]);
    return true;
  }

  async setWinner(id: string, winner: string): Promise<void> {
    await this.#db.execute(`UPDATE giveaways SET winner = ? WHERE id = ?`, [winner, id]);
  }

  async delete(id: string): Promise<void> {
    await this.#db.execute(`DELETE FROM giveaways WHERE id = ?`, [id]);
  }
}

/** Repositório de configuração global do bot (tabela bot_config). */
export class BotConfigRepository {
  readonly #db: IDatabase;
  readonly #cache = new Map<string, { value: string; ts: number }>();
  readonly #TTL   = 5_000; // 5s cache — rápido mas não stale para sempre

  constructor(db: IDatabase) { this.#db = db; }

  async get(key: string, fallback = ''): Promise<string> {
    const hit = this.#cache.get(key);
    if (hit != null && Date.now() - hit.ts < this.#TTL) return hit.value;

    const row = await this.#db.queryOne<{ value: string }>(
      `SELECT value FROM bot_config WHERE key = ?`, [key],
    );
    const value = row?.value ?? fallback;
    this.#cache.set(key, { value, ts: Date.now() });
    return value;
  }

  async getBool(key: string, fallback = false): Promise<boolean> {
    const v = await this.get(key, String(fallback));
    return v === 'true' || v === '1';
  }

  async getInt(key: string, fallback = 0): Promise<number> {
    const v = await this.get(key, String(fallback));
    const n = parseInt(v, 10); return Number.isNaN(n) ? fallback : n;
  }

  async set(key: string, value: string): Promise<void> {
    await this.#db.execute(
      `INSERT INTO bot_config (key, value) VALUES (?,?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value,
       updated_at=strftime('%s','now')`,
      [key, value],
    );
    this.#cache.set(key, { value, ts: Date.now() });
  }

  async setBool(key: string, value: boolean): Promise<void> {
    return this.set(key, value ? 'true' : 'false');
  }

  async setInt(key: string, value: number): Promise<void> {
    return this.set(key, String(value));
  }

  async getAll(): Promise<Record<string, string>> {
    const rows = await this.#db.query<{ key: string; value: string }>(
      `SELECT key, value FROM bot_config ORDER BY key`,
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  invalidate(key: string): void { this.#cache.delete(key); }
  invalidateAll(): void         { this.#cache.clear(); }
}
