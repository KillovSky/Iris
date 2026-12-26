// Utilitários numéricos da Íris.

import { randomBytes } from 'node:crypto';

/** Resultado da formatação de tempo. */
export interface FormattedTime {
  readonly days:     number;
  readonly hours:    number;
  readonly minutes:  number;
  readonly seconds:  number;
  /** String legível, ex: `2d 3h 14m 5s` */
  readonly overall:  string;
  /** Timestamp original em ms */
  readonly raw:      number;
}

/** Converte milissegundos em objeto de tempo legível. */
export function formatTime(ms: number): FormattedTime {
  const absMs   = Math.abs(ms);
  const days    = Math.floor(absMs / 86_400_000);
  const hours   = Math.floor((absMs % 86_400_000) / 3_600_000);
  const minutes = Math.floor((absMs % 3_600_000) / 60_000);
  const seconds = Math.floor((absMs % 60_000) / 1_000);

  const parts: string[] = [];
  if (days    > 0) parts.push(`${days}d`);
  if (hours   > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);

  return { days, hours, minutes, seconds, overall: parts.join(' '), raw: ms };
}

/** Formata uptime do processo Node.js. */
export function processUptime(): FormattedTime {
  return formatTime(Math.floor(process.uptime() * 1_000));
}

/** Converte segundos para string no formato HH:MM:SS. */
export function secondsToHMS(seconds: number): string {
  const h = Math.floor(seconds / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  const s = Math.floor(seconds % 60);
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

/** Calcula o tempo restante entre agora e um timestamp futuro. */
export function timeRemaining(targetMs: number): FormattedTime {
  return formatTime(Math.max(0, targetMs - Date.now()));
}

/** Formata o tempo restante de cooldown em string legível. */
export function getWaitTime(cooldownMs: number, startedAt: number): string {
  const elapsed   = Date.now() - startedAt;
  const remaining = Math.max(0, cooldownMs - elapsed);
  return formatTime(remaining).overall;
}

/** Gera um inteiro aleatório criptograficamente seguro em `[min, max]` (inclusivo). */
export function randomInt(min: number, max: number): number {
  if (min > max) throw new RangeError(`randomInt: min (${min}) > max (${max})`);
  const range  = max - min + 1;
  const bytes  = randomBytes(4);
  const raw    = (bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!;
  return min + (Math.abs(raw) % range);
}

/** Gera um float aleatório criptograficamente seguro em `[0, 1)`. */
export function randomFloat(): number {
  const bytes = randomBytes(4);
  const val   = ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
  return val / 0x100000000;
}

/** Retorna `true` com probabilidade `p` (0–1). */
export function withProbability(p: number): boolean {
  return randomFloat() < p;
}

/** Formata número grande de forma compacta usando `Intl.NumberFormat` (en-US). */
export function compactNumber(n: number): string {
  if (Math.abs(n) < 1_000) return String(n);
  try {
    return new Intl.NumberFormat('en-US', { notation: 'compact', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
  } catch {
    // Fallback manual
    if (Math.abs(n) >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
    if (Math.abs(n) >= 1_000_000)     return `${(n / 1_000_000).toFixed(1)}M`;
    if (Math.abs(n) >= 1_000)         return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }
}

/** Expande um número compacto (ex: '1.5M') de volta para inteiro. */
export function expandNumber(compact: string): number {
  const suffixes: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
  const match = compact.trim().match(/^([\d.]+)([kmbt])?$/i);
  if (match == null) return NaN;
  const [, num, suffix] = match;
  return parseFloat(num!) * (suffix != null ? (suffixes[suffix.toLowerCase()] ?? 1) : 1);
}

/** Resultado de `extendNumber`. */
export interface ExtendedNumber {
  /** Unidade principal, ex: 'M - Milhão' */
  readonly first:    string;
  /** Unidade secundária (subdivisão), ex: 'K - Mil' */
  readonly second:   string;
  /** Valor numérico resultante após divisão */
  readonly response: number;
  /** Fórmula textual, ex: 'M / 1000000' */
  readonly method:   string;
}

const NUMBER_UNITS: Array<{ limit: number; name: string; abbr: string }> = [
  { limit: 1e15,  name: 'Quadrilhão',  abbr: 'Qa' },
  { limit: 1e12,  name: 'Trilhão',     abbr: 'T'  },
  { limit: 1e9,   name: 'Bilhão',      abbr: 'B'  },
  { limit: 1e6,   name: 'Milhão',      abbr: 'M'  },
  { limit: 1e3,   name: 'Mil',         abbr: 'K'  },
  { limit: 1,     name: 'Unidade',     abbr: 'UN' },
];

/** Converte um número para sua representação por extenso em PT-BR. */
export function extendNumber(value: number): ExtendedNumber {
  const abs = Math.abs(value);

  for (let i = 0; i < NUMBER_UNITS.length; i++) {
    const unit = NUMBER_UNITS[i]!;
    if (abs >= unit.limit) {
      const next  = NUMBER_UNITS[i + 1] ?? { name: 'Unidade', abbr: 'UN', limit: 1 };
      const response = abs / unit.limit;
      return {
        first:    `${unit.abbr} - ${unit.name}`,
        second:   `${next.abbr} - ${next.name}`,
        response: Math.round(response * 100) / 100,
        method:   `${unit.abbr} / ${unit.limit}`,
      };
    }
  }

  return { first: 'UN - Unidade', second: 'UN - Unidade', response: value, method: 'UN * 1' };
}

/** Verifica se um valor é um inteiro finito. */
export function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

/** Verifica se um valor é um número finito. */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Clamp: garante que `value` está em `[min, max]`. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Arredonda para `decimals` casas decimais. */
export function round(value: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Calcula a porcentagem de `part` em relação a `total`. */
export function percentage(part: number, total: number, decimals = 1): number {
  if (total === 0) return 0;
  return round((part / total) * 100, decimals);
}

/** Interpola linearmente entre `a` e `b` com fator `t` em [0, 1]. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * Retorna um timer de alta precisão. const stop = startTimer(); await doWork(); const ms = stop(); //
 * milissegundos transcorridos
 */
export function startTimer(): () => number {
  const start = process.hrtime.bigint();
  return () => Number(process.hrtime.bigint() - start) / 1_000_000;
}

/** Executa `fn` e retorna o resultado junto com o tempo de execução em ms. */
export async function measureAsync<T>(fn: () => Promise<T>): Promise<{ result: T; durationMs: number }> {
  const stop   = startTimer();
  const result = await fn();
  return { result, durationMs: stop() };
}

/** Gera uma barra de progresso em texto. */
export function progressBar(
  value:    number,
  total:    number,
  width  =  10,
  filled =  '█',
  empty  =  '░',
): string {
  const pct     = clamp(total === 0 ? 0 : value / total, 0, 1);
  const filled_ = Math.round(pct * width);
  const bar     = filled.repeat(filled_) + empty.repeat(width - filled_);
  return `${bar} ${Math.round(pct * 100)}%`;
}

/** Resultado do cálculo de IMC. */
export interface ImcResult {
  /** Valor do IMC calculado */
  readonly imc:     number;
  /** Classificação textual (ex: 'Normal') */
  readonly detail:  string;
  /** Faixa do IMC (ex: '18.5 – 24.9') */
  readonly limit:   string;
  /** Peso ideal estimado (fórmula de Devine, kg) */
  readonly best:    number;
  /** Peso informado (kg) */
  readonly kg:      number;
  /** Altura informada (cm) */
  readonly cm:      number;
  /** true se IMC está na faixa normal */
  readonly healthy: boolean;
}

/** Resultado de KCAL para um nível de atividade. */
export interface KcalActivity {
  /** Tipo de atividade */
  readonly type:    string;
  /** Kcal diárias para manutenção de peso */
  readonly kcal:    number;
  /** Mínimo calórico ideal (déficit ~15%) */
  readonly minimal: number;
  /** Máximo calórico ideal (superávit ~15%) */
  readonly best:    number;
}

/** Resultado do cálculo de KCAL. */
export interface KcalResult {
  readonly kg:     number;
  readonly cm:     number;
  readonly age:    number;
  readonly gender: 'm' | 'f';
  /** Lista de resultados por nível de atividade */
  readonly kcal:   KcalActivity[];
}

/** Tabela de classificação IMC. */
const IMC_TABLE: Array<{ min: number; max: number; label: string; range: string }> = [
  { min: 0,    max: 16,   label: 'Magreza grave',       range: '< 16'         },
  { min: 16,   max: 17,   label: 'Magreza moderada',    range: '16 – 16.9'    },
  { min: 17,   max: 18.5, label: 'Magreza leve',        range: '17 – 18.4'    },
  { min: 18.5, max: 24.9, label: 'Normal',               range: '18.5 – 24.9'  },
  { min: 24.9, max: 30,   label: 'Sobrepeso',            range: '25 – 29.9'    },
  { min: 30,   max: 35,   label: 'Obesidade grau I',    range: '30 – 34.9'    },
  { min: 35,   max: 40,   label: 'Obesidade grau II',   range: '35 – 39.9'    },
  { min: 40,   max: Infinity, label: 'Obesidade grau III', range: '≥ 40'       },
];

/** Calcula o IMC e retorna classificação completa. */
export function calcularIMC(kg: number, cm: number): ImcResult {
  const m   = cm / 100;
  const imc = round(kg / (m * m), 1);

  const found = IMC_TABLE.find((r) => imc >= r.min && imc < r.max)
    ?? IMC_TABLE[IMC_TABLE.length - 1]!;

  // Fórmula de Devine para peso ideal
  const bestKg = round(cm > 152 ? 50 + 0.906 * (cm - 152.4) : 50, 1);

  return {
    imc,
    detail:  found.label,
    limit:   found.range,
    best:    bestKg,
    kg,
    cm,
    healthy: imc >= 18.5 && imc < 24.9,
  };
}

/** Tabela de atividade física (multiplicadores de Harris-Benedict). */
const ACTIVITY_TABLE: Array<{ type: string; factor: number }> = [
  { type: 'Sedentário (sem exercício)',              factor: 1.2   },
  { type: 'Levemente ativo (1–3x/semana)',           factor: 1.375 },
  { type: 'Moderadamente ativo (3–5x/semana)',       factor: 1.55  },
  { type: 'Muito ativo (6–7x/semana)',               factor: 1.725 },
  { type: 'Extremamente ativo (atleta / 2x/dia)',    factor: 1.9   },
];

/** Calcula o gasto calórico diário para cada nível de atividade física. */
export function calcularKCAL(kg: number, cm: number, age: number, female: boolean): KcalResult {
  // Mifflin-St Jeor: TMB base
  const base = female
    ? (10 * kg) + (6.25 * cm) - (5 * age) - 161
    : (10 * kg) + (6.25 * cm) - (5 * age) + 5;

  const activities: KcalActivity[] = ACTIVITY_TABLE.map((act) => {
    const daily   = round(base * act.factor);
    return {
      type:    act.type,
      kcal:    daily,
      minimal: round(daily * 0.85),
      best:    round(daily * 1.15),
    };
  });

  return { kg, cm, age, gender: female ? 'f' : 'm', kcal: activities };
}