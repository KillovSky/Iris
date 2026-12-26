// Constantes da economia de materiais (mineração), compartilhadas por `shopping`, `cheats` e
// `games` (comando `!steal`).

export type MaterialKey = 'stone' | 'wood' | 'iron' | 'gold' | 'rubi' | 'diamond';

export const MATERIAL_EMOJIS: Record<MaterialKey, string> = {
  stone: '🪨', wood: '🪵', iron: '⚙️', gold: '🟡', rubi: '🔴', diamond: '💎',
};

/** Valor base em coins por unidade (usado em conversões/vendas). */
export const MATERIAL_VALUE: Record<MaterialKey, number> = {
  stone: 2, wood: 3, iron: 10, gold: 50, rubi: 200, diamond: 1_000,
};

export const MATERIAL_KEYS = Object.keys(MATERIAL_VALUE) as MaterialKey[];

/** Escopo fixo usado por todo o sistema de materiais (compartilhado com `!mine`). */
export const MATERIALS_GROUP  = 'global';
export const MATERIALS_SERVER = 'default';
