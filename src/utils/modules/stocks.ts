// Bolsa de valores fictícia (`!bolsa`).

export interface Company {
  readonly id:         string;
  readonly emoji:      string;
  readonly name:       string;
  readonly basePrice:  number;
  readonly volatility: number; // 0..1, quanto o preço pode oscilar em torno do base
}

export const COMPANIES: readonly Company[] = [
  { id: 'irisco',    emoji: '🏢', name: 'Iris Corp',         basePrice: 100, volatility: 0.12 },
  { id: 'mineracao', emoji: '⛏️', name: 'Mineradora União',  basePrice: 60,  volatility: 0.22 },
  { id: 'pescados',  emoji: '🎣', name: 'Pescados & Cia',    basePrice: 40,  volatility: 0.18 },
  { id: 'agrotech',  emoji: '🌾', name: 'AgroTech Fazendas', basePrice: 55,  volatility: 0.15 },
  { id: 'guildbank', emoji: '🏰', name: 'Guild Bank Holding',basePrice: 150, volatility: 0.09 },
  { id: 'meme',      emoji: '🚀', name: 'MemeCoin Inc.',     basePrice: 20,  volatility: 0.45 },
] as const;

const COMPANIES_BY_ID = new Map(COMPANIES.map((c) => [c.id, c]));

export function getCompany(id: string): Company | undefined {
  return COMPANIES_BY_ID.get(id.toLowerCase());
}

const BUCKET_SECONDS = 15 * 60;

/** Hash determinística simples (string -> uint32) - só precisa ser estável, não criptográfica. */
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Pseudo-random determinístico em [0, 1) a partir de uma seed inteira. */
function seededRandom(seed: number): number {
  const x = Math.sin(seed) * 10_000;
  return x - Math.floor(x);
}

/**
 * Preço atual (ou num timestamp arbitrário, útil pra testes) de uma empresa - sempre o mesmo pro mesmo
 * bucket de 15min, pra qualquer usuário que perguntar.
 */
export function priceAt(company: Company, timestampMs: number = Date.now()): number {
  const bucket = Math.floor(timestampMs / 1_000 / BUCKET_SECONDS);
  const phase  = (hashString(company.id) % 1_000) / 1_000 * Math.PI * 2;
  const wave   = Math.sin(bucket / 30 + phase); // oscilação lenta (~ período de horas)
  const noise  = seededRandom(hashString(`${company.id}:${bucket}`)) - 0.5; // ruído por bucket
  const pct    = wave * company.volatility * 0.6 + noise * company.volatility;
  return Math.max(1, Math.round(company.basePrice * (1 + pct)));
}

/** Preço do bucket anterior - usado só pra mostrar a variação (↑/↓) na tela. */
export function previousPrice(company: Company, timestampMs: number = Date.now()): number {
  return priceAt(company, timestampMs - BUCKET_SECONDS * 1_000);
}

export function minutesUntilNextBucket(timestampMs: number = Date.now()): number {
  const sec = Math.floor(timestampMs / 1_000);
  const rem = BUCKET_SECONDS - (sec % BUCKET_SECONDS);
  return Math.ceil(rem / 60);
}
