// Domínio de pesca (`!pescar`) - varas com durabilidade (mesmo padrão de
// `utils/modules/mining.ts`/picaretas) e uma tabela de peixes por raridade.

export interface FishingRod {
  readonly id:         string;
  readonly name:       string;
  readonly emoji:      string;
  readonly durability: number;
  readonly price:      number;
  /** Multiplicador aplicado ao valor em coins do peixe pescado. */
  readonly valueMult:  number;
  /** Bônus de sorte (pontos percentuais) contra o peixe mais raro possível. */
  readonly luckBonus:  number;
}

export const RODS: readonly FishingRod[] = [
  { id: 'bambu',   name: 'Vara de Bambu',   emoji: '🎋', durability: 20,  price: 150,   valueMult: 1.0, luckBonus: 0  },
  { id: 'metal',   name: 'Vara de Metal',   emoji: '🔧', durability: 45,  price: 600,   valueMult: 1.3, luckBonus: 4  },
  { id: 'carbono', name: 'Vara de Carbono', emoji: '🖤', durability: 80,  price: 1_800, valueMult: 1.6, luckBonus: 8  },
  { id: 'magica',  name: 'Vara Mágica',     emoji: '✨', durability: 130, price: 5_000, valueMult: 2.2, luckBonus: 15 },
] as const;

const RODS_BY_ID = new Map(RODS.map((r) => [r.id, r]));

export function getRod(id: string): FishingRod | undefined {
  return RODS_BY_ID.get(id.toLowerCase());
}

export interface FishSpecies {
  readonly id:     string;
  readonly emoji:  string;
  readonly name:   string;
  readonly weight: number; // peso relativo no sorteio (maior = mais comum)
  readonly minValue: number;
  readonly maxValue: number;
  readonly rarity: 'lixo' | 'comum' | 'incomum' | 'raro' | 'épico' | 'lendário';
}

export const FISH: readonly FishSpecies[] = [
  { id: 'bota',        emoji: '👢', name: 'Bota Velha',       weight: 16, minValue: 0,    maxValue: 0,    rarity: 'lixo'     },
  { id: 'alga',        emoji: '🌿', name: 'Alga Marinha',     weight: 10, minValue: 5,    maxValue: 15,   rarity: 'lixo'     },
  { id: 'sardinha',    emoji: '🐟', name: 'Sardinha',         weight: 28, minValue: 20,   maxValue: 45,   rarity: 'comum'    },
  { id: 'tilapia',     emoji: '🐠', name: 'Tilápia',          weight: 22, minValue: 40,   maxValue: 80,   rarity: 'comum'    },
  { id: 'salmao',      emoji: '🍣', name: 'Salmão',           weight: 12, minValue: 80,   maxValue: 150,  rarity: 'incomum'  },
  { id: 'polvo',       emoji: '🐙', name: 'Polvo',            weight: 6,  minValue: 130,  maxValue: 220,  rarity: 'incomum'  },
  { id: 'atum',        emoji: '🐡', name: 'Atum Gigante',     weight: 3,  minValue: 250,  maxValue: 400,  rarity: 'raro'     },
  { id: 'espada',      emoji: '🗡️', name: 'Peixe-Espada',     weight: 1.6,minValue: 400,  maxValue: 650,  rarity: 'raro'     },
  { id: 'tubarao',     emoji: '🦈', name: 'Tubarão',          weight: 0.7,minValue: 700,  maxValue: 1_100,rarity: 'épico'    },
  { id: 'bau',         emoji: '🎁', name: 'Baú Afundado',     weight: 0.4,minValue: 900,  maxValue: 1_600,rarity: 'épico'    },
  { id: 'kraken',      emoji: '🐉', name: 'Filhote de Kraken',weight: 0.15,minValue: 2_000,maxValue: 4_000,rarity: 'lendário' },
] as const;

/** Sorteia um peixe. */
export function rollFish(luckBonus: number): FishSpecies {
  const boost   = Math.max(0, Math.min(30, luckBonus)) / 100; // 0.00–0.30
  const weights = FISH.map((f) => {
    if (f.rarity === 'lixo' || f.rarity === 'comum') return f.weight * (1 - boost);
    return f.weight * (1 + boost * 3); // raros ganham proporcionalmente mais
  });
  const total = weights.reduce((s, w) => s + w, 0);

  let roll = Math.random() * total;
  for (let i = 0; i < FISH.length; i++) {
    roll -= weights[i]!;
    if (roll <= 0) return FISH[i]!;
  }
  return FISH[FISH.length - 1]!;
}

export function rollValue(fish: FishSpecies, valueMult: number): number {
  const base = fish.minValue + Math.random() * (fish.maxValue - fish.minValue);
  return Math.round(base * valueMult);
}

export const CAST_COOLDOWN_SEC = 20 * 60;

export function formatCooldown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m > 0 ? `${m}min${s}s` : `${s}s`;
}
