// Geração de dados fictícios brasileiros para fins de desenvolvimento e testes.
//
// Subcomandos:
//   !4devs cpf               → CPF fictício
//   !4devs rg                → RG fictício
//   !4devs cnpj              → CNPJ fictício
//   !4devs pessoa            → dados completos de pessoa fictícia
//   !4devs <tipo> <qtd>      → múltiplos dados (máx. 5)
//   !4devs help              → ajuda

import type { FourDevsResult } from '@killovsky/4devs';
import type { CommandModule, CommandContext } from '../contracts.js';
import { waitReply }                          from '../../../utils/dialogue.js';

type DevType = 'cpf' | 'rg' | 'cnpj' | 'pessoa' | 'conta_bancaria' | 'cartao_de_credito' | 'cep' | 'pis_pasep' | 'titulo_de_eleitor';

const TYPE_MAP: Record<string, DevType> = {
  cpf:    'cpf',
  rg:     'rg',
  cnpj:   'cnpj',
  pessoa: 'pessoa',
  person: 'pessoa',
  bank:   'conta_bancaria',
  banco:  'conta_bancaria',
  credit: 'cartao_de_credito',
  cartao: 'cartao_de_credito',
  cep:    'cep',
  nis:    'pis_pasep',
  pis:    'pis_pasep',
  titulo: 'titulo_de_eleitor',
  voter:  'titulo_de_eleitor',
};

const TYPE_LABELS: Record<DevType, string> = {
  cpf: 'CPF', rg: 'RG', cnpj: 'CNPJ', pessoa: 'Pessoa',
  conta_bancaria: 'Conta Bancária', cartao_de_credito: 'Cartão de Crédito',
  cep: 'CEP', pis_pasep: 'NIS/PIS', titulo_de_eleitor: 'Título de Eleitor',
};

/** Cada item gerado é um texto simples (CPF, RG...) ou um objeto de campos (pessoa, conta...). */
type Generated = string | Record<string, unknown>;

/** Extrai o dado de uma resposta do 4devs, falhando se não houver nenhum. */
function unwrap<T>(result: FourDevsResult<T>): T {
  if (!result.success || result.data == null) throw new Error(result.error ?? 'resposta sem dados');
  return result.data;
}

async function generate(type: DevType, qty: number): Promise<Generated[]> {
  const { generators } = await import('@killovsky/4devs');
  const times = <T>(make: () => Promise<FourDevsResult<T>>): Promise<T[]> =>
    Promise.all(Array.from({ length: qty }, async () => unwrap(await make())));

  switch (type) {
    case 'cpf':               return times(() => generators.cpf());
    case 'rg':                return times(() => generators.rg());
    case 'cnpj':              return times(() => generators.cnpj());
    case 'pis_pasep':         return times(() => generators.pisPasep());
    case 'conta_bancaria':    return times(() => generators.bankAccount());
    case 'cartao_de_credito': return times(() => generators.creditCard());
    case 'pessoa':            return unwrap(await generators.people({ n: qty }));
    case 'cep':               return unwrap(await generators.people({ n: qty })).map((p) => p.cep);
    case 'titulo_de_eleitor': return times(async () => {
      const [uf] = unwrap(generators.uf({ n: 1 }));
      return generators.voterTitle({ uf: uf as Parameters<typeof generators.voterTitle>[0]['uf'] });
    });
  }
}

function formatEntry(entry: Generated, index: number): string {
  if (typeof entry === 'string') return `${index + 1}. \`${entry}\``;
  const lines = Object.entries(entry).map(([key, value]) =>
    `${key}: ${typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)}`);
  return `${index + 1}.\n${lines.join('\n')}`;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n, logger } = ctx;
  const sub = args[0]?.toLowerCase() ?? '';

  if (sub === '' || sub === 'help' || sub === '--help') {
    await session.reply(message, i18n.t('command.4devs.help')); return;
  }

  const typeKey  = TYPE_MAP[sub];
  if (typeKey == null) {
    await session.reply(message,
      i18n.t('command.4devs.invalid_type', { types: Object.keys(TYPE_MAP).join(', ') })
    ); return;
  }

  // Quantidade (1–5)
  const qtyRaw = parseInt(args[1] ?? '1', 10);
  const qty    = isNaN(qtyRaw) || qtyRaw < 1 ? 1 : Math.min(qtyRaw, 5);

  await session.reply(message, await waitReply(ctx.sql, i18n));

  try {
    const entries   = await generate(typeKey, qty);
    const label     = TYPE_LABELS[typeKey];
    const formatted = entries.map(formatEntry).join('\n\n');

    await session.reply(message, i18n.t('command.4devs.result', { label, qty: String(qty), data: formatted }));
    logger.debug('4devs generated', { type: typeKey, qty });

  } catch (err) {
    logger.error('4devs error', { error: String(err) });
    await session.reply(message, i18n.t('command.4devs.error'));
  }
}

export const meta = {
  name:          '4devs',
  aliases:       ['4devs', 'devs', 'fakedata', 'cpf', 'cnpj', 'dados'],
  description:   'Gera dados fictícios brasileiros (CPF, RG, CNPJ, pessoa...) para testes.',
  requiredLevel: 'user' as const,
  usage:         '!4devs <cpf|rg|cnpj|pessoa|banco|cartao|cep> [qtd]',
  category:      'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
