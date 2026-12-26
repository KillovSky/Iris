// Domínio de mineração - picaretas, configuração e fórmula de ganhos.

/** Definição estática de uma picareta. */
export interface PickaxeDefinition {
  readonly id:         string;
  readonly power:      number;
  readonly durability: number;
  readonly shopPrice:  number;
  /** Emoji visual para mensagens. */
  readonly emoji:      string;
  /** URL da imagem (Minecraft wiki). */
  readonly imageUrl:   string;
  /** Chave i18n para descrição localizada. */
  readonly descKey:    string;
}

/** Ganhos retornados por {@link calculateMiningGains}. */
export interface MiningGains {
  dima:  number;
  rubi:  number;
  iron:  number;
  gold:  number;
  stone: number;
  wood:  number;
  xp:    number;
}

/** Parâmetros da sessão de mineração. */
export interface MiningConfig {
  /** Duração da sessão em horas. */
  readonly miningTimeHours: number;
  /** Multiplicador de ganho por power de picareta. */
  readonly miningRateWin:   number;
  /** Raridade do diamante (divisor). */
  readonly diamondRarity:   number;
  /** Raridade do rubi. */
  readonly rubiRarity:      number;
  /** Raridade do ouro. */
  readonly goldRarity:      number;
  /** Raridade do ferro. */
  readonly ironRarity:      number;
  /** Raridade da pedra. */
  readonly stoneRarity:     number;
  /** Raridade da madeira (a mais comum). */
  readonly woodRarity:      number;
  /** Mínimo de ganho total por sessão. */
  readonly minMiningWin:    number;
  /** Máximo de ganho total. */
  readonly maxMiningVal:    number;
}

export const PICKAXES: Readonly<Record<string, PickaxeDefinition>> = Object.freeze({
  wood: {
    id: 'wood', power: 1, durability: 24, shopPrice: 100,
    emoji: '🪵',
    imageUrl: 'https://static.wikia.nocookie.net/minecraft_gamepedia/images/0/0b/Wooden_Pickaxe_JE2_BE2.png',
    descKey: 'mining.pickaxe.wood.desc',
  },
  stone: {
    id: 'stone', power: 2, durability: 36, shopPrice: 250,
    emoji: '🪨',
    imageUrl: 'https://static.wikia.nocookie.net/minecraft_gamepedia/images/c/c4/Stone_Pickaxe_JE2_BE2.png',
    descKey: 'mining.pickaxe.stone.desc',
  },
  gold: {
    id: 'gold', power: 3, durability: 48, shopPrice: 500,
    emoji: '🏆',
    imageUrl: 'https://static.wikia.nocookie.net/minecraft_gamepedia/images/a/a6/Golden_Pickaxe_JE4_BE3.png',
    descKey: 'mining.pickaxe.gold.desc',
  },
  iron: {
    id: 'iron', power: 4, durability: 60, shopPrice: 1_000,
    emoji: '🔩',
    imageUrl: 'https://static.wikia.nocookie.net/minecraft_gamepedia/images/d/d1/Iron_Pickaxe_JE3_BE2.png',
    descKey: 'mining.pickaxe.iron.desc',
  },
  rubi: {
    id: 'rubi', power: 5, durability: 72, shopPrice: 2_500,
    emoji: '🔴',
    imageUrl: 'http://novask.in/3586663178.png',
    descKey: 'mining.pickaxe.rubi.desc',
  },
  dima: {
    id: 'dima', power: 6, durability: 96, shopPrice: 5_000,
    emoji: '💎',
    imageUrl: 'https://static.wikia.nocookie.net/minecraft_gamepedia/images/e/e7/Diamond_Pickaxe_JE3_BE3.png',
    descKey: 'mining.pickaxe.dima.desc',
  },
});

/** IDs de picaretas em ordem crescente de poder. */
export const PICKAXE_IDS: ReadonlyArray<string> = Object.keys(PICKAXES);

export const DEFAULT_MINING_CONFIG: MiningConfig = Object.freeze({
  miningTimeHours: 1,
  miningRateWin:   1.5,
  diamondRarity:   8,
  rubiRarity:      6,
  goldRarity:      4,
  ironRarity:      3,
  stoneRarity:     2,
  woodRarity:      1.5,
  minMiningWin:    100,
  maxMiningVal:    1_000,
});

/** Retorna a definição de uma picareta por ID (case-insensitive), ou `undefined`. */
export function getPickaxe(id: string): PickaxeDefinition | undefined {
  return PICKAXES[id.toLowerCase()];
}

/** Calcula os ganhos de uma sessão de mineração. */
export function calculateMiningGains(
  power: number,
  cfg:   MiningConfig = DEFAULT_MINING_CONFIG,
): MiningGains {
  const maxVal  = Math.floor(cfg.minMiningWin * power * cfg.miningRateWin);
  const initial = Math.floor(Math.random() * (maxVal - cfg.minMiningWin + 1)) + cfg.minMiningWin;

  const gains: MiningGains = {
    dima:  Math.floor(initial / cfg.diamondRarity),
    rubi:  Math.floor(initial / cfg.rubiRarity),
    iron:  Math.floor(initial / cfg.ironRarity),
    gold:  Math.floor(initial / cfg.goldRarity),
    stone: Math.floor(initial / cfg.stoneRarity),
    // wood é o material menos raro e o mais abundante.
    wood:  Math.floor(initial / cfg.woodRarity),
    xp:    initial,
  };

  const materialKeys: ReadonlyArray<keyof MiningGains> = ['dima', 'rubi', 'iron', 'gold', 'stone', 'wood'];

  // Garante mínimo - distribui o déficit num material aleatório
  // Alias via unknown necessário: MiningGains tem propriedades fixas sem index signature
  const gainsMap = gains as unknown as Record<string, number>;
  let total = materialKeys.reduce((s, k) => s + gains[k], 0);
  if (total < cfg.minMiningWin) {
    const target = materialKeys[Math.floor(Math.random() * materialKeys.length)] ?? 'stone';
    gainsMap[target] = (gainsMap[target] ?? 0) + (cfg.minMiningWin - total);
    total = cfg.minMiningWin;
  }

  // Clamp máximo - remove o excesso de um material aleatório
  if (total > cfg.maxMiningVal) {
    const target = materialKeys[Math.floor(Math.random() * materialKeys.length)] ?? 'stone';
    const excess = total - cfg.maxMiningVal + 5;
    gainsMap[target] = Math.max(0, (gainsMap[target] ?? 0) - excess);
  }

  return gains;
}

/** Formata segundos restantes em HH:MM:SS. */
export function formatMiningRemaining(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Interface do módulo - compatível com o loader de utils da Íris. */
export interface MiningUtilsModule {
  getPickaxe(id: string): PickaxeDefinition | undefined;
  calculateMiningGains(power: number, cfg?: MiningConfig): MiningGains;
  formatMiningRemaining(seconds: number): string;
  readonly PICKAXES: Readonly<Record<string, PickaxeDefinition>>;
  readonly PICKAXE_IDS: ReadonlyArray<string>;
  readonly DEFAULT_MINING_CONFIG: MiningConfig;
}

const miningUtils: MiningUtilsModule = {
  getPickaxe,
  calculateMiningGains,
  formatMiningRemaining,
  PICKAXES,
  PICKAXE_IDS,
  DEFAULT_MINING_CONFIG,
};

export default miningUtils;
