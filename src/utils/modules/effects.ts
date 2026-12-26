// Itens de poder da loja (`!shop`).

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export type EffectKind = 'luck' | 'shield' | 'curse' | 'vip' | 'protecao' | 'escudo_roubo' | 'xp_boost' | 'cooldown_reducer';

export const EFFECT_KINDS: readonly EffectKind[] = ['luck', 'shield', 'curse', 'vip', 'protecao', 'escudo_roubo', 'xp_boost', 'cooldown_reducer'] as const;

/** Teto de acúmulo (em pontos percentuais) pra cada efeito - evita "pay to win" sem limite. */
export const EFFECT_CAPS: Record<EffectKind, number> = {
  luck:         25,   // até +25pp de chance de sucesso em jogos
  shield:       50,   // até -50% no valor perdido quando o jogo dá errado
  curse:        20,   // até -20pp de chance de sucesso da vítima
  vip:          3,    // tier: 0=nenhum, 1=bronze, 2=prata, 3=ouro
  protecao:     1,    // booleano (0 ou 1) — imunidade a `!shop sabotar`
  escudo_roubo: 20,   // até -20pp na chance de sucesso de quem tentar te roubar
  xp_boost:     50,   // até +50% de XP em pacotes/mineração
  cooldown_reducer: 40, // até -40% no tempo de espera de pesca/pets/trabalho
};

export const VIP_TIER_NAMES: Record<number, string> = { 0: '', 1: 'Bronze', 2: 'Prata', 3: 'Ouro' };
export const VIP_TIER_EMOJIS: Record<number, string> = { 0: '', 1: '🥉', 2: '🥈', 3: '🥇' };

/** Bônus multiplicativo em coins ganhos em pesca/fazenda/tesouro, por tier de VIP. */
export const VIP_REWARD_MULTIPLIER: Record<number, number> = { 0: 1.0, 1: 1.02, 2: 1.05, 3: 1.10 };

export const EFFECT_LABELS: Record<EffectKind, string> = {
  luck:         '🍀 Sorte',
  shield:       '🛡️ Seguro',
  curse:        '💀 Maldição',
  vip:          '👑 VIP',
  protecao:     '🛡️✨ Proteção',
  escudo_roubo: '🕵️ Escudo Anti-Roubo',
  xp_boost:     '⚡ Turbo de XP',
  cooldown_reducer: '⏱️ Redutor de Cooldown',
};

/** Multiplicador de XP (1.0 = sem boost) a partir do efeito `xp_boost` do usuário. */
export async function getXpBoostMultiplier(userId: string, server: string, db: IDatabase): Promise<number> {
  const pct = await getEffect(userId, server, 'xp_boost', db);
  return 1 + pct / 100;
}

/** Fator de redução de cooldown (0 = nenhum, 0.4 = -40%) a partir do efeito `cooldown_reducer`. */
export async function getCooldownReduction(userId: string, server: string, db: IDatabase): Promise<number> {
  const pct = await getEffect(userId, server, 'cooldown_reducer', db);
  return pct / 100;
}

/** Label completo do badge VIP pro tier atual (ex: "👑🥇 VIP Ouro"), ou '' se tier 0. */
export function vipBadgeLabel(tier: number): string {
  if (tier <= 0) return '';
  return `👑${VIP_TIER_EMOJIS[tier] ?? ''} VIP ${VIP_TIER_NAMES[tier] ?? ''}`.trim();
}

/** Tier de VIP atual do usuário (0 = não é VIP). */
export async function getVipTier(userId: string, server: string, db: IDatabase): Promise<number> {
  return getEffect(userId, server, 'vip', db);
}

/** Multiplicador de recompensa (pesca/fazenda/tesouro) pro tier de VIP do usuário. */
export async function getVipRewardMultiplier(userId: string, server: string, db: IDatabase): Promise<number> {
  const tier = await getVipTier(userId, server, db);
  return VIP_REWARD_MULTIPLIER[tier] ?? 1.0;
}

/**
 * "Upgrade" de tier - diferente de `addEffect` (que soma), isso ELEVA o tier atual pro `targetTier` se
 * ele for maior (nunca rebaixa).
 */
export async function upgradeVipTier(userId: string, server: string, targetTier: number, db: IDatabase): Promise<number> {
  const current = await getVipTier(userId, server, db);
  if (targetTier <= current) return current;
  const delta = targetTier - current;
  return addEffect(userId, server, 'vip', delta, db);
}

interface EffectRow { kind: string; value: number; expires_at: number | null; }

/** Lê todos os efeitos ativos (não expirados) de um usuário. */
export async function getActiveEffects(
  userId: string, server: string, db: IDatabase,
): Promise<Partial<Record<EffectKind, number>>> {
  const now  = Math.floor(Date.now() / 1_000);
  const rows = await db.query<EffectRow>(
    `SELECT kind, value, expires_at FROM user_effects
     WHERE user_id = ? AND server = ? AND (expires_at IS NULL OR expires_at > ?)`,
    [userId as QueryParam, server as QueryParam, now as QueryParam],
  ).catch(() => []);

  const out: Partial<Record<EffectKind, number>> = {};
  for (const r of rows) {
    if (EFFECT_KINDS.includes(r.kind as EffectKind)) out[r.kind as EffectKind] = r.value;
  }
  return out;
}

