// Domínio do sistema de bichinhos de estimação (`!pet`) - sistema novo, pensado pra ser divertido
// e leve: adote, alimente, brinque, treine e batalhe contra os pets de outras pessoas do grupo.

export interface PetSpecies {
  readonly id:       string;
  readonly emoji:    string;
  readonly name:     string;
  /** Poder de batalha base - antes de nível e humor. */
  readonly basePower: number;
  /** Preço de adoção, em coins. */
  readonly price:    number;
  /** Rótulo de raridade, só decorativo (afeta o preço, não a lógica). */
  readonly rarity:   'comum' | 'raro' | 'épico' | 'lendário';
}

export const SPECIES: readonly PetSpecies[] = [
  { id: 'gato',    emoji: '🐱', name: 'Gato',       basePower: 10, price: 300,   rarity: 'comum'    },
  { id: 'cachorro',emoji: '🐶', name: 'Cachorro',   basePower: 11, price: 300,   rarity: 'comum'    },
  { id: 'coelho',  emoji: '🐰', name: 'Coelho',     basePower: 9,  price: 250,   rarity: 'comum'    },
  { id: 'raposa',  emoji: '🦊', name: 'Raposa',     basePower: 13, price: 600,   rarity: 'raro'     },
  { id: 'coruja',  emoji: '🦉', name: 'Coruja',     basePower: 13, price: 600,   rarity: 'raro'     },
  { id: 'panda',   emoji: '🐼', name: 'Panda',      basePower: 14, price: 900,   rarity: 'raro'     },
  { id: 'tigre',   emoji: '🐯', name: 'Tigre',      basePower: 17, price: 2_000, rarity: 'épico'    },
  { id: 'lobo',    emoji: '🐺', name: 'Lobo',       basePower: 17, price: 2_000, rarity: 'épico'    },
  { id: 'fenix',   emoji: '🔥', name: 'Fênix',      basePower: 22, price: 5_000, rarity: 'lendário' },
  { id: 'dragao',  emoji: '🐉', name: 'Dragão',     basePower: 25, price: 8_000, rarity: 'lendário' },
] as const;

const SPECIES_BY_ID = new Map(SPECIES.map((s) => [s.id, s]));

export function getSpecies(id: string): PetSpecies | undefined {
  return SPECIES_BY_ID.get(id.toLowerCase());
}

export const HUNGER_DECAY_PER_HOUR    = 3;
export const HAPPINESS_DECAY_PER_HOUR = 2;

export const FEED_COST            = 50;
export const FEED_HUNGER_RESTORE  = 45;
export const FEED_COOLDOWN_SEC    = 2 * 60 * 60;
export const FEED_XP_GAIN         = 8;

export const PLAY_HAPPINESS_RESTORE = 35;
export const PLAY_COOLDOWN_SEC      = 60 * 60;
export const PLAY_XP_GAIN           = 15;

export const RENAME_COST  = 200;
export const NAME_MAX_LEN = 20;

export const BATTLE_COOLDOWN_SEC = 30 * 60;
export const BATTLE_XP_WIN       = 25;
export const BATTLE_XP_LOSS      = 8;
export const BATTLE_COINS_STAKE  = 100; // perdedor "paga" ao vencedor

export interface PetRecord {
  user_id:        string;
  server:         string;
  name:           string;
  species:        string;
  level:          number;
  xp:             number;
  hunger:         number;
  happiness:      number;
  wins:           number;
  losses:         number;
  last_fed_at:    number;
  last_played_at: number;
  last_decay_at:  number;
  created_at:     number;
}

/** XP necessário pro próximo nível - cresce de forma suave, igual ao leveling principal. */
export function xpForLevel(level: number): number {
  return Math.round(40 * Math.pow(1.22, level - 1));
}

/**
 * Aplica o decaimento de fome/felicidade com base no tempo real desde a última leitura
 * (`last_decay_at`).
 */
export function applyDecay(pet: PetRecord, now: number): { hunger: number; happiness: number } {
  const hoursPassed = Math.max(0, (now - pet.last_decay_at) / 3_600);
  const hunger     = Math.max(0, Math.round(pet.hunger    - hoursPassed * HUNGER_DECAY_PER_HOUR));
  const happiness  = Math.max(0, Math.round(pet.happiness - hoursPassed * HAPPINESS_DECAY_PER_HOUR));
  return { hunger, happiness };
}

export type Mood = 'radiante' | 'feliz' | 'ok' | 'triste' | 'faminto';

/** Rótulo de humor com base em fome/felicidade atuais - só cosmético, mas orienta o jogador. */
export function getMood(hunger: number, happiness: number): { mood: Mood; emoji: string; label: string } {
  if (hunger <= 15)                       return { mood: 'faminto', emoji: '😫', label: 'Faminto — alimente urgente!' };
  if (happiness <= 20)                    return { mood: 'triste',  emoji: '😢', label: 'Triste — precisa de atenção' };
  if (hunger >= 70 && happiness >= 70)    return { mood: 'radiante',emoji: '🤩', label: 'Radiante!' };
  if (hunger >= 45 && happiness >= 45)    return { mood: 'feliz',   emoji: '😊', label: 'Feliz' };
  return { mood: 'ok', emoji: '😐', label: 'Na média' };
}

/** Multiplicador de poder de batalha derivado do humor - recompensa cuidar bem do pet. */
export function moodPowerMultiplier(hunger: number, happiness: number): number {
  if (hunger <= 15 || happiness <= 20) return 0.65;
  if (hunger >= 70 && happiness >= 70) return 1.20;
  if (hunger >= 45 && happiness >= 45) return 1.0;
  return 0.85;
}

/** Poder de batalha final: base da espécie × crescimento por nível × humor × um pouco de sorte. */
export function computeBattlePower(pet: PetRecord, species: PetSpecies): number {
  const levelGrowth = 1 + (pet.level - 1) * 0.10;
  const mood        = moodPowerMultiplier(pet.hunger, pet.happiness);
  const luck         = 0.9 + Math.random() * 0.2; // ±10%
  return species.basePower * levelGrowth * mood * luck;
}

/**
 * Soma XP e resolve level-ups em cascata (pode subir mais de 1 nível de uma vez, ex. depois de uma
 * vitória grande).
 */
export function addXpAndLevel(pet: { level: number; xp: number }, gained: number): { level: number; xp: number; levelsGained: number } {
  let { level, xp } = pet;
  xp += gained;
  let levelsGained = 0;
  while (xp >= xpForLevel(level)) {
    xp -= xpForLevel(level);
    level += 1;
    levelsGained += 1;
  }
  return { level, xp, levelsGained };
}

export function buildXpBar(xp: number, required: number, len = 10): string {
  const pct    = Math.min(1, xp / Math.max(required, 1));
  const filled = Math.round(pct * len);
  return `[${'█'.repeat(filled)}${'░'.repeat(len - filled)}]`;
}

export function formatCooldown(seconds: number): string {
  const h = Math.floor(seconds / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h${m}min`;
  if (m > 0) return `${m}min${s}s`;
  return `${s}s`;
}
