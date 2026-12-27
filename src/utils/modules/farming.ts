// Domínio da fazenda (`!fazenda`) - plante, espere e colha.

export interface Crop {
  readonly id:          string;
  readonly emoji:       string;
  readonly name:        string;
  readonly seedPrice:   number;
  readonly growTimeSec: number;
  readonly minYield:    number;
  readonly maxYield:    number;
  readonly minValue:    number; // valor de venda por unidade
  readonly maxValue:    number;
}

export const CROPS: readonly Crop[] = [
  { id: 'alface',   emoji: '🥬', name: 'Alface',    seedPrice: 20,  growTimeSec: 10 * 60,  minYield: 3, maxYield: 6,  minValue: 8,   maxValue: 15  },
  { id: 'cenoura',  emoji: '🥕', name: 'Cenoura',   seedPrice: 40,  growTimeSec: 25 * 60,  minYield: 3, maxYield: 5,  minValue: 15,  maxValue: 25  },
  { id: 'milho',    emoji: '🌽', name: 'Milho',     seedPrice: 80,  growTimeSec: 60 * 60,  minYield: 4, maxYield: 8,  minValue: 20,  maxValue: 35  },
  { id: 'trigo',    emoji: '🌾', name: 'Trigo',     seedPrice: 120, growTimeSec: 120 * 60, minYield: 5, maxYield: 10, minValue: 25,  maxValue: 45  },
  { id: 'abobora',  emoji: '🎃', name: 'Abóbora',   seedPrice: 250, growTimeSec: 240 * 60, minYield: 2, maxYield: 4,  minValue: 100, maxValue: 180 },
  { id: 'melancia', emoji: '🍉', name: 'Melancia',  seedPrice: 400, growTimeSec: 480 * 60, minYield: 2, maxYield: 3,  minValue: 200, maxValue: 350 },
] as const;

const CROPS_BY_ID = new Map(CROPS.map((c) => [c.id, c]));

export function getCrop(id: string): Crop | undefined {
  return CROPS_BY_ID.get(id.toLowerCase());
}

/** Canteiros fixos por usuário. */
export const FARM_PLOT_COUNT = 4;

/** Regar reduz o tempo de crescimento restante em 20%, uma vez por ciclo. */
export const WATER_COST         = 15;
export const WATER_TIME_REDUCTION = 0.20;

export interface PlotRecord {
  plot_index: number;
  crop:       string | null;
  planted_at: number;
  watered:    number; // 0 | 1, como vem do SQLite
}

export type PlotStatus =
  | { state: 'empty' }
  | { state: 'growing'; crop: Crop; remainingSec: number; watered: boolean }
  | { state: 'ready';   crop: Crop };

export function getPlotStatus(plot: PlotRecord, now: number): PlotStatus {
  if (plot.crop == null) return { state: 'empty' };
  const crop = getCrop(plot.crop);
  if (crop == null) return { state: 'empty' }; // cultura removida do catálogo (defensivo)

  const effectiveGrowTime = plot.watered !== 0 ? crop.growTimeSec * (1 - WATER_TIME_REDUCTION) : crop.growTimeSec;
  const readyAt = plot.planted_at + effectiveGrowTime;

  if (now >= readyAt) return { state: 'ready', crop };
  return { state: 'growing', crop, remainingSec: Math.ceil(readyAt - now), watered: plot.watered === 1 };
}

export function rollHarvest(crop: Crop): { qty: number; totalValue: number } {
  const qty = crop.minYield + Math.floor(Math.random() * (crop.maxYield - crop.minYield + 1));
  let totalValue = 0;
  for (let i = 0; i < qty; i++) {
    totalValue += Math.round(crop.minValue + Math.random() * (crop.maxValue - crop.minValue));
  }
  return { qty, totalValue };
}

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h${m}min`;
  if (m > 0) return `${m}min${s}s`;
  return `${s}s`;
}
