// Loja da Íris - catálogo, compra, venda, inventário e conversão de materiais.
//
// Subcomandos:
//   !shop / !loja                     → catálogo de itens disponíveis
//   !shop buy <item> <qtd>            → comprar item com coins
//   !shop sell <item> <qtd>           → vender item por coins
//   !shop inventory / !inv            → ver inventário
//   !shop convert <item> [qtd]        → tabela de conversão entre recursos
//   !shop top                         → ranking de riqueza (conta) do grupo

import type { CommandContext } from '../contracts.js';
import type { QueryParam, IDatabase }          from '../../../contracts/database.js';
import { getAllDialogues }                     from '../../../utils/dialogue.js';

interface ShopItem {
  readonly key:         string;
  readonly emoji:       string;
  readonly name:        string;
  readonly buyPrice:    number;
  readonly sellPrice:   number;
  readonly description: string;
}

/** Carrega o catálogo do banco de diálogos (category=shopping). */
async function loadCatalog(ctx: CommandContext, lang = 'pt-BR'): Promise<{ items: ShopItem[]; map: Map<string, ShopItem> }> {
  const rows = await getAllDialogues(ctx.sql, 'shopping', null, lang);
  const items: ShopItem[] = rows
    .filter((r) => !['guide','wrong'].includes(r.trigger))
    .map((r) => {
      const [emoji = '📦', name = r.trigger, buy = '0', sell = '0', desc = ''] = r.response.split('|||');
      return {
        key:         r.trigger,
        emoji:       emoji.trim(),
        name:        name.trim(),
        buyPrice:    (Number.isNaN(parseInt(buy.trim(), 10)) ? 0 : parseInt(buy.trim(), 10)),
        sellPrice:   (Number.isNaN(parseInt(sell.trim(), 10)) ? 0 : parseInt(sell.trim(), 10)),
        description: desc.trim(),
      };
    });
  const map = new Map<string, ShopItem>(items.map((i) => [i.key, i]));
  return { items, map };
}

import { MATERIAL_KEYS, MATERIAL_EMOJIS, MATERIAL_VALUE, type MaterialKey } from '../../../utils/modules/materials.js';
import {
  EFFECT_KINDS, EFFECT_CAPS, EFFECT_LABELS, type EffectKind,
  getActiveEffects, addEffect, addTimedEffect, hasProtection,
  getVipTier, upgradeVipTier, vipBadgeLabel, VIP_REWARD_MULTIPLIER, getXpBoostMultiplier,
} from '../../../utils/modules/effects.js';
import {
  initGuildTables, getUserGuild, investInGuild, getGuildBonus,
  GUILD_INVEST_UNIT_PRICE, GUILD_INVEST_CAP_PCT,
} from '../../../utils/modules/guilds.js';
import { checkPvpCooldown, markPvpUsed, formatRemaining, logPvpAction, getPvpHistory } from '../../../utils/modules/pvp.js';
import {
  getAuction, setAuction, clearAuction, minNextBid, formatRemainingMs,
  AUCTION_DURATION_MS, AUCTION_ANTI_SNIPE_MS,
} from '../../../utils/modules/auction.js';
import {
  buyTicket, getPool, isDrawReady, canManualDraw, drawWinner,
  LOTTERY_TICKET_PRICE, LOTTERY_MIN_POT_TO_DRAW,
} from '../../../utils/modules/lottery.js';
import {
  ACHIEVEMENTS, unlockAchievement, getUnlockedAchievements, type AchievementKey,
} from '../../../utils/modules/achievements.js';
import { reportMissionProgress } from '../../../utils/modules/missions.js';
import { getDailyFeatured, applyDiscount } from '../../../utils/modules/rotatingShop.js';
import { getActiveGodparent, createGodparentLink, NOVICE_MAX_LEVEL, DURATION_DAYS as GODPARENT_DURATION_DAYS, SKIM_PCT as GODPARENT_SKIM_PCT } from '../../../utils/modules/godparent.js';
import { randomFloat } from '../../../utils/numbers.js';
import { orElse } from '../../../utils/or-else.js';
import { background } from '../../../utils/background.js';

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }

async function getInventory(uid: string, ctx: CommandContext): Promise<Record<string, number>> {
  const rows = await ctx.sql.shop.getUserInventory(uid).catch(() => []);
  return Object.fromEntries(rows.map((r) => [r.item_id, r.quantity]));
}

async function addItem(uid: string, itemKey: string, qty: number, ctx: CommandContext): Promise<void> {
  await ctx.sql.shop.addToInventory(uid, itemKey, qty);
}

async function removeItem(uid: string, itemKey: string, qty: number, ctx: CommandContext): Promise<boolean> {
  return ctx.sql.shop.removeFromInventory(uid, itemKey, qty);
}

async function getMaterials(uid: string, ctx: CommandContext): Promise<Record<MaterialKey, number>> {
  const row = await ctx.sql.leveling.upsert(uid, 'global').catch(() => null);
  const def = { stone: 0, wood: 0, iron: 0, gold: 0, rubi: 0, diamond: 0 };
  return row != null ? { ...def, ...row } : def;
}

// Itens de ataque e defesa. Ver utils/modules/effects.ts.

/** Preço por ponto percentual empilhado, e preços fixos dos itens de poder. */
const POWER_PRICES = {
  luck:   300,   // por +1pp de sorte (auto-compra)
  shield: 250,   // por +1% de seguro (auto-compra)
  curse:  400,   // por +1pp de maldição aplicada a outro usuário
  bless:  350,   // por +1pp de sorte doada a outro usuário (soma no `luck` dele)
  sabotage: 50_000, // preço fixo: zera o saldo de coins do alvo
  escudo_roubo: 280, // por +1pp de defesa passiva contra `!roubar`
  xp_boost: 320,        // por +1% de XP em pacotes e mineração
  cooldown_reducer: 300, // por +1% de redução de cooldown em pesca, pets e trabalho
} as const;

/** Preços cumulativos de cada tier de VIP. */
const VIP_TIER_PRICES: Record<number, number> = { 0: 0, 1: 5_000, 2: 15_000, 3: 35_000 };

const LOOTBOX_PRICE = 1_000;

/** Preço por pacote, em coins. */
const PACK_XP_PRICE = 500;
/** XP concedido por pacote. */
const PACK_XP_VALUE = 250;

/** Preço por +1pp turbo (mais barato que o permanente, mas expira). */
const TURBO_PRICES: Record<'luck' | 'shield', number> = { luck: 120, shield: 100 };
/** Duração padrão de um item turbo, em horas. */
const TURBO_DEFAULT_HOURS = 1;
/** Máximo de horas configurável na compra de um turbo. */
const TURBO_MAX_HOURS = 6;

/** Preço da proteção permanente contra `!shop sabotar`. */
const PROTECTION_PRICE = 8_000;
/** Preço por hora da variante temporária de proteção. */
const PROTECTION_PRICE_PER_HOUR = 600;
const PROTECTION_MAX_HOURS = 48;

const FARO_PRICE = 100;

interface Recipe {
  readonly id:          string;
  readonly output:      string; // item_id do catálogo
  readonly ingredients: ReadonlyArray<{ item: string; qty: number }>;
  readonly fee:         number; // custo adicional em coins pra forjar
}

const RECIPES: readonly Recipe[] = [
  { id: 'armadura_heroi',    output: 'armadura_heroi',    ingredients: [{ item: 'espada', qty: 1 }, { item: 'escudo', qty: 1 }], fee: 500 },
  { id: 'regalia_real',      output: 'regalia_real',      ingredients: [{ item: 'coroa', qty: 1 }, { item: 'anel', qty: 1 }],   fee: 1_000 },
  { id: 'amuleto_encantado', output: 'amuleto_encantado', ingredients: [{ item: 'amuleto', qty: 1 }, { item: 'pocao', qty: 1 }], fee: 300 },
];
const RECIPES_BY_ID = new Map(RECIPES.map((r) => [r.id, r]));

const SORTE_DO_ZE_PRICE = 200;
const VIDENCIA_PRICE    = 50;
const VIDENCIA_LABELS: Record<string, string> = {
  coins_small: '💰 uma bolada pequena de coins',
  coins_big:   '💰💰 uma baita bolada de coins',
  luck:        '🍀 sorte',
  shield:      '🛡️ seguro',
  nada:        '💨 nada... vazio total',
  dima: '💎 diamante', rubi: '🔴 rubi', iron: '🔩 ferro', gold: '🏆 ouro', stone: '🪨 pedra', wood: '🪵 madeira',
};
const TROPHY_POOR_PRICE      = 10;
const TROPHY_POOR_MAX_COINS  = 100; // só compra quem tem 100 coins ou menos

// Contas novas são imunes a `!shop sabotar` e `!shop amaldicoar`.
const NEW_ACCOUNT_PROTECTION_DAYS = 3;
const NEW_ACCOUNT_MIN_LEVEL       = 3;

/** `true` se `userId` ainda conta como "conta nova" e deve ficar imune a PvP agressivo. */
async function isNewAccount(ctx: CommandContext, userId: string): Promise<boolean> {
  const { sql } = ctx;
  const [user, leveling] = await Promise.all([
    sql.users.upsert(userId).catch(() => null),
    sql.leveling.upsert(userId, 'global').catch(() => null),
  ]);
  const now       = Math.floor(Date.now() / 1_000);
  const ageDays   = user != null ? (now - user.created_at) / 86_400 : 0;
  const level     = leveling?.level ?? 1;
  return ageDays < NEW_ACCOUNT_PROTECTION_DAYS || level < NEW_ACCOUNT_MIN_LEVEL;
}

const TITLE_PRICE      = 3_000;
const TITLE_MAX_LENGTH = 24;
const FRAME_PRICE      = 4_000;

const DICE_SKIN_PRICE = 1_500;
const DICE_SKINS: readonly { id: string; label: string }[] = [
  { id: 'classico', label: 'Clássico (padrão, grátis)' },
  { id: 'fogo',      label: '🔥 Fogo' },
  { id: 'gelo',      label: '❄️ Gelo' },
  { id: 'unicode',   label: '🎲 Dados Unicode (⚀⚁⚂⚃⚄⚅)' },
];

