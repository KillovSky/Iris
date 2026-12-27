// Gerador de senhas aleatórias seguras.
//
// Uso:
//   !senha            → gera uma senha forte de 16 caracteres
//   !senha 24         → gera com o tamanho pedido (6–64)
//   !senha 12 simples → só letras e números (sem símbolos)
//   !senha pin        → gera um PIN numérico de 6 dígitos
import { randomInt } from 'node:crypto';
import type { CommandModule, CommandContext } from '../contracts.js';
import { orElse } from '../../../utils/or-else.js';

const LOWER   = 'abcdefghijklmnopqrstuvwxyz';
const UPPER   = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS  = '0123456789';
const SYMBOLS = '!@#$%&*_-+=?';

const MIN_LEN = 6;
const MAX_LEN = 64;
const DEFAULT_LEN = 16;

function generatePassword(length: number, includeSymbols: boolean): string {
  const pool = includeSymbols ? LOWER + UPPER + DIGITS + SYMBOLS : LOWER + UPPER + DIGITS;
  const required = includeSymbols
    ? [LOWER, UPPER, DIGITS, SYMBOLS]
    : [LOWER, UPPER, DIGITS];

  const chars: string[] = required.map((set) => set[randomInt(set.length)]!);
  while (chars.length < length) {
    chars.push(pool[randomInt(pool.length)]!);
  }

  // Embaralha (Fisher-Yates com CSPRNG) para não deixar os caracteres
  // obrigatórios sempre no início.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }

  return chars.join('');
}

function generatePin(digits: number): string {
  return Array.from({ length: digits }, () => String(randomInt(10))).join('');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.senha.help'));
    return;
  }

  if (argl[0]?.toLowerCase() === 'pin') {
    const digits = Math.min(10, Math.max(4, orElse(Number.parseInt(argl[1] ?? '6', 10), 6)));
    const pin = generatePin(digits);
    await session.reply(message, i18n.t('command.senha.pin', { pin }));
    return;
  }

  const wantsSimple = argl.some((a) => ['simples', 'simple', 'nosymbols', 'sem-simbolos'].includes(a.toLowerCase()));
  const lenArg = argl.find((a) => /^\d+$/.test(a));
  const length = lenArg != null
    ? Math.min(MAX_LEN, Math.max(MIN_LEN, Number.parseInt(lenArg, 10)))
    : DEFAULT_LEN;

  const password = generatePassword(length, !wantsSimple);

  await session.reply(message, i18n.t('command.senha.result', { length, password }));
}

export const meta = {
  name:          'senha',
  aliases:       ['senha', 'password', 'gerarsenha', 'pwgen'],
  description:   'Gera senhas aleatórias seguras (CSPRNG) ou PINs numéricos.',
  usage:         '!senha [tamanho] [simples] | !senha pin [dígitos]',
  requiredLevel: 'user' as const,
  category:      'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