/** Lê o valor de um único efeito (0 se não tiver). */
export async function getEffect(
  userId: string, server: string, kind: EffectKind, db: IDatabase,
): Promise<number> {
  const now = Math.floor(Date.now() / 1_000);
  const row = await db.queryOne<{ value: number }>(
    `SELECT value FROM user_effects
     WHERE user_id = ? AND server = ? AND kind = ? AND (expires_at IS NULL OR expires_at > ?)`,
    [userId as QueryParam, server as QueryParam, kind as QueryParam, now as QueryParam],
  ).catch(() => null);
  return row?.value ?? 0;
}

/** Empilha (soma) um efeito no usuário, respeitando `EFFECT_CAPS`. */
export async function addEffect(
  userId: string, server: string, kind: EffectKind, delta: number, db: IDatabase,
): Promise<number> {
  return upsertEffect(userId, server, kind, delta, null, db);
}

/**
 * Empilha um efeito temporário ("turbo") com expiração - variante barata e de curto prazo dos itens de
 * poder permanentes.
 */
export async function addTimedEffect(
  userId: string, server: string, kind: EffectKind, delta: number, ttlSeconds: number, db: IDatabase,
): Promise<{ value: number; expiresAt: number }> {
  const now       = Math.floor(Date.now() / 1_000);
  const expiresAt = now + Math.max(1, ttlSeconds);
  const value     = await upsertEffect(userId, server, kind, delta, expiresAt, db);
  return { value, expiresAt };
}

/** Implementação compartilhada de `addEffect`/`addTimedEffect`. */
async function upsertEffect(
  userId: string, server: string, kind: EffectKind, delta: number, expiresAt: number | null, db: IDatabase,
): Promise<number> {
  const now = Math.floor(Date.now() / 1_000);
  const existing = await db.queryOne<EffectRow>(
    `SELECT kind, value, expires_at FROM user_effects
     WHERE user_id = ? AND server = ? AND kind = ? AND (expires_at IS NULL OR expires_at > ?)`,
    [userId as QueryParam, server as QueryParam, kind as QueryParam, now as QueryParam],
  ).catch(() => null);

  const current = existing?.value ?? 0;
  const capped  = Math.max(0, Math.min(EFFECT_CAPS[kind], current + delta));
  // Nunca regride um efeito permanente (expires_at NULL) para temporário —
  // se já existe permanente ativo, a nova expiração fica NULL mesmo que a
  // compra atual seja de uma variante turbo.
  const finalExpiresAt = existing != null && existing.expires_at == null ? null : expiresAt;

  await db.execute(
    `INSERT INTO user_effects (user_id, server, kind, value, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, server, kind) DO UPDATE SET value = ?, expires_at = ?, updated_at = ?`,
    [userId as QueryParam, server as QueryParam, kind as QueryParam, capped as QueryParam,
     finalExpiresAt as QueryParam, now as QueryParam,
     capped as QueryParam, finalExpiresAt as QueryParam, now as QueryParam],
  );
  return capped;
}

/** `true` se o usuário tem VIP ativo. */
export async function isVip(userId: string, server: string, db: IDatabase): Promise<boolean> {
  return (await getEffect(userId, server, 'vip', db)) > 0;
}

/**
 * Bônus/penalidade líquida de CHANCE (em pontos percentuais) pra jogos como `!roubar`/`!duelo`: sorte
 * própria menos maldições que sofreu.
 */
export async function getNetChanceBonus(userId: string, server: string, db: IDatabase): Promise<number> {
  const [luck, curse] = await Promise.all([
    getEffect(userId, server, 'luck', db),
    getEffect(userId, server, 'curse', db),
  ]);
  return luck - curse;
}

/**
 * Redução (negativa, em pp) a aplicar na chance de sucesso de quem tenta roubar `victimId` - defesa
 * passiva do `escudo_roubo`.
 */
export async function getVictimDefenseMalus(victimId: string, server: string, db: IDatabase): Promise<number> {
  const escudo = await getEffect(victimId, server, 'escudo_roubo', db);
  return -escudo;
}

/** Aplica o `shield` (seguro) sobre um valor de perda, reduzindo-o proporcionalmente. */
export async function applyShield(userId: string, server: string, amount: number, db: IDatabase): Promise<number> {
  const shield = await getEffect(userId, server, 'shield', db);
  if (shield <= 0) return amount;
  return Math.max(0, Math.round(amount * (1 - shield / 100)));
}

/** `true` se o usuário tem proteção ativa contra `!shop sabotar`. */
export async function hasProtection(userId: string, server: string, db: IDatabase): Promise<boolean> {
  return (await getEffect(userId, server, 'protecao', db)) > 0;
}
