// Loja rotativa: 2 itens em destaque por dia, com desconto.

export interface FeaturedItem {
  key:         string;
  discountPct: number; // 15-30
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function todayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** Escolhe (deterministicamente) 2 itens do catálogo pra destacar hoje, com desconto de 15-30%. */
export function getDailyFeatured(catalogKeys: readonly string[], date: Date = new Date()): FeaturedItem[] {
  if (catalogKeys.length === 0) return [];
  const day = todayKey(date);
  const sorted = [...catalogKeys].sort(); // ordem estável, independe de como o catálogo foi carregado

  const picks: FeaturedItem[] = [];
  const usedIdx = new Set<number>();
  for (let i = 0; i < 2 && i < sorted.length; i++) {
    const seed = hashString(`${day}:${i}`);
    let idx = seed % sorted.length;
    let guard = 0;
    while (usedIdx.has(idx) && guard < sorted.length) { idx = (idx + 1) % sorted.length; guard++; }
    usedIdx.add(idx);
    const discountSeed = hashString(`${day}:${i}:discount`);
    const discountPct  = 15 + (discountSeed % 16); // 15-30
    picks.push({ key: sorted[idx]!, discountPct });
  }
  return picks;
}

export function applyDiscount(price: number, discountPct: number): number {
  return Math.max(1, Math.round(price * (1 - discountPct / 100)));
}
