// Valida CPF e CNPJ brasileiros pelo algoritmo oficial de dígitos verificadores - não consulta
// nenhuma API externa nem armazena dados.
//
// Uso:
//   !validar 111.444.777-35
//   !validar 11144477735
//   !validar 11.222.333/0001-81
import type { CommandModule, CommandContext } from '../contracts.js';
import { orElse } from '../../../utils/or-else.js';

function onlyDigits(s: string): string {
  return s.replace(/\D/g, '');
}

function isAllSameDigit(s: string): boolean {
  return /^(\d)\1+$/.test(s);
}

function validateCpf(raw: string): boolean {
  const cpf = onlyDigits(raw);
  if (cpf.length !== 11 || isAllSameDigit(cpf)) return false;

  const digits = cpf.split('').map(Number);
  const calc = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += digits[i]! * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  return calc(9) === digits[9] && calc(10) === digits[10];
}

function validateCnpj(raw: string): boolean {
  const cnpj = onlyDigits(raw);
  if (cnpj.length !== 14 || isAllSameDigit(cnpj)) return false;

  const digits = cnpj.split('').map(Number);
  const calc = (len: number): number => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += digits[i]! * weights[i]!;
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };

  return calc(12) === digits[12] && calc(13) === digits[13];
}

function formatCpf(cpf: string): string {
  return cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

function formatCnpj(cnpj: string): string {
  return cnpj.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;

  const raw = orElse(argl.join(''), message.quotedMessage?.body ?? '').trim();
  const digits = onlyDigits(raw);

  if (digits === '') {
    await session.reply(message, i18n.t('command.validar.usage'));
    return;
  }

  if (digits.length === 11) {
    const ok = validateCpf(digits);
    await session.reply(message, i18n.t(ok ? 'command.validar.cpf_valid' : 'command.validar.cpf_invalid', {
      value: formatCpf(digits),
    }));
    return;
  }

  if (digits.length === 14) {
    const ok = validateCnpj(digits);
    await session.reply(message, i18n.t(ok ? 'command.validar.cnpj_valid' : 'command.validar.cnpj_invalid', {
      value: formatCnpj(digits),
    }));
    return;
  }

  await session.reply(message, i18n.t('command.validar.invalid_length', { length: digits.length }));
}

export const meta = {
  name:          'validar',
  aliases:       ['validar', 'validarcpf', 'validarcnpj', 'checkcpf', 'checkcnpj'],
  description:   'Valida CPF/CNPJ pelo algoritmo oficial de dígitos verificadores (sem consultar API externa).',
  usage:         '!validar <CPF ou CNPJ>',
  requiredLevel: 'user' as const,
  category:      'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