/** Tabela de prêmios da caixa misteriosa (peso relativo - maior = mais comum). */
const LOOTBOX_TABLE: ReadonlyArray<{ kind: string; weight: number }> = [
  { kind: 'coins_small', weight: 30 },
  { kind: 'coins_big',   weight: 10 },
  { kind: 'wood',        weight: 18 },
  { kind: 'stone',       weight: 18 },
  { kind: 'iron',        weight: 10 },
  { kind: 'gold',        weight: 6 },
  { kind: 'rubi',        weight: 3 },
  { kind: 'diamond',     weight: 1 },
  { kind: 'luck',        weight: 6 },
  { kind: 'shield',      weight: 6 },
  { kind: 'nada',        weight: 8 },
];

/** Cria a tabela de presentes em cadeia se não existir - idempotente. */
async function initGiftsTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS gifts (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      from_id    TEXT    NOT NULL,
      to_id      TEXT    NOT NULL,
      amount     INTEGER NOT NULL,
      status     TEXT    NOT NULL DEFAULT 'wrapped',
      created_at INTEGER NOT NULL
    )
  `).catch(() => void 0);
}

/** Inflação sazonal, lida direto da tabela `iris_events`. */
async function getInflationFactor(sql: CommandContext['sql']): Promise<number> {
  const row = await sql.general.queryOne<{ multiplier: number }>(
    `SELECT multiplier FROM iris_events WHERE id = 'global' AND active = 1 AND event_type = 'coin' AND ends_at > strftime('%s','now')`,
  ).catch(() => undefined);
  if (row == null || row.multiplier <= 1) return 1;
  return 1 + (row.multiplier - 1) * 0.3;
}

function pickWeighted<T extends { kind: string; weight: number }>(table: readonly T[]): T {
  const total = table.reduce((s, t) => s + t.weight, 0);
  let roll = randomFloat() * total;
  for (const entry of table) {
    roll -= entry.weight;
    if (roll <= 0) return entry;
  }
  return table[table.length - 1]!;
}

/**
 * Tenta desbloquear uma conquista pro usuário e, se for a primeira vez, credita a recompensa (se
 * houver) e avisa no chat.
 */
async function tryUnlockAndAnnounce(ctx: CommandContext, userId: string, key: AchievementKey, chatId: string): Promise<void> {
  const { sql, session, i18n } = ctx;
  const def = await unlockAchievement(userId, 'default', key, sql.general).catch(() => null);
  if (def == null) return;

  if (def.rewardCoins > 0) {
    const user = await sql.users.upsert(userId).catch(() => null);
    if (user != null) await sql.users.addCoins(userId, 'default', def.rewardCoins).catch(() => void 0);
  }

  await session.sendText(chatId, i18n.t('command.shopping.achievement_unlocked', {
    caster: shortJid(userId), emoji: def.emoji, label: def.label, desc: def.desc,
    reward: def.rewardCoins > 0 ? i18n.t('command.shopping.achievement_reward', { reward: def.rewardCoins.toLocaleString('pt-BR') }) : '',
  }), { mentions: [userId] }).catch(() => void 0);
}

/** Fecha um leilão (chamado pelo `setTimeout` guardado em `AuctionState.timer`). */
async function closeAuction(chatId: string, ctx: CommandContext): Promise<void> {
  const { session, sql, i18n } = ctx;
  const state = getAuction(chatId);
  if (state == null) return;
  clearAuction(chatId);

  const itemMeta = await loadCatalog(ctx, 'pt-BR').then(({ map }) => map.get(state.item)).catch(() => undefined);
  const itemLabel = `${itemMeta?.emoji ?? '📦'} ${itemMeta?.name ?? state.item}`;

  if (state.currentBidder == null) {
    // Ninguém deu lance - devolve o item pro vendedor.
    await addItem(state.sellerId, state.item, state.qty, ctx);
    await session.sendText(chatId, i18n.t('command.shopping.auction_no_bids', {
      seller: shortJid(state.sellerId), item: itemLabel,
    }), { mentions: [state.sellerId] }).catch(() => void 0);
    return;
  }

  // Vencedor leva o item; vendedor recebe os coins (já debitados do vencedor no lance).
  await addItem(state.currentBidder, state.item, state.qty, ctx);
  await sql.users.upsert(state.sellerId);
  await sql.users.addCoins(state.sellerId, 'default', state.currentBid);

  await session.sendText(chatId, i18n.t('command.shopping.auction_ended', {
    winner: shortJid(state.currentBidder), seller: shortJid(state.sellerId),
    item: itemLabel, qty: state.qty, bid: state.currentBid.toLocaleString('pt-BR'),
  }), { mentions: [state.currentBidder, state.sellerId] }).catch(() => void 0);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, logger, i18n } = ctx;

  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const invoked = (message.command ?? '').toLowerCase();
  // Aliases que também funcionam como comando direto (!buy espada) além de !shop buy espada
  const SHORTCUT_SUBS = new Set([
    'buy', 'comprar', 'get', 'sell', 'vender', 'inventory', 'inv',
  ]);
  const usedShortcut = SHORTCUT_SUBS.has(invoked);
  const sub  = usedShortcut ? invoked : (args[0] ?? 'help').toLowerCase();
  // Quando invocado via atalho (!buy espada), args já É a lista de argumentos do subcomando;
  // normaliza com um placeholder em [0] para que args[1]/args[2] abaixo continuem válidos
  // nos dois estilos de invocação ("!shop buy espada" e "!buy espada").
  const a    = usedShortcut ? ['', ...args] : args;
  const lang    = i18n.defaultLocale;

  logger.debug('shopping', { sub, userId: shortJid(userId) });

  // Carrega catálogo do banco uma vez por handler call
  const { items: CATALOG, map: CATALOG_MAP } = await loadCatalog(ctx, lang);

  // Catálogo
  if (['shop', 'loja', 'store', 'catalogo', 'catalog', 'help', ''].includes(sub) && args.length <= 1) {
    const featured = getDailyFeatured(CATALOG.map((i) => i.key));
    const featuredMap = new Map(featured.map((f) => [f.key, f.discountPct]));
    const inflation = await getInflationFactor(sql);

    const featuredRows = featured.map((f) => {
      const item = CATALOG_MAP.get(f.key);
      if (item == null) return null;
      const inflatedBase = Math.round(item.buyPrice * inflation);
      const discounted = applyDiscount(inflatedBase, f.discountPct);
      return `${item.emoji} *${item.name}* (\`${item.key}\`) — ~~${inflatedBase.toLocaleString('pt-BR')}~~ *${discounted.toLocaleString('pt-BR')}* (-${f.discountPct}%)`;
    }).filter((l): l is string => l != null);

    const rows = CATALOG.map((item) => {
      const discountPct = featuredMap.get(item.key);
      const inflatedBase = Math.round(item.buyPrice * inflation);
      const priceStr = discountPct != null
        ? `~~${inflatedBase.toLocaleString('pt-BR')}~~ *${applyDiscount(inflatedBase, discountPct).toLocaleString('pt-BR')}* 🌟`
        : inflatedBase.toLocaleString('pt-BR');
      return `${item.emoji} *${item.name}* (\`${item.key}\`)\n  💰 Compra: ${priceStr} | Venda: ${item.sellPrice.toLocaleString('pt-BR')}\n  _${item.description}_`;
    }).join('\n\n');

    await session.reply(message, [
      i18n.t('command.shopping.catalog_header'),
      ``,
      inflation > 1 ? i18n.t('command.shopping.inflation_notice', { pct: Math.round((inflation - 1) * 100) }) : '',
      featuredRows.length > 0 ? i18n.t('command.shopping.featured_header', { list: featuredRows.join('\n') }) : '',
      ``,
      rows,
      ``,
      i18n.t('command.shopping.catalog_footer'),
    ].join('\n'));
    return;
  }

  // Saldo → delega para !eco (fonte única de verdade da Conta)
  if (['balance', 'saldo', 'carteira', 'wallet'].includes(sub)) {
    await session.reply(message, i18n.t('command.shopping.use_eco'));
    return;
  }

  // Inventário
  if (['inventory', 'inv', 'inventario', 'bag', 'mochila'].includes(sub)) {
    const inv = await getInventory(userId, ctx);
    const entries = Object.entries(inv).filter(([, qty]) => qty > 0);

    if (entries.length === 0) {
      await session.reply(message, i18n.t('command.shopping.inventory_empty'));
      return;
    }

    const rows = entries.map(([key, qty]) => {
      const item = CATALOG_MAP.get(key);
      return item != null
        ? `${item.emoji} *${item.name}* × ${qty.toLocaleString('pt-BR')}`
        : `📦 *${key}* × ${qty.toLocaleString('pt-BR')}`;
    }).join('\n');

    await session.reply(message, [
      `🎒 *Inventário de @${shortJid(userId)}:*`,
      ``,
      rows,
      ``,
      `Total de tipos: ${entries.length}`,
    ].join('\n'));
    return;
  }

  // Comprar
  if (['buy', 'comprar', 'get'].includes(sub)) {
    const itemKey = (a[1] ?? '').toLowerCase();
    const qty     = Math.max(1, (Number.isNaN(parseInt(a[2] ?? '1', 10)) ? 1 : parseInt(a[2] ?? '1', 10)));
    const item    = CATALOG_MAP.get(itemKey);

    if (item == null) {
      await session.reply(message, [
        `❌ Item não encontrado: \`${itemKey}\``,
        `Use \`!shop\` para ver o catálogo.`,
      ].join('\n'));
      return;
    }

    const inflation  = await getInflationFactor(sql);
    const inflatedBase = Math.round(item.buyPrice * inflation);
    const featured   = getDailyFeatured(CATALOG.map((i) => i.key)).find((f) => f.key === itemKey);
    const unitPrice  = featured != null ? applyDiscount(inflatedBase, featured.discountPct) : inflatedBase;
    const totalCost  = unitPrice * qty;
    const user       = await sql.users.upsert(userId);

    if (user.coins < totalCost) {
      await session.reply(message, [
        `❌ Coins insuficientes!`,
        `Custo: ${totalCost.toLocaleString('pt-BR')} | Seu saldo: ${user.coins.toLocaleString('pt-BR')}`,
      ].join('\n'));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(totalCost));
    await addItem(userId, itemKey, qty, ctx);

    await session.reply(message, [
      `✅ *Compra realizada!*`,
      ``,
      `${item.emoji} ${item.name} × ${qty}`,
      `💰 Gasto: ${totalCost.toLocaleString('pt-BR')} coins`,
      `💵 Saldo restante: ${(user.coins - totalCost).toLocaleString('pt-BR')} coins`,
    ].join('\n'));
    await tryUnlockAndAnnounce(ctx, userId, 'first_purchase', chatId);
    await reportMissionProgress(userId, 'default', 'shop_purchase', qty, sql.general);
    return;
  }

  // Vender
  if (['sell', 'vender'].includes(sub)) {
    const itemKey = (a[1] ?? '').toLowerCase();
    const qty     = Math.max(1, (Number.isNaN(parseInt(a[2] ?? '1', 10)) ? 1 : parseInt(a[2] ?? '1', 10)));

    // Vender material
    if (MATERIAL_KEYS.includes(itemKey as MaterialKey)) {
      const mats = await getMaterials(userId, ctx);
      const mat  = itemKey as MaterialKey;
      if (mats[mat] < qty) {
        await session.reply(message, i18n.t('command.shopping.mat_no_stock', { amount: mats[mat].toLocaleString('pt-BR'), emoji: MATERIAL_EMOJIS[mat] }));
        return;
      }
      const earned = qty * MATERIAL_VALUE[mat];
      await ctx.sql.general.execute(
        `UPDATE leveling SET ${mat}=MAX(0,${mat}-?) WHERE user_id=? AND group_id='global' AND server='default'`,
        [qty as QueryParam, userId as QueryParam],
      ).catch(() => void 0);
      const user = await sql.users.upsert(userId);
      await sql.users.addCoins(userId, 'default', earned);
      await session.reply(message, i18n.t('command.shopping.sale_material', {
        emoji: MATERIAL_EMOJIS[mat], qty: qty.toLocaleString('pt-BR'), mat,
        earned: earned.toLocaleString('pt-BR'), balance: (user.coins + earned).toLocaleString('pt-BR'),
      }));
      return;
    }

    // Vender item do inventário
    const item = CATALOG_MAP.get(itemKey);
    if (item == null) {
      await session.reply(message, i18n.t('command.shopping.invalid_item', { item: itemKey }));
      return;
    }

    if (itemKey === 'mining_area') {
      await session.reply(message, i18n.t('command.shopping.permanent_unlock', { name: item.name }));
      return;
    }

    const inv = await getInventory(userId, ctx);
    if ((inv[itemKey] ?? 0) < qty) {
      await session.reply(message, i18n.t('command.shopping.not_enough', { qty: inv[itemKey] ?? 0, name: item.name }));
      return;
    }

    const earned = item.sellPrice * qty;
    const ok = await removeItem(userId, itemKey, qty, ctx);
    if (!ok) {
      await session.reply(message, i18n.t('command.shopping.sale_failed'));
      return;
    }

    const user = await sql.users.upsert(userId);
    await sql.users.addCoins(userId, 'default', earned);

    await session.reply(message, i18n.t('command.shopping.sale_item', {
      emoji: item.emoji, name: item.name, qty,
      earned: earned.toLocaleString('pt-BR'), balance: (user.coins + earned).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Transfer → delega para !eco pagar (implementação única e segura)
  if (['transfer', 'transferir', 'pay', 'pagar'].includes(sub)) {
    await session.reply(message, i18n.t('command.shopping.use_eco_pagar'));
    return;
  }

  // Convert
  if (['convert', 'converter', 'cotacao', 'rate'].includes(sub)) {
    const itemKey = (a[1] ?? 'coin').toLowerCase();
    const amount  = (Number.isNaN(parseInt(a[2] ?? '1', 10)) ? 1 : parseInt(a[2] ?? '1', 10));

    if (itemKey === 'coin') {
      const rows = MATERIAL_KEYS.map((k) =>
        `  ${MATERIAL_EMOJIS[k]} ${k}: ${(amount / MATERIAL_VALUE[k]).toFixed(2)} unidades`
      ).join('\n');
      await session.reply(message, [
        `📊 *Conversão: ${amount.toLocaleString('pt-BR')} coins*`,
        ``,
        `Equivale a:`,
        rows,
      ].join('\n'));
      return;
    }

    if (MATERIAL_KEYS.includes(itemKey as MaterialKey)) {
      const mat   = itemKey as MaterialKey;
      const value = amount * MATERIAL_VALUE[mat];
      const rows  = MATERIAL_KEYS
        .filter((k) => k !== mat)
        .map((k) => `  ${MATERIAL_EMOJIS[k]} ${k}: ${(value / MATERIAL_VALUE[k]).toFixed(2)} unidades`)
        .join('\n');
      await session.reply(message, [
        `📊 *Conversão: ${amount.toLocaleString('pt-BR')} ${MATERIAL_EMOJIS[mat]} ${mat}*`,
        ``,
        `≈ ${value.toLocaleString('pt-BR')} coins`,
        ``,
        `Equivale a:`,
        rows,
      ].join('\n'));
      return;
    }

    await session.reply(message, i18n.t('command.shopping.unknown_item', { item: itemKey, materials: MATERIAL_KEYS.join(', ') }));
    return;
  }

  // Top
  if (['top', 'rich', 'ricos', 'ranking'].includes(sub)) {
    const rows = await sql.general.query<{ id: string; coins: number }>(
      "SELECT id, coins FROM users WHERE server = 'default' ORDER BY coins DESC LIMIT 10",
    ).catch(() => []);

    if (rows.length === 0 || rows.every((r) => r.coins === 0)) {
      await session.reply(message, i18n.t('command.shopping.no_wealth_data'));
      return;
    }

    const MEDALS = ['🥇', '🥈', '🥉'];
    const list = rows.map((r, i) =>
      `${MEDALS[i] ?? `${i + 1}.`} @${shortJid(r.id)}: ${r.coins.toLocaleString('pt-BR')} coins`
    ).join('\n');

    await session.sendText(chatId, [
      `💰 *Top 10 mais ricos (conta):*`,
      ``,
      list,
      ``,
      `_Use \`!banco top\` pro ranking do cofre protegido._`,
    ].join('\n'), { mentions: rows.map((r) => r.id), quotedMessage: message });
    return;
  }

  // Ranking de quem mais investiu em itens de poder
  if (['top-poderoso', 'top-poder', 'ranking-poder', 'poderosos'].includes(sub)) {
    const rows = await sql.general.query<{ user_id: string; score: number }>(
      `SELECT user_id,
              SUM(CASE WHEN kind = 'luck' THEN value ELSE 0 END)
            + SUM(CASE WHEN kind = 'shield' THEN value ELSE 0 END)
            + SUM(CASE WHEN kind = 'vip' THEN value * 1000 ELSE 0 END) AS score
       FROM user_effects
       WHERE server = 'default' AND (expires_at IS NULL OR expires_at > strftime('%s','now'))
       GROUP BY user_id
       HAVING score > 0
       ORDER BY score DESC
       LIMIT 10`,
    ).catch(() => []);

    if (rows.length === 0) {
      await session.reply(message, i18n.t('command.shopping.no_power_data'));
      return;
    }

    const MEDALS = ['🥇', '🥈', '🥉'];
    const list = rows.map((r, i) =>
      `${MEDALS[i] ?? `${i + 1}.`} @${shortJid(r.user_id)}: ${r.score.toLocaleString('pt-BR')} pontos de poder`
    ).join('\n');

    await session.sendText(chatId, i18n.t('command.shopping.top_power', { list }),
      { mentions: rows.map((r) => r.user_id), quotedMessage: message });
    return;
  }

  // Poderes: menu
  if (['poderes', 'powers', 'poder'].includes(sub)) {
    await session.reply(message, i18n.t('command.shopping.powers_menu', {
      luck_price: POWER_PRICES.luck, luck_cap: EFFECT_CAPS.luck,
      shield_price: POWER_PRICES.shield, shield_cap: EFFECT_CAPS.shield,
      escudo_price: POWER_PRICES.escudo_roubo, escudo_cap: EFFECT_CAPS.escudo_roubo,
      curse_price: POWER_PRICES.curse, curse_cap: EFFECT_CAPS.curse,
      bless_price: POWER_PRICES.bless,
      vip_price: VIP_TIER_PRICES[1] ?? 5_000,
      sabotage_price: POWER_PRICES.sabotage,
      faro_price: FARO_PRICE,
      lootbox_price: LOOTBOX_PRICE,
      luck_turbo_price: TURBO_PRICES.luck, shield_turbo_price: TURBO_PRICES.shield,
      protection_price: PROTECTION_PRICE, protection_hour_price: PROTECTION_PRICE_PER_HOUR,
      pack_xp_price: PACK_XP_PRICE, pack_xp_value: PACK_XP_VALUE,
      lottery_ticket_price: LOTTERY_TICKET_PRICE,
      xp_boost_price: POWER_PRICES.xp_boost, cooldown_reducer_price: POWER_PRICES.cooldown_reducer,
    }));
    return;
  }

  // Seus efeitos ativos
  if (['efeitos', 'poderes-ativos', 'status', 'buffs'].includes(sub)) {
    const active = await getActiveEffects(userId, 'default', sql.general);
    const lines = EFFECT_KINDS
      .filter((k) => (active[k] ?? 0) > 0)
      .map((k) => k === 'vip'
        ? vipBadgeLabel(active.vip ?? 0)
        : k === 'protecao'
        ? `${EFFECT_LABELS[k]} — ativo`
        : `${EFFECT_LABELS[k]}: ${active[k]} / ${EFFECT_CAPS[k]}`);

    await session.reply(message, lines.length > 0
      ? i18n.t('command.shopping.effects_active', { list: lines.join('\n') })
      : i18n.t('command.shopping.effects_none'));
    return;
  }

  // Pacotes de XP: `!shop pack xp <qtd>`
  if (['pack', 'pacote'].includes(sub)) {
    const packType = (a[1] ?? 'xp').toLowerCase();
    if (packType !== 'xp') {
      await session.reply(message, i18n.t('command.shopping.pack_unknown', { type: packType }));
      return;
    }

    const qty  = Math.max(1, (Number.isNaN(parseInt(a[2] ?? '1', 10)) ? 1 : parseInt(a[2] ?? '1', 10)));
    const cost = PACK_XP_PRICE * qty;
    const xpBoost = await getXpBoostMultiplier(userId, 'default', sql.general);
    const xp   = Math.round(PACK_XP_VALUE * qty * xpBoost);
    const user = await sql.users.upsert(userId);

    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    await sql.leveling.upsert(userId, 'global');
    await sql.leveling.addXp(userId, 'global', 'default', xp);

    await session.reply(message, i18n.t('command.shopping.pack_xp_bought', {
      qty, xp: xp.toLocaleString('pt-BR'),
      cost: cost.toLocaleString('pt-BR'), balance: (user.coins - cost).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Investimento coletivo em guilda: `!shop investir-guilda <qtd>`
  if (['investir-guilda', 'investir', 'guild-invest'].includes(sub)) {
    await initGuildTables(sql.general);
    const guild = await getUserGuild(userId, sql.general);
    if (guild == null) {
      await session.reply(message, i18n.t('command.shopping.invest_no_guild'));
      return;
    }

    const amount = Math.max(1, (Number.isNaN(parseInt(a[1] ?? '0', 10)) ? 0 : parseInt(a[1] ?? '0', 10)));
    const user   = await sql.users.upsert(userId);
    if (user.coins < amount) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: amount.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    const before = await getGuildBonus(guild.id, sql.general);
    if (before.bonus_pct >= GUILD_INVEST_CAP_PCT) {
      await session.reply(message, i18n.t('command.shopping.invest_capped', {
        name: guild.name, cap: GUILD_INVEST_CAP_PCT,
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(amount));
    const after = await investInGuild(guild.id, amount, sql.general);

    await session.sendText(chatId, i18n.t('command.shopping.invest_done', {
      caster: shortJid(userId), name: guild.name,
      amount: amount.toLocaleString('pt-BR'), invested: after.invested.toLocaleString('pt-BR'),
      bonus: after.bonus_pct, cap: GUILD_INVEST_CAP_PCT, unit_price: GUILD_INVEST_UNIT_PRICE.toLocaleString('pt-BR'),
    }), { mentions: [userId], quotedMessage: message });
    await tryUnlockAndAnnounce(ctx, userId, 'first_guild_invest', chatId);
    return;
  }

  // Proteção contra sabotagem: `!shop protecao [horas]`
  if (['protecao', 'imunidade', 'protection'].includes(sub)) {
    if (await hasProtection(userId, 'default', sql.general)) {
      await session.reply(message, i18n.t('command.shopping.already_protected'));
      return;
    }

    const hoursArg = a[1] != null ? parseInt(a[1], 10) : NaN;
    const isTemp   = !Number.isNaN(hoursArg) && hoursArg > 0;
    const hours    = isTemp ? Math.min(hoursArg, PROTECTION_MAX_HOURS) : 0;
    const cost     = isTemp ? PROTECTION_PRICE_PER_HOUR * hours : PROTECTION_PRICE;

    const user = await sql.users.upsert(userId);
    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    if (isTemp) {
      await addTimedEffect(userId, 'default', 'protecao', 1, hours * 3_600, sql.general);
    } else {
      await addEffect(userId, 'default', 'protecao', 1, sql.general);
    }

    await session.reply(message, i18n.t(
      isTemp ? 'command.shopping.protection_bought_temp' : 'command.shopping.protection_bought',
      { hours, cost: cost.toLocaleString('pt-BR'), balance: (user.coins - cost).toLocaleString('pt-BR') },
    ));
    return;
  }

  // Sorte e Seguro turbo: variantes temporárias e mais baratas
  if (['sorte-turbo', 'luck-turbo', 'seguro-turbo', 'shield-turbo'].includes(sub)) {
    const kind: 'luck' | 'shield' = sub.startsWith('sorte') || sub.startsWith('luck') ? 'luck' : 'shield';
    const qty   = Math.max(1, (Number.isNaN(parseInt(a[1] ?? '1', 10)) ? 1 : parseInt(a[1] ?? '1', 10)));
    const hours = Math.min(TURBO_MAX_HOURS, Math.max(1, (Number.isNaN(parseInt(a[2] ?? String(TURBO_DEFAULT_HOURS), 10)) ? TURBO_DEFAULT_HOURS : parseInt(a[2] ?? String(TURBO_DEFAULT_HOURS), 10))));

    const activeEffects = await getActiveEffects(userId, 'default', sql.general);
    const current = activeEffects[kind] ?? 0;
    if (current >= EFFECT_CAPS[kind]) {
      await session.reply(message, i18n.t('command.shopping.effect_capped', {
        label: EFFECT_LABELS[kind], cap: EFFECT_CAPS[kind],
      }));
      return;
    }

    const effectiveQty = Math.min(qty, EFFECT_CAPS[kind] - current);
    const cost = TURBO_PRICES[kind] * effectiveQty * hours;
    const user = await sql.users.upsert(userId);
    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    const { value: total } = await addTimedEffect(userId, 'default', kind, effectiveQty, hours * 3_600, sql.general);

    await session.reply(message, i18n.t('command.shopping.turbo_bought', {
      label: EFFECT_LABELS[kind], qty: effectiveQty, total, cap: EFFECT_CAPS[kind], hours,
      cost: cost.toLocaleString('pt-BR'), balance: (user.coins - cost).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Conquistas: `!shop conquistas`
  if (['conquistas', 'achievements', 'medalhas'].includes(sub)) {
    const unlocked = new Set(await getUnlockedAchievements(userId, 'default', sql.general));
    const lines = ACHIEVEMENTS.map((def) => {
      const mark = unlocked.has(def.key) ? '✅' : '🔒';
      return `${mark} ${def.emoji} *${def.label}* — ${def.desc}`;
    });
    await session.reply(message, i18n.t('command.shopping.achievements_list', {
      count: unlocked.size, total: ACHIEVEMENTS.length, list: lines.join('\n'),
    }));
    return;
  }

  // Título customizado: `!shop titulo <texto>`
  if (['titulo', 'title'].includes(sub)) {
    const text = a.slice(1).join(' ').trim();
    if (text === '') {
      const currentTitle = (await sql.users.getMeta(userId, 'default')).title ?? null;
      await session.reply(message, currentTitle != null
        ? i18n.t('command.shopping.title_current', { title: currentTitle, cost: TITLE_PRICE.toLocaleString('pt-BR') })
        : i18n.t('command.shopping.title_usage', { cost: TITLE_PRICE.toLocaleString('pt-BR'), max: TITLE_MAX_LENGTH }));
      return;
    }

    if (text.length > TITLE_MAX_LENGTH) {
      await session.reply(message, i18n.t('command.shopping.title_too_long', { max: TITLE_MAX_LENGTH }));
      return;
    }
    // Sanitização básica: nada de menções cruas, quebras de linha ou markdown que quebre o card do perfil.
    const clean = text.replace(/[\n\r`*_~]/g, '').replace(/@\d+/g, '').trim();
    if (clean === '') {
      await session.reply(message, i18n.t('command.shopping.title_invalid'));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < TITLE_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: TITLE_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(TITLE_PRICE));
    await sql.users.updateMeta(userId, 'default', { title: clean });
    await session.reply(message, i18n.t('command.shopping.title_bought', {
      title: clean, cost: TITLE_PRICE.toLocaleString('pt-BR'), balance: (user.coins - TITLE_PRICE).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Moldura de perfil: `!shop moldura <emoji>`
  if (['moldura', 'frame'].includes(sub)) {
    const emojiArg = (a[1] ?? '').trim();
    if (emojiArg === '') {
      const currentFrame = orElse((await sql.users.getMeta(userId, 'default')).frame, null);
      await session.reply(message, currentFrame != null
        ? i18n.t('command.shopping.frame_current', { frame: currentFrame, cost: FRAME_PRICE.toLocaleString('pt-BR') })
        : i18n.t('command.shopping.frame_usage', { cost: FRAME_PRICE.toLocaleString('pt-BR') }));
      return;
    }
    if (emojiArg === 'remover' || emojiArg === 'none') {
      await sql.users.updateMeta(userId, 'default', { frame: '' });
      await session.reply(message, i18n.t('command.shopping.frame_removed'));
      return;
    }

    // Só aceita 1-2 emojis (sem texto solto), pra não virar bagunça no card do perfil.
    const emojiRe = /^(\p{Emoji_Presentation}|\p{Emoji}\uFE0F){1,2}$/u;
    if (!emojiRe.test(emojiArg)) {
      await session.reply(message, i18n.t('command.shopping.frame_invalid'));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < FRAME_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: FRAME_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(FRAME_PRICE));
    await sql.users.updateMeta(userId, 'default', { frame: emojiArg });
    await session.reply(message, i18n.t('command.shopping.frame_bought', {
      frame: emojiArg, cost: FRAME_PRICE.toLocaleString('pt-BR'), balance: (user.coins - FRAME_PRICE).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Skin de comando: `!shop skin-dado <estilo>`
  if (['skin-dado', 'skindado', 'skin'].includes(sub)) {
    const styleArg = (a[1] ?? '').toLowerCase();
    if (styleArg === '') {
      const current = orElse((await sql.users.getMeta(userId, 'default')).diceSkin, 'classico');
      await session.reply(message, i18n.t('command.shopping.skin_current', {
        current, list: DICE_SKINS.map((s) => s.id).join(', '), cost: DICE_SKIN_PRICE.toLocaleString('pt-BR'),
      }));
      return;
    }

    const skin = DICE_SKINS.find((s) => s.id === styleArg);
    if (skin == null) {
      await session.reply(message, i18n.t('command.shopping.skin_invalid', { list: DICE_SKINS.map((s) => s.id).join(', ') }));
      return;
    }
    if (skin.id === 'classico') {
      await sql.users.updateMeta(userId, 'default', { diceSkin: 'classico' });
      await session.reply(message, i18n.t('command.shopping.skin_reset'));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < DICE_SKIN_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: DICE_SKIN_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(DICE_SKIN_PRICE));
    await sql.users.updateMeta(userId, 'default', { diceSkin: skin.id });
    await session.reply(message, i18n.t('command.shopping.skin_bought', {
      name: skin.label, cost: DICE_SKIN_PRICE.toLocaleString('pt-BR'), balance: (user.coins - DICE_SKIN_PRICE).toLocaleString('pt-BR'),
    }));
    return;
  }

  // Sorte / Seguro / Escudo Anti-Roubo / XP Boost / Redutor de Cooldown: auto-compra, empilha
  if (['sorte', 'luck'].includes(sub) || ['seguro', 'shield'].includes(sub)
    || ['escudo', 'antiroubo', 'escudo-roubo'].includes(sub)
    || ['xp-boost', 'xpboost', 'turbo-xp'].includes(sub)
    || ['redutor-cooldown', 'redutorcooldown', 'cooldown-reducer'].includes(sub)) {
    const kind: EffectKind = ['sorte', 'luck'].includes(sub) ? 'luck'
      : ['seguro', 'shield'].includes(sub) ? 'shield'
      : ['xp-boost', 'xpboost', 'turbo-xp'].includes(sub) ? 'xp_boost'
      : ['redutor-cooldown', 'redutorcooldown', 'cooldown-reducer'].includes(sub) ? 'cooldown_reducer'
      : 'escudo_roubo';
    const qty  = Math.max(1, (Number.isNaN(parseInt(a[1] ?? '1', 10)) ? 1 : parseInt(a[1] ?? '1', 10)));
    const unitPrice = POWER_PRICES[kind];

    const current = (await getActiveEffects(userId, 'default', sql.general))[kind] ?? 0;
    if (current >= EFFECT_CAPS[kind]) {
      await session.reply(message, i18n.t('command.shopping.effect_capped', {
        label: EFFECT_LABELS[kind], cap: EFFECT_CAPS[kind],
      }));
      return;
    }

    const effectiveQty = Math.min(qty, EFFECT_CAPS[kind] - current);
    const cost = unitPrice * effectiveQty;
    const user = await sql.users.upsert(userId);
    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    const total = await addEffect(userId, 'default', kind, effectiveQty, sql.general);

    await session.reply(message, i18n.t('command.shopping.effect_bought', {
      label: EFFECT_LABELS[kind], qty: effectiveQty, total, cap: EFFECT_CAPS[kind],
      cost: cost.toLocaleString('pt-BR'), balance: (user.coins - cost).toLocaleString('pt-BR'),
    }));
    return;
  }

  // VIP em 3 tiers; cada upgrade paga só a diferença
  if (sub === 'vip') {
    const tierArg = (a[1] ?? '').toLowerCase();
    const tierMap: Record<string, number> = { bronze: 1, prata: 2, silver: 2, ouro: 3, gold: 3 };
    const targetTier = tierMap[tierArg] ?? (tierArg === '' ? undefined : NaN);

    const currentTier = await getVipTier(userId, 'default', sql.general);

    if (targetTier === undefined) {
      // Sem argumento: mostra status atual e opções.
      await session.reply(message, i18n.t('command.shopping.vip_status', {
        current: currentTier > 0 ? vipBadgeLabel(currentTier) : i18n.t('command.shopping.vip_none'),
        bronze: VIP_TIER_PRICES[1]!.toLocaleString('pt-BR'),
        prata: VIP_TIER_PRICES[2]!.toLocaleString('pt-BR'),
        ouro: VIP_TIER_PRICES[3]!.toLocaleString('pt-BR'),
      }));
      return;
    }

    if (Number.isNaN(targetTier)) {
      await session.reply(message, i18n.t('command.shopping.vip_invalid_tier'));
      return;
    }
    if (targetTier <= currentTier) {
      await session.reply(message, i18n.t('command.shopping.vip_already_tier', { tier: vipBadgeLabel(currentTier) }));
      return;
    }

    // Só cobra a diferença entre os preços cumulativos dos tiers (upgrade, não recompra do zero).
    const cost = VIP_TIER_PRICES[targetTier]! - VIP_TIER_PRICES[currentTier]!;
    const user = await sql.users.upsert(userId);
    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    await upgradeVipTier(userId, 'default', targetTier, sql.general);

    await session.reply(message, i18n.t('command.shopping.vip_bought', {
      tier: vipBadgeLabel(targetTier), cost: cost.toLocaleString('pt-BR'), balance: (user.coins - cost).toLocaleString('pt-BR'),
      bonus: Math.round((VIP_REWARD_MULTIPLIER[targetTier]! - 1) * 100),
    }));
    await tryUnlockAndAnnounce(ctx, userId, 'first_vip', chatId);
    return;
  }

  // Maldição / Bênção: mira em outro usuário (PvP amigável)
  if (['amaldicoar', 'maldicao', 'curse', 'abencoar', 'bencao', 'bless'].includes(sub)) {
    const isCurse  = ['amaldicoar', 'maldicao', 'curse'].includes(sub);
    const kind: EffectKind = 'luck'; // bênção soma em luck; maldição soma em curse
    const target = (message.mentions ?? []).find((j) => j !== userId);

    if (target == null) {
      await session.reply(message, i18n.t(isCurse ? 'command.shopping.curse_no_target' : 'command.shopping.bless_no_target'));
      return;
    }

    // Maldição é PvP: tem cooldown por par e imunidade para conta nova. Bênção não precisa.
    if (isCurse) {
      if (await isNewAccount(ctx, target)) {
        await session.reply(message, i18n.t('command.shopping.target_too_new', { target: shortJid(target) }));
        return;
      }
      const cd = await checkPvpCooldown(userId, target, 'curse', sql.general);
      if (!cd.allowed) {
        await session.reply(message, i18n.t('command.shopping.pvp_cooldown', {
          target: shortJid(target), remaining: formatRemaining(cd.remainingSec),
        }));
        return;
      }
    }

    const qty       = Math.max(1, (Number.isNaN(parseInt(a[2] ?? '1', 10)) ? 1 : parseInt(a[2] ?? '1', 10)));
    const unitPrice = isCurse ? POWER_PRICES.curse : POWER_PRICES.bless;
    const effectKey: EffectKind = isCurse ? 'curse' : kind;
    const current   = (await getActiveEffects(target, 'default', sql.general))[effectKey] ?? 0;

    if (current >= EFFECT_CAPS[effectKey]) {
      await session.reply(message, i18n.t('command.shopping.target_capped', {
        target: shortJid(target), label: EFFECT_LABELS[effectKey], cap: EFFECT_CAPS[effectKey],
      }));
      return;
    }

    const effectiveQty = Math.min(qty, EFFECT_CAPS[effectKey] - current);
    const cost = unitPrice * effectiveQty;
    const user = await sql.users.upsert(userId);
    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    const total = await addEffect(target, 'default', effectKey, effectiveQty, sql.general);
    if (isCurse) await markPvpUsed(userId, target, 'curse', sql.general);
    if (isCurse) await logPvpAction(userId, target, 'curse', sql.general);

    await session.sendText(chatId, i18n.t(isCurse ? 'command.shopping.curse_cast' : 'command.shopping.bless_cast', {
      caster: shortJid(userId), target: shortJid(target), qty: effectiveQty, total, cap: EFFECT_CAPS[effectKey],
      cost: cost.toLocaleString('pt-BR'),
    }), { mentions: [userId, target], quotedMessage: message });
    return;
  }

  // Faro e Detector: informação sobre um alvo antes de arriscar
  if (['faro', 'detector', 'scan'].includes(sub)) {
    const target = (message.mentions ?? []).find((j) => j !== userId);
    if (target == null) { await session.reply(message, i18n.t('command.shopping.faro_no_target')); return; }

    const user = await sql.users.upsert(userId);
    if (user.coins < FARO_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: FARO_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    const targetUser = await sql.users.upsert(target);
    const escudo      = (await getActiveEffects(target, 'default', sql.general)).escudo_roubo ?? 0;
    const tier = targetUser.coins <= 0 ? 'nada' : targetUser.coins < 500 ? 'pouco' : targetUser.coins < 5_000 ? 'razoavel' : 'muito';

    await sql.users.addCoins(userId, 'default', -(FARO_PRICE));
    await session.reply(message, i18n.t('command.shopping.faro_result', {
      target: shortJid(target), tier: i18n.t(`command.shopping.faro_tier_${tier}`),
      guarded: escudo > 0 ? i18n.t('command.shopping.faro_guarded') : i18n.t('command.shopping.faro_unguarded'),
      cost: FARO_PRICE.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Histórico de PvP: `!shop historico` (moderadores)
  if (['historico', 'history', 'log'].includes(sub)) {
    const lvl = await ctx.perms.getLevel(userId);
    if (!lvl.isModerator && !lvl.isOwner && !ctx.chat.isAdmin) {
      await session.reply(message, i18n.t('command.shopping.historico_no_permission'));
      return;
    }

    const entries = await getPvpHistory(sql.general, 15);
    if (entries.length === 0) {
      await session.reply(message, i18n.t('command.shopping.historico_empty'));
      return;
    }

    const KIND_LABEL: Record<string, string> = { sabotage: '💣 sabotou', curse: '💀 amaldiçoou' };
    const list = entries.map((e) => {
      const when = new Date(e.created_at * 1_000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      return `${shortJid(e.caster)} ${KIND_LABEL[e.kind] ?? e.kind} ${shortJid(e.target)} — ${when}`;
    }).join('\n');

    await session.reply(message, i18n.t('command.shopping.historico_list', { list }));
    return;
  }

  // Receitas: lista o que dá pra forjar
  if (['receitas', 'recipes'].includes(sub)) {
    const lines = RECIPES.map((r) => {
      const out = CATALOG_MAP.get(r.output);
      const ingredientsStr = r.ingredients.map((ing) => {
        const item = CATALOG_MAP.get(ing.item);
        return `${item?.emoji ?? '📦'} ${item?.name ?? ing.item} ×${ing.qty}`;
      }).join(' + ');
      return `${out?.emoji ?? '📦'} *${out?.name ?? r.output}* (_${r.id}_)\n  ${ingredientsStr} + 💰${r.fee.toLocaleString('pt-BR')}`;
    });
    await session.reply(message, i18n.t('command.shopping.recipes_list', { list: lines.join('\n\n') }));
    return;
  }

  // Forjar: combina itens do inventário em um novo
  if (['forjar', 'craft', 'combinar'].includes(sub)) {
    const recipeId = (a[1] ?? '').toLowerCase();
    const recipe = RECIPES_BY_ID.get(recipeId);
    if (recipe == null) {
      await session.reply(message, i18n.t('command.shopping.invalid_recipe', {
        list: RECIPES.map((r) => r.id).join(', '),
      }));
      return;
    }

    const inv = await getInventory(userId, ctx);
    const missing = recipe.ingredients.filter((ing) => (inv[ing.item] ?? 0) < ing.qty);
    if (missing.length > 0) {
      const missingStr = missing.map((ing) => {
        const item = CATALOG_MAP.get(ing.item);
        return `${item?.emoji ?? '📦'} ${item?.name ?? ing.item} ×${ing.qty} (você tem ${inv[ing.item] ?? 0})`;
      }).join(', ');
      await session.reply(message, i18n.t('command.shopping.recipe_missing_items', { missing: missingStr }));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < recipe.fee) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: recipe.fee.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    for (const ing of recipe.ingredients) await removeItem(userId, ing.item, ing.qty, ctx);
    await sql.users.addCoins(userId, 'default', -(recipe.fee));
    await addItem(userId, recipe.output, 1, ctx);

    const out = CATALOG_MAP.get(recipe.output);
    await session.reply(message, i18n.t('command.shopping.forged', {
      emoji: out?.emoji ?? '📦', name: out?.name ?? recipe.output, fee: recipe.fee.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Apadrinhamento: `!shop apadrinhar @user`
  if (['apadrinhar', 'godparent', 'padrinho'].includes(sub)) {
    const target = (message.mentions ?? []).find((j) => j !== userId);
    if (target == null) { await session.reply(message, i18n.t('command.shopping.godparent_no_target')); return; }
    if (target === userId) { await session.reply(message, i18n.t('command.shopping.godparent_self')); return; }

    const targetLeveling = await sql.leveling.upsert(target, 'global').catch(() => null);
    if ((targetLeveling?.level ?? 1) > NOVICE_MAX_LEVEL) {
      await session.reply(message, i18n.t('command.shopping.godparent_not_novice', { target: shortJid(target), max: NOVICE_MAX_LEVEL }));
      return;
    }

    const existing = await getActiveGodparent(target, 'default', sql.general);
    if (existing != null) {
      await session.reply(message, i18n.t('command.shopping.godparent_already_has', { target: shortJid(target) }));
      return;
    }

    await createGodparentLink(userId, target, 'default', sql.general);
    await session.sendText(chatId, i18n.t('command.shopping.godparent_linked', {
      padrinho: shortJid(userId), afilhado: shortJid(target),
      days: GODPARENT_DURATION_DAYS, pct: Math.round(GODPARENT_SKIM_PCT * 100),
    }), { mentions: [userId, target], quotedMessage: message });
    return;
  }

  // Presente em cadeia: o presente recebido é liberado quando você presenteia alguém.
  if (['presente', 'gift'].includes(sub)) {
    const target = (message.mentions ?? []).find((j) => j !== userId);
    const amount = parseInt(a[2] ?? a[1] ?? '', 10);

    if (target == null || Number.isNaN(amount) || amount < 1) {
      await session.reply(message, i18n.t('command.shopping.gift_usage'));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < amount) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: amount.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await initGiftsTable(sql.extras);
    await sql.users.addCoins(userId, 'default', -(amount));
    const now = Math.floor(Date.now() / 1_000);
    await sql.extras.execute(
      `INSERT INTO gifts (from_id, to_id, amount, status, created_at) VALUES (?, ?, ?, 'wrapped', ?)`,
      [userId, target, amount, now],
    );

    // Presentear libera (credita) qualquer presente que VOCÊ tenha aberto e ainda não reivindicado.
    const unlocked = await sql.extras.query<{ id: number; amount: number }>(
      `SELECT id, amount FROM gifts WHERE to_id = ? AND status = 'opened_locked'`, [userId],
    ).catch(() => []);
    let unlockedTotal = 0;
    for (const g of unlocked) {
      unlockedTotal += g.amount;
      await sql.extras.execute(`UPDATE gifts SET status = 'claimed' WHERE id = ?`, [g.id]);
    }
    if (unlockedTotal > 0) {
      await sql.users.upsert(userId);
      await sql.users.addCoins(userId, 'default', unlockedTotal);
    }

    await session.sendText(chatId, i18n.t('command.shopping.gift_sent', {
      caster: shortJid(userId), target: shortJid(target), amount: amount.toLocaleString('pt-BR'),
      unlocked: unlockedTotal > 0 ? i18n.t('command.shopping.gift_unlocked_bonus', { amount: unlockedTotal.toLocaleString('pt-BR') }) : '',
    }), { mentions: [userId, target], quotedMessage: message });
    return;
  }

  if (['presentes', 'gifts'].includes(sub)) {
    await initGiftsTable(sql.extras);
    const rows = await sql.extras.query<{ id: number; from_id: string; amount: number; status: string }>(
      `SELECT id, from_id, amount, status FROM gifts WHERE to_id = ? AND status != 'claimed' ORDER BY created_at DESC`, [userId],
    ).catch(() => []);

    if (rows.length === 0) { await session.reply(message, i18n.t('command.shopping.gift_none')); return; }

    const lines = rows.map((g) => g.status === 'wrapped'
      ? i18n.t('command.shopping.gift_line_wrapped', { id: g.id, from: shortJid(g.from_id) })
      : i18n.t('command.shopping.gift_line_locked', { id: g.id, amount: g.amount.toLocaleString('pt-BR') }));

    await session.reply(message, i18n.t('command.shopping.gift_list', { list: lines.join('\n') }));
    return;
  }

  if (['abrir-presente', 'abrirpresente', 'open-gift'].includes(sub)) {
    await initGiftsTable(sql.extras);
    const id = parseInt(a[1] ?? '', 10);
    if (Number.isNaN(id)) { await session.reply(message, i18n.t('command.shopping.gift_invalid_id')); return; }

    const gift = await sql.extras.queryOne<{ id: number; from_id: string; to_id: string; amount: number; status: string }>(
      `SELECT id, from_id, to_id, amount, status FROM gifts WHERE id = ?`, [id],
    ).catch(() => undefined);

    if (gift?.to_id !== userId || gift.status !== 'wrapped') {
      await session.reply(message, i18n.t('command.shopping.gift_not_found'));
      return;
    }

    await sql.extras.execute(`UPDATE gifts SET status = 'opened_locked' WHERE id = ?`, [id]);
    await session.reply(message, i18n.t('command.shopping.gift_opened', {
      from: shortJid(gift.from_id), amount: gift.amount.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Mercado de preço fixo
  if (['vender-jogador', 'vendajogador', 'listar-venda'].includes(sub)) {
    const itemKey = (a[1] ?? '').toLowerCase();
    const price   = parseInt(a[2] ?? '', 10);
    const qty     = Math.max(1, (Number.isNaN(parseInt(a[3] ?? '1', 10)) ? 1 : parseInt(a[3] ?? '1', 10)));

    const item = CATALOG_MAP.get(itemKey);
    if (item == null) { await session.reply(message, i18n.t('command.shopping.item_not_found', { item: itemKey })); return; }
    if (Number.isNaN(price) || price < 1) { await session.reply(message, i18n.t('command.shopping.market_invalid_price')); return; }

    const inv = await getInventory(userId, ctx);
    if ((inv[itemKey] ?? 0) < qty) {
      await session.reply(message, i18n.t('command.shopping.auction_not_enough_items', {
        item: item.name, have: inv[itemKey] ?? 0, need: qty,
      }));
      return;
    }

    await removeItem(userId, itemKey, qty, ctx);
    const now = Math.floor(Date.now() / 1_000);
    await sql.extras.execute(
      `INSERT INTO market_listings (server, seller_id, item, qty, price, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      ['default', userId, itemKey, qty, price, now],
    );

    await session.reply(message, i18n.t('command.shopping.market_listed', {
      emoji: item.emoji, name: item.name, qty, price: price.toLocaleString('pt-BR'),
    }));
    return;
  }

  if (['mercado', 'market'].includes(sub)) {
    const listings = await sql.extras.query<{ id: number; seller_id: string; item: string; qty: number; price: number }>(
      `SELECT id, seller_id, item, qty, price FROM market_listings WHERE server = 'default' ORDER BY created_at DESC LIMIT 20`,
    ).catch(() => []);

    if (listings.length === 0) {
      await session.reply(message, i18n.t('command.shopping.market_empty'));
      return;
    }

    const lines = listings.map((l) => {
      const item = CATALOG_MAP.get(l.item);
      return i18n.t('command.shopping.market_line', {
        id: l.id, emoji: item?.emoji ?? '📦', name: item?.name ?? l.item, qty: l.qty,
        price: l.price.toLocaleString('pt-BR'), seller: shortJid(l.seller_id),
      });
    });

    await session.sendText(chatId, i18n.t('command.shopping.market_list', { list: lines.join('\n') }),
      { mentions: listings.map((l) => l.seller_id), quotedMessage: message });
    return;
  }

  if (['comprar-de', 'comprarde', 'market-buy'].includes(sub)) {
    const id = parseInt(a[1] ?? '', 10);
    if (Number.isNaN(id)) { await session.reply(message, i18n.t('command.shopping.market_invalid_id')); return; }

    const listing = await sql.extras.queryOne<{ id: number; seller_id: string; item: string; qty: number; price: number }>(
      `SELECT id, seller_id, item, qty, price FROM market_listings WHERE id = ? AND server = 'default'`, [id],
    ).catch(() => undefined);

    if (listing == null) { await session.reply(message, i18n.t('command.shopping.market_not_found')); return; }
    if (listing.seller_id === userId) { await session.reply(message, i18n.t('command.shopping.market_own_listing')); return; }

    const user = await sql.users.upsert(userId);
    if (user.coins < listing.price) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: listing.price.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    const deleted = await sql.extras.execute(`DELETE FROM market_listings WHERE id = ?`, [listing.id]);
    if (deleted.affectedRows === 0) { await session.reply(message, i18n.t('command.shopping.market_not_found')); return; }

    await sql.users.addCoins(userId, 'default', -(listing.price));
    await sql.users.upsert(listing.seller_id);
    await sql.users.addCoins(listing.seller_id, 'default', listing.price);
    await addItem(userId, listing.item, listing.qty, ctx);

    const item = CATALOG_MAP.get(listing.item);
    await session.sendText(chatId, i18n.t('command.shopping.market_bought', {
      buyer: shortJid(userId), seller: shortJid(listing.seller_id),
      emoji: item?.emoji ?? '📦', name: item?.name ?? listing.item, qty: listing.qty, price: listing.price.toLocaleString('pt-BR'),
    }), { mentions: [userId, listing.seller_id], quotedMessage: message });
    return;
  }

  if (['cancelar-venda', 'cancelarvenda', 'market-cancel'].includes(sub)) {
    const id = parseInt(a[1] ?? '', 10);
    if (Number.isNaN(id)) { await session.reply(message, i18n.t('command.shopping.market_invalid_id')); return; }

    const listing = await sql.extras.queryOne<{ id: number; seller_id: string; item: string; qty: number }>(
      `SELECT id, seller_id, item, qty FROM market_listings WHERE id = ? AND server = 'default'`, [id],
    ).catch(() => undefined);

    if (listing?.seller_id !== userId) {
      await session.reply(message, i18n.t('command.shopping.market_not_yours'));
      return;
    }

    await sql.extras.execute(`DELETE FROM market_listings WHERE id = ?`, [listing.id]);
    await addItem(userId, listing.item, listing.qty, ctx);

    const item = CATALOG_MAP.get(listing.item);
    await session.reply(message, i18n.t('command.shopping.market_cancelled', {
      emoji: item?.emoji ?? '📦', name: item?.name ?? listing.item, qty: listing.qty,
    }));
    return;
  }

  // Leilão: `!shop leiloar <item> <lance inicial> [qtd]`
  if (['leiloar', 'auction', 'leilao'].includes(sub)) {
    if (getAuction(chatId) != null) {
      await session.reply(message, i18n.t('command.shopping.auction_already_active'));
      return;
    }

    const itemKey    = (a[1] ?? '').toLowerCase();
    const startBid    = parseInt(a[2] ?? '', 10);
    const qty         = Math.max(1, (Number.isNaN(parseInt(a[3] ?? '1', 10)) ? 1 : parseInt(a[3] ?? '1', 10)));

    const item = CATALOG_MAP.get(itemKey);
    if (item == null) {
      await session.reply(message, i18n.t('command.shopping.item_not_found', { item: itemKey }));
      return;
    }
    if (Number.isNaN(startBid) || startBid < 1) {
      await session.reply(message, i18n.t('command.shopping.auction_invalid_bid'));
      return;
    }

    const inv = await getInventory(userId, ctx);
    if ((inv[itemKey] ?? 0) < qty) {
      await session.reply(message, i18n.t('command.shopping.auction_not_enough_items', {
        item: item.name, have: inv[itemKey] ?? 0, need: qty,
      }));
      return;
    }

    await removeItem(userId, itemKey, qty, ctx);

    const endsAt = Date.now() + AUCTION_DURATION_MS;
    const timer  = setTimeout(() => { background(closeAuction(chatId, ctx)); }, AUCTION_DURATION_MS);
    setAuction({ chatId, sellerId: userId, item: itemKey, qty, currentBid: startBid, currentBidder: null, endsAt, timer });

    await session.sendText(chatId, i18n.t('command.shopping.auction_started', {
      seller: shortJid(userId), emoji: item.emoji, name: item.name, qty,
      bid: startBid.toLocaleString('pt-BR'), minutes: Math.round(AUCTION_DURATION_MS / 60_000),
    }), { mentions: [userId], quotedMessage: message });
    return;
  }

  // Lance: `!shop lance <valor>`
  if (['lance', 'bid'].includes(sub)) {
    const state = getAuction(chatId);
    if (state == null) { await session.reply(message, i18n.t('command.shopping.auction_none')); return; }
    if (state.sellerId === userId) { await session.reply(message, i18n.t('command.shopping.auction_own_item')); return; }

    const bid = parseInt(a[1] ?? '', 10);
    const min = minNextBid(state);
    if (Number.isNaN(bid) || bid < min) {
      await session.reply(message, i18n.t('command.shopping.auction_bid_too_low', { min: min.toLocaleString('pt-BR') }));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < bid) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: bid.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    // Escrow: debita o novo lance agora e reembolsa o lance anterior (se houver).
    await sql.users.addCoins(userId, 'default', -(bid));
    if (state.currentBidder != null) {
      await sql.users.upsert(state.currentBidder);
      await sql.users.addCoins(state.currentBidder, 'default', state.currentBid);
    }

    // Anti-snipe: lance nos últimos 30s estende o leilão.
    const now = Date.now();
    let endsAt = state.endsAt;
    if (endsAt - now < AUCTION_ANTI_SNIPE_MS) {
      clearTimeout(state.timer);
      endsAt = now + AUCTION_ANTI_SNIPE_MS;
      state.timer = setTimeout(() => { background(closeAuction(chatId, ctx)); }, AUCTION_ANTI_SNIPE_MS);
    }

    setAuction({ ...state, currentBid: bid, currentBidder: userId, endsAt });

    const item = CATALOG_MAP.get(state.item);
    await session.sendText(chatId, i18n.t('command.shopping.auction_bid_placed', {
      bidder: shortJid(userId), emoji: item?.emoji ?? '📦', name: item?.name ?? state.item,
      bid: bid.toLocaleString('pt-BR'), remaining: formatRemainingMs(endsAt - now),
    }), { mentions: [userId], quotedMessage: message });
    return;
  }

  // Sabotagem: zera o saldo de coins de um rival
  if (['sabotar', 'sabotagem', 'zerar', 'destruir'].includes(sub)) {
    const target = (message.mentions ?? []).find((j) => j !== userId);
    if (target == null) {
      await session.reply(message, i18n.t('command.shopping.sabotage_no_target'));
      return;
    }

    // Alvo com `!shop protecao` ativa é imune.
    if (await hasProtection(target, 'default', sql.general)) {
      await session.reply(message, i18n.t('command.shopping.sabotage_protected', { target: shortJid(target) }));
      return;
    }

    // Contas novas são imunes.
    if (await isNewAccount(ctx, target)) {
      await session.reply(message, i18n.t('command.shopping.target_too_new', { target: shortJid(target) }));
      return;
    }

    // Cooldown por par de usuários.
    const cd = await checkPvpCooldown(userId, target, 'sabotage', sql.general);
    if (!cd.allowed) {
      await session.reply(message, i18n.t('command.shopping.pvp_cooldown', {
        target: shortJid(target), remaining: formatRemaining(cd.remainingSec),
      }));
      return;
    }

    const user = await sql.users.upsert(userId);
    if (user.coins < POWER_PRICES.sabotage) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: POWER_PRICES.sabotage.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    const targetUser = await sql.users.upsert(target);
    if (targetUser.coins <= 0) {
      await session.reply(message, i18n.t('command.shopping.sabotage_already_broke', { target: shortJid(target) }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(POWER_PRICES.sabotage));
    await sql.users.update(target, 'default', { coins: 0 });
    await markPvpUsed(userId, target, 'sabotage', sql.general);
    await logPvpAction(userId, target, 'sabotage', sql.general);

    await session.sendText(chatId, i18n.t('command.shopping.sabotage_done', {
      caster: shortJid(userId), target: shortJid(target), lost: targetUser.coins.toLocaleString('pt-BR'),
    }), { mentions: [userId, target], quotedMessage: message });
    await tryUnlockAndAnnounce(ctx, userId, 'first_sabotage_caster', chatId);
    await tryUnlockAndAnnounce(ctx, target, 'first_sabotage_victim', chatId);
    return;
  }

  // Caixa misteriosa (loot box)
  if (['caixa', 'surpresa', 'lootbox', 'mystery'].includes(sub)) {
    const user = await sql.users.upsert(userId);
    if (user.coins < LOOTBOX_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: LOOTBOX_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }
    await sql.users.addCoins(userId, 'default', -(LOOTBOX_PRICE));

    const prize = pickWeighted(LOOTBOX_TABLE);
    let resultText: string;

    switch (prize.kind) {
      case 'coins_small': case 'coins_big': {
        const amount = prize.kind === 'coins_big'
          ? 3_000 + Math.floor(randomFloat() * 4_000)
          : 300 + Math.floor(randomFloat() * 700);
        await sql.users.upsert(userId);
        await sql.users.addCoins(userId, 'default', amount);
        resultText = i18n.t('command.shopping.lootbox_coins', { amount: amount.toLocaleString('pt-BR') });
        break;
      }
      case 'luck': case 'shield': {
        const total = await addEffect(userId, 'default', prize.kind, 3, sql.general);
        resultText = i18n.t('command.shopping.lootbox_effect', { label: EFFECT_LABELS[prize.kind], total, cap: EFFECT_CAPS[prize.kind] });
        break;
      }
      case 'nada':
        resultText = i18n.t('command.shopping.lootbox_nothing');
        break;
      default: {
        const mat = prize.kind as MaterialKey;
        const amount = 10 + Math.floor(randomFloat() * 30);
        await ctx.sql.general.execute(
          `UPDATE leveling SET ${mat}=${mat}+? WHERE user_id=? AND group_id='global' AND server='default'`,
          [amount as QueryParam, userId as QueryParam],
        ).catch(() => void 0);
        resultText = i18n.t('command.shopping.lootbox_material', { emoji: MATERIAL_EMOJIS[mat], amount, mat });
      }
    }

    await session.reply(message, i18n.t('command.shopping.lootbox_result', { result: resultText }));
    return;
  }

  // "Sorte do Zé": aposta cosmética imediata
  if (['sorte-do-ze', 'sortedoze', 'zé', 'ze'].includes(sub)) {
    const user = await sql.users.upsert(userId);
    if (user.coins < SORTE_DO_ZE_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: SORTE_DO_ZE_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    const won   = randomFloat() < 0.5;
    const payout = won ? SORTE_DO_ZE_PRICE * 2 : Math.round(SORTE_DO_ZE_PRICE / 2);
    await sql.users.addCoins(userId, 'default', -(SORTE_DO_ZE_PRICE + payout));

    await session.reply(message, i18n.t(
      won ? 'command.shopping.sorte_ze_win' : 'command.shopping.sorte_ze_lose',
      { amount: payout.toLocaleString('pt-BR'), cost: SORTE_DO_ZE_PRICE.toLocaleString('pt-BR') },
    ));
    return;
  }

  // "Vidência": previsão aleatória da próxima caixa
  if (['videncia', 'vidente', 'previsao'].includes(sub)) {
    const user = await sql.users.upsert(userId);
    if (user.coins < VIDENCIA_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: VIDENCIA_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }
    await sql.users.addCoins(userId, 'default', -(VIDENCIA_PRICE));

    const fakePrize = pickWeighted(LOOTBOX_TABLE);
    const label = VIDENCIA_LABELS[fakePrize.kind] ?? fakePrize.kind;
    await session.reply(message, i18n.t('command.shopping.videncia_result', { label }));
    return;
  }

  // Troféu irônico de "Mais Pobre"
  if (['troco-pobre', 'trofeu-pobre', 'maispobre'].includes(sub)) {
    const user = await sql.users.upsert(userId);
    if (user.coins > TROPHY_POOR_MAX_COINS) {
      await session.reply(message, i18n.t('command.shopping.trophy_poor_too_rich', { max: TROPHY_POOR_MAX_COINS.toLocaleString('pt-BR') }));
      return;
    }
    if (user.coins < TROPHY_POOR_PRICE) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: TROPHY_POOR_PRICE.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(TROPHY_POOR_PRICE));
    await addItem(userId, 'trofeu_pobre', 1, ctx);
    await session.sendText(chatId, i18n.t('command.shopping.trophy_poor_bought', { caster: shortJid(userId) }),
      { mentions: [userId], quotedMessage: message });
    return;
  }

  // Loteria coletiva: `!shop bilhete [qtd]` / `bilhete sortear|pote`
  if (['bilhete', 'loteria', 'lottery'].includes(sub)) {
    const action = (a[1] ?? '').toLowerCase();

    if (action === 'pote' || action === 'pot') {
      const pool = await getPool(chatId, sql.general);
      await session.reply(message, i18n.t('command.shopping.lottery_pot', {
        pot: pool.pot.toLocaleString('pt-BR'), tickets: pool.tickets.length,
        min: LOTTERY_MIN_POT_TO_DRAW.toLocaleString('pt-BR'),
      }));
      return;
    }

    if (action === 'sortear' || action === 'draw') {
      const pool = await getPool(chatId, sql.general);
      if (!canManualDraw(pool)) {
        await session.reply(message, i18n.t('command.shopping.lottery_not_ready'));
        return;
      }
      const result = await drawWinner(chatId, sql.general);
      if (result == null) {
        await session.reply(message, i18n.t('command.shopping.lottery_empty'));
        return;
      }
      await sql.users.upsert(result.winner);
      await sql.users.addCoins(result.winner, 'default', result.amount);
      await session.sendText(chatId, i18n.t('command.shopping.lottery_winner', {
        winner: shortJid(result.winner), amount: result.amount.toLocaleString('pt-BR'),
      }), { mentions: [result.winner], quotedMessage: message });
      await tryUnlockAndAnnounce(ctx, result.winner, 'first_lottery_win', chatId);
      return;
    }

    // Compra de bilhete(s) - padrão.
    const qty  = Math.max(1, (Number.isNaN(parseInt(a[1] ?? '1', 10)) ? 1 : parseInt(a[1] ?? '1', 10)));
    const cost = LOTTERY_TICKET_PRICE * qty;
    const user = await sql.users.upsert(userId);
    if (user.coins < cost) {
      await session.reply(message, i18n.t('command.shopping.not_enough_coins', {
        cost: cost.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, 'default', -(cost));
    const pool = await buyTicket(chatId, userId, qty, sql.general);

    await session.reply(message, i18n.t('command.shopping.lottery_ticket_bought', {
      qty, cost: cost.toLocaleString('pt-BR'), balance: (user.coins - cost).toLocaleString('pt-BR'),
      pot: pool.pot.toLocaleString('pt-BR'), tickets: pool.tickets.length,
    }));

    // Sorteio automático quando o pote atinge o mínimo (não precisa de scheduler).
    if (isDrawReady(pool)) {
      const result = await drawWinner(chatId, sql.general);
      if (result != null) {
        await sql.users.upsert(result.winner);
        await sql.users.addCoins(result.winner, 'default', result.amount);
        await session.sendText(chatId, i18n.t('command.shopping.lottery_winner', {
          winner: shortJid(result.winner), amount: result.amount.toLocaleString('pt-BR'),
        }), { mentions: [result.winner] });
        await tryUnlockAndAnnounce(ctx, result.winner, 'first_lottery_win', chatId);
      }
    }
    return;
  }

  // Fallback
  await session.reply(message, [
    `🏪 *Loja — Subcomandos:*`,
    ``,
    `\`shop\`                     → Catálogo de itens`,
    `\`buy <item> [qtd]\`         → Comprar`,
    `\`sell <item|mat> [qtd]\`    → Vender`,
    `\`inventory\`                → Inventário`,
    `\`convert <item> [qtd]\`     → Tabela de conversão`,
    `\`top\`                      → Ranking de riqueza (conta)`,
    `\`top-poderoso\`             → Ranking de quem mais investiu em poder`,
    ``,
    `🎮 *Itens de Poder* (\`!shop poderes\` pra ver preços):`,
    `\`sorte [qtd]\`              → 🍀 Aumenta sua chance de sucesso em jogos`,
    `\`seguro [qtd]\`             → 🛡️ Reduz suas perdas em jogos`,
    `\`escudo [qtd]\`             → 🕵️ Reduz a chance de OUTROS te roubarem`,
    `\`xp-boost [qtd]\`           → ⚡ Mais XP em pacotes e mineração`,
    `\`redutor-cooldown [qtd]\`   → ⏱️ Menos espera em pesca/pets/trabalho`,
    `\`sorte-turbo [qtd] [h]\`    → 🍀⏱️ Sorte temporária, mais barata`,
    `\`seguro-turbo [qtd] [h]\`   → 🛡️⏱️ Seguro temporário, mais barato`,
    `\`vip [bronze|prata|ouro]\`  → 👑 Status VIP em 3 tiers (bônus real em coins)`,
    `\`protecao [h]\`             → 🛡️✨ Imunidade a sabotagem (permanente ou por h horas)`,
    `\`faro @user\`               → 🕵️ Descobre o tier de saldo de alguém antes de roubar`,
    `\`amaldicoar @user [qtd]\`   → 💀 Reduz a sorte de um rival (PvP, com cooldown)`,
    `\`abencoar @user [qtd]\`     → ✨ Doa sorte pra um amigo`,
    `\`sabotar @user\`            → 💣 Zera o saldo de um rival (caríssimo, com cooldown)`,
    `\`caixa\`                    → 🎁 Caixa misteriosa (loot box)`,
    `\`bilhete [qtd]\`            → 🎟️ Compra bilhete(s) do pote coletivo do grupo`,
    `\`bilhete pote\`             → 📊 Vê o pote/bilhetes atuais`,
    `\`bilhete sortear\`          → 🎲 Sorteia o pote manualmente (com cooldown)`,
    `\`efeitos\`                  → 📊 Seus poderes ativos`,
    ``,
    `🔨 *Crafting & Comércio:*`,
    `\`receitas\`                 → Lista o que dá pra forjar`,
    `\`forjar <receita>\`         → Combina itens do inventário em um item novo`,
    `\`leiloar <item> <lance> [qtd]\` → Leilão entre membros do grupo`,
    `\`lance <valor>\`            → Dá um lance no leilão ativo`,
    `\`vender-jogador <item> <preco> [qtd]\` → Anuncia no mercado a preço fixo`,
    `\`mercado\`                  → Vê os anúncios ativos`,
    `\`comprar-de <id>\`          → Compra um anúncio do mercado`,
    `\`cancelar-venda <id>\`      → Cancela seu próprio anúncio`,
    ``,
    `🤝 *Social:*`,
    `\`apadrinhar @user\`         → Vira padrinho/madrinha de um novato`,
    `\`presente @user <valor>\`   → Manda um presente em cadeia`,
    `\`presentes\`                → Vê seus presentes recebidos`,
    `\`abrir-presente <id>\`      → Abre um presente embrulhado`,
    ``,
    `🏛️ *Economia coletiva:*`,
    `\`pack xp <qtd>\`            → 📦 Compra XP direto com coins`,
    `\`investir-guilda <qtd>\`    → 🏰 Investe coins num bônus coletivo pra guilda inteira`,
    ``,
    `🎖️ *Progressão:*`,
    `\`conquistas\`               → 🏆 Suas conquistas desbloqueadas`,
    `\`titulo <texto>\`           → ✨ Compra/troca seu título customizado (\`!perfil\`)`,
    ``,
    `🎉 *Curiosidade/Humor:*`,
    `\`sorte-do-ze\`              → 🎲 Gamble instantâneo: 50% dobra, 50% perde metade`,
    `\`videncia\`                 → 🔮 "Previsão" aleatória e falsa (é só brincadeira!)`,
    `\`troco-pobre\`              → 🥄 Troféu irônico, só pra quem tá zerado`,
    ``,
    `🛡️ *Moderação:*`,
    `\`historico\`                → 📜 Últimos ataques PvP (admin/moderador)`,
    ``,
    `💼 Saldo, pagamentos e doações: \`!eco\``,
    `🏦 Cofre seguro (depósito/saque): \`!banco\``,
    `🎯 Missões diárias: \`!missoes\``,
    `📈 Bolsa de valores: \`!bolsa\``,
    `🏆 Ranking mensal (temporada): \`!temporada\``,
    `💼 Trabalhos passivos: \`!trabalhar\``,
    `🏦 Empréstimos: \`!emprestimo\``,
  ].join('\n'));
}

export const meta = {
  name:        'shopping',
  aliases:     ['shop', 'shopping', 'loja', 'store', 'buy', 'comprar', 'sell', 'vender',
                'inventory', 'inv'],
  description: 'Loja: catálogo, compra, venda, inventário, conversão, itens de poder (sorte, seguro, escudo anti-roubo, maldição, sabotagem, proteção, caixa misteriosa), pacotes de XP, investimento coletivo de guilda, loteria em grupo, crafting/leilão/mercado, conquistas, título customizado e itens de humor.',
  requiredLevel: 'user' as const,
  usage:       '!shop | buy | sell | inventory | convert | top | top-poderoso | poderes | sorte[-turbo] | seguro[-turbo] | escudo | vip [tier] | protecao | faro @user | amaldicoar @user | abencoar @user | sabotar @user | caixa | bilhete | forjar <receita> | leiloar <item> <lance> | lance <valor> | vender-jogador <item> <preco> | mercado | comprar-de <id> | pack xp <qtd> | investir-guilda <qtd> | conquistas | titulo <texto> | historico | efeitos',
  category:    'economy',
} as const;

export default { handler, meta };
export { handler };