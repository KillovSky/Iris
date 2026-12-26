// Expressões de dados no padrão de RPG de mesa: `2d6+3`, `4d6kh3`, `d20`, `2d8+1d4-1`.

export const MAX_DICE  = 100;
export const MAX_SIDES = 10_000;

export interface DiceTerm {
  readonly sign:  1 | -1;
  readonly dice:  number;
  readonly sides: number;
  /** Quantos dados contam e se são os maiores ou os menores. */
  readonly keep?: { readonly mode: 'h' | 'l'; readonly count: number };
}

export interface DiceExpression {
  readonly terms:    readonly DiceTerm[];
  readonly modifier: number;
}

export interface RolledTerm {
  readonly term:     DiceTerm;
  readonly rolls:    readonly number[];
  /** `true` para os dados que entram na soma. */
  readonly kept:     readonly boolean[];
  readonly subtotal: number;
}

export interface RollOutcome {
  readonly terms:    readonly RolledTerm[];
  readonly modifier: number;
  readonly total:    number;
}

const TOKEN = /([+-]?)(?:(\d*)d(\d+)(?:(kh|kl|dh|dl)(\d*))?|(\d+))/y;

export function parseDiceExpression(input: string): DiceExpression | null {
  // Espaços só são aceitos em volta de + e -: `2d6 + 3` vale, `2d6 3` não.
  const text = input.trim().toLowerCase().replace(/\s*([+-])\s*/g, '$1');
  if (text === '' || /\s/.test(text)) return null;

  // Só um número, com ou sem modificador: `20` ou `20+5` = 1d20 (+5).
  const bare = /^(\d+)([+-]\d+)?$/.exec(text);
  if (bare != null) {
    const sides = Number(bare[1]);
    if (sides < 2 || sides > MAX_SIDES) return null;
    return { terms: [{ sign: 1, dice: 1, sides }], modifier: Number(bare[2] ?? 0) };
  }

  const terms: DiceTerm[] = [];
  let modifier  = 0;
  let totalDice = 0;
  let index     = 0;
  TOKEN.lastIndex = 0;

  while (index < text.length) {
    TOKEN.lastIndex = index;
    const m = TOKEN.exec(text);
    if (m?.index !== index) return null;
    if (index > 0 && m[1] === '') return null;           // termos seguintes precisam de + ou -
    const sign: 1 | -1 = m[1] === '-' ? -1 : 1;

    if (m[6] != null) {
      modifier += sign * Number(m[6]);
    } else {
      const dice  = m[2] === '' || m[2] == null ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (dice < 1 || sides < 2 || sides > MAX_SIDES) return null;
      totalDice += dice;
      if (totalDice > MAX_DICE) return null;

      let keep: DiceTerm['keep'];
      if (m[4] != null) {
        const amount = m[5] === '' || m[5] == null ? 1 : Number(m[5]);
        if (amount < 1 || amount >= dice + (m[4] === 'kh' || m[4] === 'kl' ? 1 : 0)) return null;
        keep = m[4] === 'kh' ? { mode: 'h', count: amount }
          : m[4] === 'kl' ? { mode: 'l', count: amount }
          : m[4] === 'dl' ? { mode: 'h', count: dice - amount }
          : { mode: 'l', count: dice - amount };
      }
      terms.push({ sign, dice, sides, ...(keep != null ? { keep } : {}) });
    }
    index = m.index + m[0].length;
  }
  return terms.length > 0 ? { terms, modifier } : null;
}

/** Marca quais dados contam, segundo `keep`. */
function keptFlags(rolls: readonly number[], keep: DiceTerm['keep']): boolean[] {
  if (keep == null) return rolls.map(() => true);
  const order = rolls.map((value, i) => ({ value, i }))
    .sort((a, b) => {
      const diff = keep.mode === 'h' ? b.value - a.value : a.value - b.value;
      return diff !== 0 ? diff : a.i - b.i;
    });
  const chosen = new Set(order.slice(0, keep.count).map((o) => o.i));
  return rolls.map((_v, i) => chosen.has(i));
}

export function rollExpression(expr: DiceExpression, random: () => number = Math.random): RollOutcome {
  const terms = expr.terms.map((term): RolledTerm => {
    const rolls    = Array.from({ length: term.dice }, () => Math.floor(random() * term.sides) + 1);
    const kept     = keptFlags(rolls, term.keep);
    const subtotal = term.sign * rolls.reduce((sum, value, i) => sum + (kept[i] === true ? value : 0), 0);
    return { term, rolls, kept, subtotal };
  });
  return { terms, modifier: expr.modifier, total: terms.reduce((sum, t) => sum + t.subtotal, 0) + expr.modifier };
}

/** Texto da expressão, como o usuário a veria (`2d6+1d4+3`). */
export function describeExpression(expr: DiceExpression): string {
  const parts = expr.terms.map((t, i) => {
    const keep = t.keep == null ? '' : `${t.keep.mode === 'h' ? 'kh' : 'kl'}${String(t.keep.count)}`;
    const sign = t.sign === -1 ? '-' : i > 0 ? '+' : '';
    return `${sign}${String(t.dice)}d${String(t.sides)}${keep}`;
  });
  const mod = expr.modifier === 0 ? '' : `${expr.modifier > 0 ? '+' : ''}${String(expr.modifier)}`;
  return `${parts.join('')}${mod}`;
}
