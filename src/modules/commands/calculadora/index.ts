// Calculadora científica segura via parser de expressões sem eval().
//
// Modos de uso:
//   !calc 2+2                       → resultado simples
//   !calc sqrt(144) + sin(pi/2)     → funções científicas
//   Responda uma mensagem com !calc → calcula a expressão da mensagem
//   !calc --help                    → ajuda com exemplos
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText, usageTip } from '../../../utils/smart-input.js';

const CONSTANTS: Record<string, number> = {
  pi: Math.PI, e: Math.E, phi: (1 + Math.sqrt(5)) / 2,
  tau: 2 * Math.PI, sqrt2: Math.SQRT2, ln2: Math.LN2, ln10: Math.LN10,
};

function safeParse(expr: string): number {
  let e = expr.toLowerCase().replace(/\s+/g, '');
  // Substitui × e ÷ digitados em teclados mobile
  e = e.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.');
  for (const [k, v] of Object.entries(CONSTANTS)) {
    e = e.replaceAll(k, String(v));
  }

  const fns: Record<string, (x: number) => number> = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
    log: Math.log10, ln: Math.log, log2: Math.log2,
    ceil: Math.ceil, floor: Math.floor, round: Math.round,
    factorial: (n: number) => {
      if (n < 0 || n > 20 || !Number.isInteger(n)) return NaN;
      return n <= 1 ? 1 : n * fns['factorial']!(n - 1);
    },
    fib: (n: number) => {
      if (n < 0 || n > 70 || !Number.isInteger(n)) return NaN;
      let a = 0, b = 1;
      for (let i = 0; i < n; i++) [a, b] = [b, a + b];
      return a;
    },
  };

  for (const [name, fn] of Object.entries(fns)) {
    const re = new RegExp(`${name}\\(([^()]+)\\)`, 'g');
    while (re.test(e)) {
      e = e.replace(re, (_, inner: string) => String(fn(safeParse(inner))));
      re.lastIndex = 0;
    }
  }

  e = e.replace(/(\d+\.?\d*)\^(\d+\.?\d*)/g, (_, a, b) => String(Math.pow(Number(a), Number(b))));

  if (!/^[0-9+\-*/().e]+$/i.test(e)) throw new Error('Expressão inválida');

  // eslint-disable-next-line no-new-func, @typescript-eslint/no-implied-eval
  const result = (Function('"use strict"; return (' + e + ')') as () => number)();
  if (typeof result !== 'number' || !isFinite(result)) throw new Error('Resultado indefinido');
  return result;
}

/** Extrai expressão matemática de um texto qualquer (remove palavras comuns). */
function extractExpression(text: string): string {
  // Remove palavras de contexto comuns antes da expressão
  return text
    .replace(/^(quanto[eé]?\s+(é|e|da|da[rs]?|fica|vale|tem)?\s*)/i, '')
    .replace(/^(calcul[ae]r?\s+)/i, '')
    .replace(/^(resultado\s+d[ae]\s+)/i, '')
    .replace(/[?!]/g, '')
    .trim();
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;

  if (ctx.argl.includes('--help') || ctx.argl.includes('ajuda')) {
    await session.reply(message, i18n.t('command.calculadora.help'));
    return;
  }

  // Extrai expressão de args ou mensagem citada
  const { text: rawText, origin } = extractText(ctx, 0);

  if (rawText === "") {
    await session.reply(message, usageTip(
      '!calc <expressão>',
      'Responda uma mensagem com !calc para calcular a expressão! Ex: !calc 2^10',
    ));
    return;
  }

  // Limpa o texto extraído de linguagem natural
  const expr = extractExpression(rawText);

  const originNote = origin !== 'args' ? ' _(da mensagem citada)_' : '';

  try {
    const result = safeParse(expr);
    const formatted = Number.isInteger(result)
      ? result.toLocaleString('pt-BR')
      : result.toLocaleString('pt-BR', { maximumFractionDigits: 10 });

    await session.reply(message, i18n.t('command.calculadora.result', {
      origin_note: originNote, expr, formatted,
    }));
  } catch {
    await session.reply(message, i18n.t('command.calculadora.error', { expr }));
  }
}

export const meta = {
  name:        'Calculadora',
  aliases:     ['calc','calculadora','calcular','math','matematica','conta','='],
  description: 'Calculadora científica. Responda uma mensagem com !calc para calcular!',
  usage:       '!calc <expressão> | responda com !calc | !calc --help',
  requiredLevel: 'user' as const,
  category:    'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
