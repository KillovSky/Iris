// Conquistas da loja: marcos desbloqueáveis de progressão.

import type { IDatabase, QueryParam } from '../../contracts/database.js';

export type AchievementKey =
  | 'first_purchase'   // primeira compra na loja (qualquer item/poder)
  | 'first_vip'        // virou VIP pela primeira vez
  | 'first_steal_win'  // primeiro roubo do submeta de sabotagem: caster de sabotagem
  | 'first_sabotage_caster'
  | 'first_sabotage_victim'
  | 'first_guild_invest'
  | 'first_lottery_win'
  | 'first_pet_adopt'       // adotou o primeiro pet
  | 'first_pet_battle_win'  // venceu a primeira batalha de pets
  | 'pet_level_10'          // pet chegou ao nível 10
  | 'first_harvest'         // colheu pela primeira vez na fazenda
  | 'full_farm_harvest'     // colheu todos os canteiros prontos de uma vez
  | 'first_fertilizer_use'; // usou adubo (ciclo pet → fazenda) pela primeira vez

export interface AchievementDef {
  readonly key:      AchievementKey;
  readonly emoji:    string;
  readonly label:    string;
  readonly desc:     string;
  /** Recompensa única em coins, creditada só na primeira vez que desbloqueia. */
  readonly rewardCoins: number;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { key: 'first_purchase',        emoji: '🛍️', label: 'Primeira Compra',        desc: 'Comprou algo na loja pela primeira vez.',                 rewardCoins: 100 },
  { key: 'first_vip',             emoji: '👑', label: 'Realeza',                desc: 'Virou VIP pela primeira vez.',                             rewardCoins: 500 },
  { key: 'first_sabotage_caster', emoji: '💣', label: 'Sabotador(a)',           desc: 'Sabotou um rival pela primeira vez.',                      rewardCoins: 200 },
  { key: 'first_sabotage_victim', emoji: '🩹', label: 'Sobrevivente',           desc: 'Sobreviveu à sua primeira sabotagem.',                     rewardCoins: 300 },
  { key: 'first_guild_invest',    emoji: '🏰', label: 'Cooperativo(a)',         desc: 'Investiu no fundo coletivo da própria guilda.',            rewardCoins: 150 },
  { key: 'first_lottery_win',     emoji: '🎟️', label: 'Sortudo(a)',             desc: 'Ganhou o pote da loteria coletiva do grupo.',              rewardCoins: 0 },
  { key: 'first_pet_adopt',       emoji: '🐾', label: 'Novo Amiguinho',         desc: 'Adotou seu primeiro pet.',                                 rewardCoins: 50 },
  { key: 'first_pet_battle_win',  emoji: '⚔️', label: 'Vencedor(a) de Arena',   desc: 'Venceu sua primeira batalha de pets.',                     rewardCoins: 100 },
  { key: 'pet_level_10',          emoji: '🌟', label: 'Pet Veterano',           desc: 'Seu pet chegou ao nível 10.',                              rewardCoins: 250 },
  { key: 'first_harvest',         emoji: '🌾', label: 'Primeira Colheita',      desc: 'Colheu sua primeira plantação na fazenda.',                rewardCoins: 50 },
  { key: 'full_farm_harvest',     emoji: '🚜', label: 'Fazendeiro(a) Completo', desc: 'Colheu todos os canteiros prontos de uma vez só.',         rewardCoins: 150 },
  { key: 'first_fertilizer_use',  emoji: '💩', label: 'Reciclador(a)',          desc: 'Usou adubo do seu pet pra acelerar a fazenda pela 1ª vez.', rewardCoins: 75 },
] as const;

const DEFS_BY_KEY = new Map(ACHIEVEMENTS.map((a) => [a.key, a]));

/** Cria a tabela de conquistas se não existir - idempotente. */
export async function initAchievementsTable(db: IDatabase): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS achievements (
      user_id     TEXT    NOT NULL,
      server      TEXT    NOT NULL DEFAULT 'default',
      key         TEXT    NOT NULL,
      unlocked_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, server, key)
    )
  `).catch(() => void 0);
}

/** Lê todas as chaves de conquistas já desbloqueadas por um usuário. */
export async function getUnlockedAchievements(userId: string, server: string, db: IDatabase): Promise<AchievementKey[]> {
  await initAchievementsTable(db);
  const rows = await db.query<{ key: string }>(
    `SELECT key FROM achievements WHERE user_id = ? AND server = ?`,
    [userId as QueryParam, server as QueryParam],
  ).catch(() => []);
  return rows.map((r) => r.key as AchievementKey).filter((k) => DEFS_BY_KEY.has(k));
}

/** Tenta desbloquear uma conquista. */
export async function unlockAchievement(
  userId: string, server: string, key: AchievementKey, db: IDatabase,
): Promise<AchievementDef | null> {
  await initAchievementsTable(db);
  const now = Math.floor(Date.now() / 1_000);

  const result = await db.execute(
    `INSERT INTO achievements (user_id, server, key, unlocked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, server, key) DO NOTHING`,
    [userId as QueryParam, server as QueryParam, key as QueryParam, now as QueryParam],
  ).catch(() => null);

  // `affectedRows === 0` significa que o `ON CONFLICT DO NOTHING` bateu -
  // ou seja, o usuário já tinha essa conquista. Só retorna a definição
  // (pra anunciar/recompensar) quando a linha é de fato nova.
  if (result == null || result.affectedRows === 0) return null;

  return DEFS_BY_KEY.get(key) ?? null;
}
