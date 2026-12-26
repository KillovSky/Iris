// Utilitários de data da Íris.

export interface ParsedDate {
  readonly valid:              boolean;
  readonly date:               Date | null;
  readonly toUnix:             number;
  readonly iso:                string;
  readonly formatted:          string;    // DD/MM/YYYY
  readonly formattedTime:      string;    // DD/MM/YYYY HH:MM:SS
  readonly toDateString:       string;
  readonly toTimeString:       string;
  readonly toLocaleDateString: string;
  readonly toLocaleTimeString: string;
}

const RE_DATE_PT = /^(\d{2})[/\-](\d{2})[/\-](\d{2,4})$/;

/** Valida e converte uma string de data (DD/MM/YYYY) ou timestamp em objeto padronizado. */
export function parseDate(input: string | number | Date): ParsedDate {
  const empty: ParsedDate = {
    valid: false, date: null, toUnix: 0, iso: '',
    formatted: '', formattedTime: '', toDateString: '',
    toTimeString: '', toLocaleDateString: '', toLocaleTimeString: '',
  };

  try {
    let dateObj: Date;

    if (input instanceof Date) {
      dateObj = input;
    } else if (typeof input === 'number') {
      dateObj = new Date(input);
    } else {
      const m = RE_DATE_PT.exec(input.trim());
      if (m == null) return empty;
      const [, day, month, yearStr] = m;
      let year = parseInt(yearStr!, 10);
      if (yearStr!.length === 2) year += 2000;
      dateObj = new Date(year, parseInt(month!, 10) - 1, parseInt(day!, 10));
      if (dateObj.getDate() !== parseInt(day!, 10)) return empty;
    }

    if (isNaN(dateObj.getTime())) return empty;

    const dd   = String(dateObj.getDate()).padStart(2, '0');
    const mm   = String(dateObj.getMonth() + 1).padStart(2, '0');
    const yyyy = dateObj.getFullYear();
    const hh   = String(dateObj.getHours()).padStart(2, '0');
    const mi   = String(dateObj.getMinutes()).padStart(2, '0');
    const ss   = String(dateObj.getSeconds()).padStart(2, '0');

    return {
      valid:              true,
      date:               dateObj,
      toUnix:             Math.floor(dateObj.getTime() / 1_000),
      iso:                dateObj.toISOString(),
      formatted:          `${dd}/${mm}/${yyyy}`,
      formattedTime:      `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`,
      toDateString:       dateObj.toDateString(),
      toTimeString:       dateObj.toTimeString(),
      toLocaleDateString: dateObj.toLocaleDateString(),
      toLocaleTimeString: dateObj.toLocaleTimeString(),
    };
  } catch {
    return empty;
  }
}

/** Retorna `true` se a data ainda não passou. */
export function isFuture(date: Date | number): boolean {
  const ms = date instanceof Date ? date.getTime() : date;
  return ms > Date.now();
}

/** Retorna `true` se a data já passou. */
export function isPast(date: Date | number): boolean {
  const ms = date instanceof Date ? date.getTime() : date;
  return ms < Date.now();
}

/** Adiciona `n` unidades de tempo a uma data. */
export function addTime(
  date:  Date | number,
  value: number,
  unit:  'ms' | 'seconds' | 'minutes' | 'hours' | 'days',
): Date {
  const multipliers: Record<string, number> = {
    ms: 1, seconds: 1_000, minutes: 60_000, hours: 3_600_000, days: 86_400_000,
  };
  const ms = (date instanceof Date ? date.getTime() : date) + value * (multipliers[unit] ?? 1);
  return new Date(ms);
}

/** Diferença entre duas datas em ms. */
export function diffMs(a: Date | number, b: Date | number): number {
  const ma = a instanceof Date ? a.getTime() : a;
  const mb = b instanceof Date ? b.getTime() : b;
  return mb - ma;
}

/** Formata uma duração em ms para string legível. */
export function humanDuration(ms: number): string {
  const abs = Math.abs(ms);
  const d   = Math.floor(abs / 86_400_000);
  const h   = Math.floor((abs % 86_400_000) / 3_600_000);
  const m   = Math.floor((abs % 3_600_000) / 60_000);
  const s   = Math.floor((abs % 60_000) / 1_000);
  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (s > 0 || parts.length === 0) parts.push(`${s}s`);
  return parts.join(' ');
}

/** Retorna um timestamp Unix (segundos) para agora + `seconds`. */
export function unixFromNow(seconds: number): number {
  return Math.floor(Date.now() / 1_000) + seconds;
}

/** Converte timestamp Unix (segundos) para Date. */
export function fromUnix(unix: number): Date {
  return new Date(unix * 1_000);
}

/** Retorna o início do dia (00:00:00.000) de uma data. */
export function startOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Retorna o fim do dia (23:59:59.999) de uma data. */
export function endOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}
