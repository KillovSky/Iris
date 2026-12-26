// Parser de data futura compartilhado por comandos que agendam algo pra uma data específica
// (`!contagem`, `!capsula`, `!aniversariogrupo`).

export interface ParsedFutureDate {
  readonly date: Date;
  readonly timestamp: number;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/;
const BR_RE  = /^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2}))?$/;

/** Retorna `null` se o texto não é uma data válida OU se está no passado. */
export function parseFutureDate(raw: string): ParsedFutureDate | null {
  const text = raw.trim();
  const iso  = ISO_RE.exec(text);
  const br   = BR_RE.exec(text);

  let year: number, month: number, day: number, hour = 0, minute = 0;

  if (iso != null) {
    year   = Number(iso[1]); month = Number(iso[2]); day = Number(iso[3]);
    hour   = Number(iso[4] ?? 0); minute = Number(iso[5] ?? 0);
  } else if (br != null) {
    day    = Number(br[1]); month = Number(br[2]); year = Number(br[3]);
    hour   = Number(br[4] ?? 0); minute = Number(br[5] ?? 0);
  } else {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;

  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  // Detecta datas "estouradas" (ex: 31 de fevereiro virando março) - inválido.
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;

  if (date.getTime() <= Date.now()) return null;

  return { date, timestamp: date.getTime() };
}
