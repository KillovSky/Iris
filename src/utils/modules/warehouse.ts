// Armazém: progressão da mineração, complementar às picaretas.

export interface WarehouseLevel {
  readonly level:      number;
  readonly price:       number; // custo pra subir PRA este nível (a partir do anterior)
  readonly yieldBonus:  number; // multiplicador aplicado aos materiais (1.0 = sem bônus)
}

export const WAREHOUSE_LEVELS: readonly WarehouseLevel[] = [
  { level: 0, price: 0,      yieldBonus: 1.00 },
  { level: 1, price: 2_000,  yieldBonus: 1.10 },
  { level: 2, price: 5_000,  yieldBonus: 1.20 },
  { level: 3, price: 12_000, yieldBonus: 1.35 },
  { level: 4, price: 25_000, yieldBonus: 1.50 },
  { level: 5, price: 50_000, yieldBonus: 1.70 },
] as const;

export const MAX_WAREHOUSE_LEVEL = WAREHOUSE_LEVELS.length - 1;

export function getWarehouseLevel(level: number): WarehouseLevel {
  return WAREHOUSE_LEVELS[Math.max(0, Math.min(level, MAX_WAREHOUSE_LEVEL))]!;
}
