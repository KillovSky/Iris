// Migra os bancos SQLite da Íris ESM (1.x, colunas `data JSONB`) para o schema normalizado da Íris
// TypeScript 2.0.

import Database from 'better-sqlite3';
import { existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT      = resolve(__dirname, '..');

/** Formata número com separador de milhar para logs. */
const fmt = (n: number): string => n.toLocaleString('pt-BR');

/** Cria backup `.bak` antes de modificar o banco de destino. */
function backupDb(targetPath: string): void {
  if (!existsSync(targetPath)) return;
  const bakPath = targetPath.replace(extname(targetPath), '.bak');
  copyFileSync(targetPath, bakPath);
  console.log(`  ✔ Backup criado: ${basename(bakPath)}`);
}

/** Tenta fazer parse de JSON de forma segura. */
function safeParse<T = Record<string, unknown>>(raw: string | null | undefined): T | null {
  if (!raw || typeof raw !== 'string') return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

/** Extrai número inteiro de um campo JSON, com fallback. */
function int(obj: Record<string, unknown>, key: string, fallback = 0): number {
  const v = obj[key];
  if (typeof v === 'number') return Math.max(0, Math.floor(v));
  if (typeof v === 'string') { const n = parseInt(v, 10); return isNaN(n) ? fallback : Math.max(0, n); }
  return fallback;
}

/** Linha da tabela `personal` legada. */
interface LegacyPersonal { id: string; data: string; }

/** Linha da tabela `groups` legada. */
interface LegacyGroup { id: string; data: string; }

/** Linha da tabela `leveling` legada. */
interface LegacyLeveling { user: string; chat: string; data: string; }

/** Linha da tabela `banks` legada. */
interface LegacyBank { id: string; data: string; }

/** Linha de qualquer tabela de diálogos legada (`{lang}`). */
interface LegacyDialogue { task: string; name: string; data: string; }

/** Formato do `data` da tabela `personal` legada. */
function parsePersonalData(raw: string): {
  meta: string;
  ban: 0 | 1;
  vip: 0 | 1;
  moderator: 0 | 1;
} {
  const d = safeParse(raw) ?? {};
  const name     = (d['name']     as Record<string, unknown> | undefined) ?? {};
  const language = (d['language'] as Record<string, unknown> | undefined) ?? {};
  const banData  = (d['ban']      as Record<string, unknown> | undefined) ?? {};
  const vipData  = (d['vip']      as Record<string, unknown> | undefined) ?? {};

  const meta = {
    name: {
      text:         String(name['text'] ?? 'default'),
      number:       String(name['number'] ?? '0'),
      firstEdition: String(name['firstEdition'] ?? name['text'] ?? 'default'),
      lastValue:    String(name['lastValue'] ?? ''),
      firstDate:    int(name, 'firstDate'),
      lastDate:     int(name, 'lastDate'),
    },
    language: {
      enable: Boolean(language['enable']),
      text:   String(language['text'] ?? 'pt-BR'),
    },
    ban: {
      enable:   Boolean(banData['enable']),
      reason:   String(banData['reason'] ?? ''),
      bannedBy: String(banData['bannedBy'] ?? ''),
      bannedAt: int(banData, 'bannedAt'),
    },
    vip: {
      enable:    Boolean(vipData['enable']),
      expiry:    int(vipData, 'expiry'),
      grantedBy: String(vipData['grantedBy'] ?? ''),
    },
  };

  return {
    meta:      JSON.stringify(meta),
    ban:       banData['enable']  ? 1 : 0,
    vip:       vipData['enable']  ? 1 : 0,
    moderator: 0, // moderador é definido por grupo no legado
  };
}

/** Formato do `data` da tabela `groups` legada. */
function parseGroupData(raw: string): {
  antilink: 0 | 1; welcome: 0 | 1; farewell: 0 | 1; antispam: 0 | 1;
  muteall: 0 | 1; leveling: 0 | 1; lang: string; prefix: string; meta: string;
} {
  const d = safeParse(raw) ?? {};

  const antilink    = (d['antilink']    as Record<string, unknown> | undefined) ?? {};
  const antispam    = (d['antispam']    as Record<string, unknown> | undefined) ?? {};
  const welcome     = (d['welcome']     as Record<string, unknown> | undefined) ?? {};
  const farewell    = (d['farewell']    as Record<string, unknown> | undefined) ?? {};
  const leveling    = (d['leveling']    as Record<string, unknown> | undefined) ?? {};
  const prefix      = (d['prefix']      as Record<string, unknown> | undefined) ?? {};
  const language    = (d['language']    as Record<string, unknown> | undefined) ?? {};
  const vips        = (d['vips']        as Record<string, unknown> | undefined) ?? {};
  const mods        = (d['mods']        as Record<string, unknown> | undefined) ?? {};
  const spy         = (d['spy']         as Record<string, unknown> | undefined) ?? {};
  const autostickers= (d['autostickers']as Record<string, unknown> | undefined) ?? {};
  const ephemeral   = (d['ephemeral']   as Record<string, unknown> | undefined) ?? {};
  const name        = (d['name']        as Record<string, unknown> | undefined) ?? {};

  const meta = {
    antilink:    { enable: Boolean(antilink['enable']), mode: String(antilink['mode'] ?? 'warn'), whitelist: (antilink['whitelist'] as string[] | undefined) ?? [] },
    antispam:    { enable: Boolean(antispam['enable']), limit: int(antispam, 'limit', 5), ban: Boolean(antispam['ban']), mute: Boolean(antispam['mute']) },
    welcome:     { enable: Boolean(welcome['enable']),  text: String(welcome['text'] ?? ''), media: String(welcome['media'] ?? '') },
    farewell:    { enable: Boolean(farewell['enable']), text: String(farewell['text'] ?? ''), media: String(farewell['media'] ?? '') },
    leveling:    { enable: Boolean(leveling['enable'] ?? true), limit: int(leveling, 'limit', 100) },
    prefix:      { enable: Boolean(prefix['enable']), values: (prefix['values'] as string[] | undefined) ?? ['!'] },
    language:    { enable: Boolean(language['enable']), text: String(language['text'] ?? 'pt-BR') },
    vips:        { enable: Boolean(vips['enable']), values: (vips['values'] as string[] | undefined) ?? [] },
    mods:        { enable: Boolean(mods['enable']), values: (mods['values'] as string[] | undefined) ?? [] },
    spy:         { enable: Boolean(spy['enable']) },
    autostickers:{ enable: Boolean(autostickers['enable']) },
    ephemeral:   { enable: Boolean(ephemeral['enable']), seconds: int(ephemeral, 'seconds', 86400) },
    name:        { text: String(name['text'] ?? '') },
  };

  const prefixValues = (prefix['values'] as string[] | undefined) ?? [];
  const firstPrefix  = prefixValues[0] ?? '!';
  const lang         = language['enable'] ? String(language['text'] ?? 'pt-BR') : 'pt-BR';

  return {
    antilink:  antilink['enable']    ? 1 : 0,
    welcome:   welcome['enable']     ? 1 : 0,
    farewell:  farewell['enable']    ? 1 : 0,
    antispam:  antispam['enable']    ? 1 : 0,
    muteall:   0,
    leveling:  (leveling['enable'] ?? true) ? 1 : 0,
    lang,
    prefix:    firstPrefix,
    meta:      JSON.stringify(meta),
  };
}

/** Formato do `data` da tabela `leveling` legada. */
function parseLevelingData(raw: string): {
  xp: number; level: number; messages: number;
  coins: number; diamond: number; rubi: number;
  gold: number; iron: number; stone: number; wood: number;
} {
  const d = safeParse(raw) ?? {};
  return {
    xp:       int(d, 'xp'),
    level:    Math.max(1, int(d, 'level', 1)),
    messages: int(d, 'messages'),
    coins:    int(d, 'coin'),   // legado usa 'coin', novo usa 'coins'
    diamond:  int(d, 'diamond'),
    rubi:     int(d, 'rubi'),
    gold:     int(d, 'gold'),
    iron:     int(d, 'iron'),
    stone:    int(d, 'stone'),
    wood:     int(d, 'wood'),
  };
}

/** Formato do `data` da tabela `banks` legada. */
function parseBankData(raw: string): {
  bank: number; diamond: number; rubi: number;
  gold: number; iron: number; stone: number; wood: number;
} {
  const d = safeParse(raw) ?? {};
  return {
    bank:    int(d, 'coin'),
    diamond: int(d, 'diamond'),
    rubi:    int(d, 'rubi'),
    gold:    int(d, 'gold'),
    iron:    int(d, 'iron'),
    stone:   int(d, 'stone'),
    wood:    int(d, 'wood'),
  };
}

/**
 * Converte o nome da tabela de idioma legado (ex: 'pt', 'en', 'jp') para o código BCP-47 usado pelo
 * novo schema.
 */
const LANG_MAP: Record<string, string> = {
  pt:  'pt-BR', en:  'en-US', es:  'es-ES', de:  'de-DE',
  fr:  'fr-FR', it:  'it-IT', ru:  'ru-RU', jp:  'ja-JP',
  ar:  'ar-SA', hi:  'hi-IN', id:  'id-ID', ms:  'ms-MY',
  lat: 'la-LA',
};

function mapLang(raw: string): string {
  return LANG_MAP[raw.toLowerCase()] ?? raw;
}

interface MigrationStats {
  users:       { migrated: number; skipped: number; errors: number };
  groups:      { migrated: number; skipped: number; errors: number };
  leveling:    { migrated: number; skipped: number; errors: number };
  bank:        { migrated: number; skipped: number; errors: number };
  dialogues:   { migrated: number; skipped: number; errors: number };
}

/** Migra o banco `general.db` legado para o novo schema. */
function migrateGeneral(
  srcPath: string,
  dstPath: string,
  dryRun: boolean,
  stats: MigrationStats,
): void {
  console.log('\n📦  Migrando general.db...');

  if (!existsSync(srcPath)) {
    console.log(`  ⚠ Arquivo não encontrado: ${srcPath} - pulando.`);
    return;
  }

  const src = new Database(srcPath, { readonly: true });

  if (!dryRun) {
    mkdirSync(dirname(dstPath), { recursive: true });
    backupDb(dstPath);
  }

  const dst = dryRun
    ? new Database(':memory:')
    : new Database(dstPath);

  // Aplica o mesmo schema do SqlPlugin (simplificado - sem STRICT para compatibilidade)
  dst.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT NOT NULL, server TEXT NOT NULL DEFAULT 'default',
      xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1,
      messages INTEGER NOT NULL DEFAULT 0, coins INTEGER NOT NULL DEFAULT 0,
      bank INTEGER NOT NULL DEFAULT 0, diamond INTEGER NOT NULL DEFAULT 0,
      rubi INTEGER NOT NULL DEFAULT 0, gold INTEGER NOT NULL DEFAULT 0,
      iron INTEGER NOT NULL DEFAULT 0, stone INTEGER NOT NULL DEFAULT 0,
      wood INTEGER NOT NULL DEFAULT 0, ban INTEGER NOT NULL DEFAULT 0,
      vip INTEGER NOT NULL DEFAULT 0, moderator INTEGER NOT NULL DEFAULT 0,
      meta TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
      PRIMARY KEY (id, server)
    );
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT NOT NULL, server TEXT NOT NULL DEFAULT 'default',
      antilink INTEGER NOT NULL DEFAULT 0, welcome INTEGER NOT NULL DEFAULT 0,
      farewell INTEGER NOT NULL DEFAULT 0, antispam INTEGER NOT NULL DEFAULT 0,
      muteall INTEGER NOT NULL DEFAULT 0, leveling INTEGER NOT NULL DEFAULT 1,
      lang TEXT NOT NULL DEFAULT 'pt-BR', prefix TEXT NOT NULL DEFAULT '!',
      meta TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
      PRIMARY KEY (id, server)
    );
    CREATE TABLE IF NOT EXISTS leveling (
      user_id TEXT NOT NULL, group_id TEXT NOT NULL DEFAULT 'global',
      server TEXT NOT NULL DEFAULT 'default',
      xp INTEGER NOT NULL DEFAULT 0, level INTEGER NOT NULL DEFAULT 1,
      messages INTEGER NOT NULL DEFAULT 0, coins INTEGER NOT NULL DEFAULT 0,
      diamond INTEGER NOT NULL DEFAULT 0, rubi INTEGER NOT NULL DEFAULT 0,
      gold INTEGER NOT NULL DEFAULT 0, iron INTEGER NOT NULL DEFAULT 0,
      stone INTEGER NOT NULL DEFAULT 0, wood INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
      PRIMARY KEY (user_id, group_id, server)
    );
  `);

  // personal → users

  const srcPersonal = src.prepare<[], LegacyPersonal>(
    'SELECT id, data FROM personal WHERE id IS NOT NULL',
  ).all();

  console.log(`  personal: ${fmt(srcPersonal.length)} linhas encontradas`);

  const upsertUser = dst.prepare(`
    INSERT INTO users (id, server, ban, vip, moderator, meta)
    VALUES (?, 'default', ?, ?, ?, ?)
    ON CONFLICT(id, server) DO UPDATE SET
      ban      = excluded.ban,
      vip      = excluded.vip,
      moderator= excluded.moderator,
      meta     = excluded.meta,
      updated_at = unixepoch()
  `);

  const txPersonal = dst.transaction(() => {
    for (const row of srcPersonal) {
      try {
        const parsed = parsePersonalData(row.data);
        upsertUser.run(row.id, parsed.ban, parsed.vip, parsed.moderator, parsed.meta);
        stats.users.migrated++;
      } catch (e) {
        console.warn(`    ⚠ personal[${row.id}]: ${String(e)}`);
        stats.users.errors++;
      }
    }
  });

  if (!dryRun) txPersonal();
  else { for (const row of srcPersonal) { try { parsePersonalData(row.data); stats.users.migrated++; } catch { stats.users.errors++; } } }

  // banks → users (merge)

  const hasBanks = src.prepare(
    "SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='banks'",
  ).get() as { c: number };

  if (hasBanks.c > 0) {
    const srcBanks = src.prepare<[], LegacyBank>(
      'SELECT id, data FROM banks WHERE id IS NOT NULL',
    ).all();

    console.log(`  banks:    ${fmt(srcBanks.length)} linhas encontradas`);

    const mergeBank = dst.prepare(`
      INSERT INTO users (id, server, bank, diamond, rubi, gold, iron, stone, wood)
      VALUES (?, 'default', ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id, server) DO UPDATE SET
        bank    = bank + excluded.bank,
        diamond = diamond + excluded.diamond,
        rubi    = rubi + excluded.rubi,
        gold    = gold + excluded.gold,
        iron    = iron + excluded.iron,
        stone   = stone + excluded.stone,
        wood    = wood + excluded.wood,
        updated_at = unixepoch()
    `);

    const txBank = dst.transaction(() => {
      for (const row of srcBanks) {
        try {
          const b = parseBankData(row.data);
          mergeBank.run(row.id, b.bank, b.diamond, b.rubi, b.gold, b.iron, b.stone, b.wood);
          stats.bank.migrated++;
        } catch (e) {
          console.warn(`    ⚠ banks[${row.id}]: ${String(e)}`);
          stats.bank.errors++;
        }
      }
    });

    if (!dryRun) txBank();
    else { for (const row of srcBanks) { try { parseBankData(row.data); stats.bank.migrated++; } catch { stats.bank.errors++; } } }
  }

  // groups → groups

  const srcGroups = src.prepare<[], LegacyGroup>(
    'SELECT id, data FROM groups WHERE id IS NOT NULL',
  ).all();

  console.log(`  groups:   ${fmt(srcGroups.length)} linhas encontradas`);

  const upsertGroup = dst.prepare(`
    INSERT INTO groups (id, server, antilink, welcome, farewell, antispam, muteall, leveling, lang, prefix, meta)
    VALUES (?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id, server) DO UPDATE SET
      antilink = excluded.antilink, welcome  = excluded.welcome,
      farewell = excluded.farewell, antispam = excluded.antispam,
      leveling = excluded.leveling, lang = excluded.lang,
      prefix   = excluded.prefix,  meta = excluded.meta,
      updated_at = unixepoch()
  `);

  const txGroups = dst.transaction(() => {
    for (const row of srcGroups) {
      try {
        const g = parseGroupData(row.data);
        upsertGroup.run(row.id, g.antilink, g.welcome, g.farewell, g.antispam, g.muteall, g.leveling, g.lang, g.prefix, g.meta);
        stats.groups.migrated++;
      } catch (e) {
        console.warn(`    ⚠ groups[${row.id}]: ${String(e)}`);
        stats.groups.errors++;
      }
    }
  });

  if (!dryRun) txGroups();
  else { for (const row of srcGroups) { try { parseGroupData(row.data); stats.groups.migrated++; } catch { stats.groups.errors++; } } }

  // leveling → leveling

  const srcLeveling = src.prepare<[], LegacyLeveling>(
    'SELECT user, chat, data FROM leveling WHERE user IS NOT NULL AND chat IS NOT NULL',
  ).all();

  console.log(`  leveling: ${fmt(srcLeveling.length)} linhas encontradas`);

  const upsertLeveling = dst.prepare(`
    INSERT INTO leveling (user_id, group_id, server, xp, level, messages, coins, diamond, rubi, gold, iron, stone, wood)
    VALUES (?, ?, 'default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, group_id, server) DO UPDATE SET
      xp       = xp + excluded.xp,
      level    = MAX(level, excluded.level),
      messages = messages + excluded.messages,
      coins    = coins + excluded.coins,
      diamond  = diamond + excluded.diamond,
      rubi     = rubi + excluded.rubi,
      gold     = gold + excluded.gold,
      iron     = iron + excluded.iron,
      stone    = stone + excluded.stone,
      wood     = wood + excluded.wood,
      updated_at = unixepoch()
  `);

  const txLeveling = dst.transaction(() => {
    for (const row of srcLeveling) {
      try {
        const lv = parseLevelingData(row.data);
        upsertLeveling.run(
          row.user, row.chat,
          lv.xp, lv.level, lv.messages, lv.coins,
          lv.diamond, lv.rubi, lv.gold, lv.iron, lv.stone, lv.wood,
        );
        stats.leveling.migrated++;
      } catch (e) {
        console.warn(`    ⚠ leveling[${row.user}/${row.chat}]: ${String(e)}`);
        stats.leveling.errors++;
      }
    }
  });

  if (!dryRun) txLeveling();
  else { for (const row of srcLeveling) { try { parseLevelingData(row.data); stats.leveling.migrated++; } catch { stats.leveling.errors++; } } }

  src.close();
  if (!dryRun) dst.close();

  console.log(`  ✅ general.db concluído.`);
}

/** Migra o banco `dialogues.db` legado para o novo schema. */
function migrateDialogues(
  srcPath: string,
  dstPath: string,
  dryRun: boolean,
  stats: MigrationStats,
): void {
  console.log('\n💬  Migrando dialogues.db...');

  if (!existsSync(srcPath)) {
    console.log(`  ⚠ Arquivo não encontrado: ${srcPath} - pulando.`);
    return;
  }

  const src = new Database(srcPath, { readonly: true });

  // Obtém lista de tabelas - cada uma é um idioma (pt, en, es, ...)
  const tables = (src.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  ).all() as Array<{ name: string }>).map((r) => r.name);

  if (tables.length === 0) {
    console.log('  ⚠ Nenhuma tabela de idioma encontrada no dialogues.db legado.');
    src.close();
    return;
  }

  console.log(`  Tabelas encontradas: ${tables.join(', ')}`);

  if (!dryRun) {
    mkdirSync(dirname(dstPath), { recursive: true });
    backupDb(dstPath);
  }

  const dst = dryRun
    ? new Database(':memory:')
    : new Database(dstPath);

  // Schema mínimo - compatível com o dialogue-schema.ts completo
  dst.exec(`
    CREATE TABLE IF NOT EXISTS dialogues (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger     TEXT    NOT NULL COLLATE NOCASE,
      response    TEXT    NOT NULL,
      lang        TEXT    NOT NULL DEFAULT 'pt-BR',
      category    TEXT    NOT NULL DEFAULT 'general',
      personality TEXT    NOT NULL DEFAULT 'default',
      weight      INTEGER NOT NULL DEFAULT 50,
      source      TEXT    NOT NULL DEFAULT 'legacy',
      uses        INTEGER NOT NULL DEFAULT 0,
      created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX IF NOT EXISTS idx_dialogues_trigger
      ON dialogues (lang, trigger, personality);
  `);

  const insertDialogue = dst.prepare(`
    INSERT INTO dialogues (trigger, response, lang, category, personality, weight, source)
    VALUES (?, ?, ?, ?, 'default', 50, 'legacy')
  `);

  // Verifica se já existe par idêntico (idempotência)
  const checkExists = dst.prepare(`
    SELECT COUNT(*) as c FROM dialogues
    WHERE lang = ? AND trigger = ? AND response = ? AND source = 'legacy'
  `);

  for (const tableName of tables) {
    const lang = mapLang(tableName);

    // Verifica se a tabela tem as colunas esperadas
    const colInfo = src.pragma(`table_info(${tableName})`) as Array<{ name: string }>;
    const colNames = new Set(colInfo.map((c) => c.name.toLowerCase()));
    const hasRequiredCols = colNames.has('task') && colNames.has('name') && colNames.has('data');

    if (!hasRequiredCols) {
      console.warn(`  ⚠ Tabela '${tableName}' sem colunas task/name/data - pulando.`);
      stats.dialogues.skipped++;
      continue;
    }

    let rows: LegacyDialogue[];
    try {
      rows = src.prepare<[], LegacyDialogue>(
        `SELECT task, name, data FROM "${tableName}" WHERE data IS NOT NULL AND data != ''`,
      ).all();
    } catch (e) {
      console.warn(`  ⚠ Erro ao ler tabela '${tableName}': ${String(e)}`);
      stats.dialogues.errors++;
      continue;
    }

    console.log(`  [${tableName}→${lang}] ${fmt(rows.length)} linhas`);

    const txLang = dst.transaction(() => {
      for (const row of rows) {
        try {
          const trigger  = row.name.trim().toLowerCase();
          const response = row.data.trim();
          const category = row.task.trim().toLowerCase() || 'general';

          if (!trigger || !response) { stats.dialogues.skipped++; continue; }

          // Idempotência: não duplica entrada já existente
          const exists = (checkExists.get(lang, trigger, response) as { c: number }).c;
          if (exists > 0) { stats.dialogues.skipped++; continue; }

          insertDialogue.run(trigger, response, lang, category);
          stats.dialogues.migrated++;
        } catch (e) {
          console.warn(`    ⚠ dialogue[${tableName}/${row.name}]: ${String(e)}`);
          stats.dialogues.errors++;
        }
      }
    });

    if (!dryRun) txLang();
    else {
      // Dry-run: conta sem escrever
      for (const row of rows) {
        if (row.name?.trim() && row.data?.trim()) stats.dialogues.migrated++;
        else stats.dialogues.skipped++;
      }
    }
  }

  src.close();
  if (!dryRun) dst.close();

  console.log(`  ✅ dialogues.db concluído.`);
}

function parseArgs(): {
  dryRun:          boolean;
  legacyGeneral:   string;
  legacyDialogues: string;
  targetGeneral:   string;
  targetDialogues: string;
} {
  const argv = process.argv.slice(2);
  const get  = (flag: string): string | undefined => {
    const idx = argv.indexOf(flag);
    return idx !== -1 ? argv[idx + 1] : undefined;
  };

  return {
    dryRun:          argv.includes('--dry-run'),
    legacyGeneral:   get('--legacy-general')   ?? resolve(ROOT, 'IRIS_LEGADO_ESM', 'lib', 'Databases', 'Informations', 'general.db'),
    legacyDialogues: get('--legacy-dialogues') ?? resolve(ROOT, 'IRIS_LEGADO_ESM', 'lib', 'Databases', 'Informations', 'dialogues.db'),
    targetGeneral:   get('--target-general')   ?? resolve(ROOT, 'databases', 'general.db'),
    targetDialogues: get('--target-dialogues') ?? resolve(ROOT, 'databases', 'dialogues.db'),
  };
}

(async () => {
  const args = parseArgs();

  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║  Íris - Migração de Banco Legado ESM → TS v2     ║');
  console.log('╚══════════════════════════════════════════════════╝');

  if (args.dryRun) {
    console.log('\n  ⚡ MODO DRY-RUN - nenhum arquivo será modificado.\n');
  }

  console.log(`\n  Origem  general:   ${args.legacyGeneral}`);
  console.log(`  Origem  dialogues: ${args.legacyDialogues}`);
  console.log(`  Destino general:   ${args.targetGeneral}`);
  console.log(`  Destino dialogues: ${args.targetDialogues}`);

  const stats: MigrationStats = {
    users:     { migrated: 0, skipped: 0, errors: 0 },
    groups:    { migrated: 0, skipped: 0, errors: 0 },
    leveling:  { migrated: 0, skipped: 0, errors: 0 },
    bank:      { migrated: 0, skipped: 0, errors: 0 },
    dialogues: { migrated: 0, skipped: 0, errors: 0 },
  };

  try {
    migrateGeneral(args.legacyGeneral, args.targetGeneral, args.dryRun, stats);
    migrateDialogues(args.legacyDialogues, args.targetDialogues, args.dryRun, stats);

    // Relatório final
    console.log('\n');
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║  Relatório de Migração                           ║');
    console.log('╠══════════════════════════════════════════════════╣');

    const pad = (s: string, n = 10): string => s.padStart(n);
    const row = (label: string, s: { migrated: number; skipped: number; errors: number }): void => {
      const status = s.errors > 0 ? '⚠' : '✔';
      console.log(`║  ${status} ${label.padEnd(12)} migrados: ${pad(fmt(s.migrated))}  erros: ${pad(fmt(s.errors), 6)}  ║`);
    };

    row('users',     stats.users);
    row('groups',    stats.groups);
    row('leveling',  stats.leveling);
    row('bank',      stats.bank);
    row('dialogues', stats.dialogues);

    const totalMigrated = Object.values(stats).reduce((a, s) => a + s.migrated, 0);
    const totalErrors   = Object.values(stats).reduce((a, s) => a + s.errors,   0);

    console.log('╠══════════════════════════════════════════════════╣');
    console.log(`║  Total migrados : ${fmt(totalMigrated).padStart(10)}                        ║`);
    console.log(`║  Total erros    : ${fmt(totalErrors).padStart(10)}                        ║`);
    console.log('╚══════════════════════════════════════════════════╝');

    if (args.dryRun) {
      console.log('\n  ℹ  Execute sem --dry-run para aplicar a migração.');
    } else {
      console.log('\n  ✅ Migração concluída. Backups (.bak) disponíveis se necessário.');
    }

    process.exit(totalErrors > 0 ? 1 : 0);
  } catch (err) {
    console.error('\n  ❌ Erro fatal durante a migração:', err);
    process.exit(1);
  }
})();
