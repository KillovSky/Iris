// Sorteios: escolher, ordenar e dividir em times, sem repetição.

export type Random = () => number;

/** Embaralha uma cópia da lista (Fisher-Yates). */
export function shuffle<T>(items: readonly T[], random: Random = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Sorteia até `count` itens diferentes. */
export function pick<T>(items: readonly T[], count: number, random: Random = Math.random): T[] {
  return shuffle(items, random).slice(0, Math.max(0, count));
}

/** Divide em `teams` times, o mais equilibrados possível (a diferença é de no máximo 1 pessoa). */
export function makeTeams<T>(items: readonly T[], teams: number, random: Random = Math.random): T[][] {
  const out: T[][] = Array.from({ length: teams }, () => []);
  shuffle(items, random).forEach((item, i) => { out[i % teams]?.push(item); });
  return out;
}

/** Lê os itens de um texto. */
export function parseItems(text: string): string[] {
  const clean = text.trim();
  if (clean === '') return [];
  const separated = /[,;|\n]/.test(clean);
  return (separated ? clean.split(/[,;|\n]+/) : clean.split(/\s+/)).map((s) => s.trim()).filter(Boolean);
}
