// Consulta DDD brasileiro - descobre de qual estado/cidade é um número.
//
// Uso inteligente:
//   !ddd 11                → São Paulo
//   !ddd 5511999999999     → extrai o DDD do número automaticamente
//   !ddd @user             → descobre o DDD do número do usuário marcado
//   Responda msg + !ddd    → extrai DDD de qualquer número na mensagem
import type { CommandModule, CommandContext } from '../contracts.js';
import { resolveTarget } from '../../../utils/target.js';
import { extractText }   from '../../../utils/smart-input.js';

const DDD_MAP: Record<string, { estado: string; uf: string; cidades: string[] }> = {
  '11': { estado: 'São Paulo', uf: 'SP', cidades: ['São Paulo (capital e Grande SP)'] },
  '12': { estado: 'São Paulo', uf: 'SP', cidades: ['São José dos Campos', 'Taubaté'] },
  '13': { estado: 'São Paulo', uf: 'SP', cidades: ['Santos', 'São Vicente', 'Guarujá'] },
  '14': { estado: 'São Paulo', uf: 'SP', cidades: ['Bauru', 'Marília'] },
  '15': { estado: 'São Paulo', uf: 'SP', cidades: ['Sorocaba', 'Itapetininga'] },
  '16': { estado: 'São Paulo', uf: 'SP', cidades: ['Ribeirão Preto', 'Araraquara'] },
  '17': { estado: 'São Paulo', uf: 'SP', cidades: ['São José do Rio Preto', 'Catanduva'] },
  '18': { estado: 'São Paulo', uf: 'SP', cidades: ['Presidente Prudente', 'Araçatuba'] },
  '19': { estado: 'São Paulo', uf: 'SP', cidades: ['Campinas', 'Piracicaba'] },
  '21': { estado: 'Rio de Janeiro', uf: 'RJ', cidades: ['Rio de Janeiro (capital e Grande RJ)'] },
  '22': { estado: 'Rio de Janeiro', uf: 'RJ', cidades: ['Campos dos Goytacazes', 'Macaé'] },
  '24': { estado: 'Rio de Janeiro', uf: 'RJ', cidades: ['Volta Redonda', 'Petrópolis'] },
  '27': { estado: 'Espírito Santo', uf: 'ES', cidades: ['Vitória', 'Serra', 'Vila Velha'] },
  '28': { estado: 'Espírito Santo', uf: 'ES', cidades: ['Cachoeiro de Itapemirim'] },
  '31': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Belo Horizonte (capital e RMBH)'] },
  '32': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Juiz de Fora'] },
  '33': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Governador Valadares'] },
  '34': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Uberlândia', 'Uberaba'] },
  '35': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Pouso Alegre', 'Varginha'] },
  '37': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Divinópolis', 'Formiga'] },
  '38': { estado: 'Minas Gerais', uf: 'MG', cidades: ['Montes Claros'] },
  '41': { estado: 'Paraná', uf: 'PR', cidades: ['Curitiba (capital e RMC)'] },
  '42': { estado: 'Paraná', uf: 'PR', cidades: ['Ponta Grossa', 'Guarapuava'] },
  '43': { estado: 'Paraná', uf: 'PR', cidades: ['Londrina'] },
  '44': { estado: 'Paraná', uf: 'PR', cidades: ['Maringá'] },
  '45': { estado: 'Paraná', uf: 'PR', cidades: ['Foz do Iguaçu', 'Cascavel'] },
  '46': { estado: 'Paraná', uf: 'PR', cidades: ['Francisco Beltrão', 'Pato Branco'] },
  '47': { estado: 'Santa Catarina', uf: 'SC', cidades: ['Joinville', 'Blumenau'] },
  '48': { estado: 'Santa Catarina', uf: 'SC', cidades: ['Florianópolis (capital)'] },
  '49': { estado: 'Santa Catarina', uf: 'SC', cidades: ['Chapecó', 'Lages'] },
  '51': { estado: 'Rio Grande do Sul', uf: 'RS', cidades: ['Porto Alegre (capital e RMPA)'] },
  '53': { estado: 'Rio Grande do Sul', uf: 'RS', cidades: ['Pelotas', 'Rio Grande'] },
  '54': { estado: 'Rio Grande do Sul', uf: 'RS', cidades: ['Caxias do Sul', 'Passo Fundo'] },
  '55': { estado: 'Rio Grande do Sul', uf: 'RS', cidades: ['Santa Maria', 'Ijuí'] },
  '61': { estado: 'Brasília / Goiás', uf: 'DF/GO', cidades: ['Brasília (DF)', 'Entorno do DF'] },
  '62': { estado: 'Goiás', uf: 'GO', cidades: ['Goiânia (capital e RMG)'] },
  '63': { estado: 'Tocantins', uf: 'TO', cidades: ['Palmas (capital)'] },
  '64': { estado: 'Goiás', uf: 'GO', cidades: ['Rio Verde', 'Itumbiara'] },
  '65': { estado: 'Mato Grosso', uf: 'MT', cidades: ['Cuiabá (capital)'] },
  '66': { estado: 'Mato Grosso', uf: 'MT', cidades: ['Rondonópolis', 'Sinop'] },
  '67': { estado: 'Mato Grosso do Sul', uf: 'MS', cidades: ['Campo Grande (capital)'] },
  '68': { estado: 'Acre', uf: 'AC', cidades: ['Rio Branco (capital)'] },
  '69': { estado: 'Rondônia', uf: 'RO', cidades: ['Porto Velho (capital)'] },
  '71': { estado: 'Bahia', uf: 'BA', cidades: ['Salvador (capital e RMS)'] },
  '73': { estado: 'Bahia', uf: 'BA', cidades: ['Ilhéus', 'Itabuna'] },
  '74': { estado: 'Bahia', uf: 'BA', cidades: ['Juazeiro', 'Jacobina'] },
  '75': { estado: 'Bahia', uf: 'BA', cidades: ['Feira de Santana'] },
  '77': { estado: 'Bahia', uf: 'BA', cidades: ['Vitória da Conquista', 'Barreiras'] },
  '79': { estado: 'Sergipe', uf: 'SE', cidades: ['Aracaju (capital)'] },
  '81': { estado: 'Pernambuco', uf: 'PE', cidades: ['Recife (capital e RMR)'] },
  '82': { estado: 'Alagoas', uf: 'AL', cidades: ['Maceió (capital)'] },
  '83': { estado: 'Paraíba', uf: 'PB', cidades: ['João Pessoa (capital)'] },
  '84': { estado: 'Rio Grande do Norte', uf: 'RN', cidades: ['Natal (capital)'] },
  '85': { estado: 'Ceará', uf: 'CE', cidades: ['Fortaleza (capital e RMF)'] },
  '86': { estado: 'Piauí', uf: 'PI', cidades: ['Teresina (capital)'] },
  '87': { estado: 'Pernambuco', uf: 'PE', cidades: ['Petrolina', 'Caruaru'] },
  '88': { estado: 'Ceará', uf: 'CE', cidades: ['Juazeiro do Norte', 'Sobral'] },
  '89': { estado: 'Piauí', uf: 'PI', cidades: ['Picos', 'Parnaíba'] },
  '91': { estado: 'Pará', uf: 'PA', cidades: ['Belém (capital e RMB)'] },
  '92': { estado: 'Amazonas', uf: 'AM', cidades: ['Manaus (capital)'] },
  '93': { estado: 'Pará', uf: 'PA', cidades: ['Santarém'] },
  '94': { estado: 'Pará', uf: 'PA', cidades: ['Marabá'] },
  '95': { estado: 'Roraima', uf: 'RR', cidades: ['Boa Vista (capital)'] },
  '96': { estado: 'Amapá', uf: 'AP', cidades: ['Macapá (capital)'] },
  '97': { estado: 'Amazonas', uf: 'AM', cidades: ['Parintins', 'Tefé'] },
  '98': { estado: 'Maranhão', uf: 'MA', cidades: ['São Luís (capital)'] },
  '99': { estado: 'Maranhão', uf: 'MA', cidades: ['Imperatriz', 'Caxias'] },
};

function extractDdd(input: string): string | null {
  // Extrai DDD de número brasileiro em qualquer formato
  const digits = input.replace(/\D/g, '');
  // Número completo com DDI (55) + DDD
  if (digits.startsWith('55') && digits.length >= 12) {
    return digits.slice(2, 4);
  }
  // Número com DDD (11 dígitos)
  if (digits.length >= 10 && digits.length <= 11) {
    return digits.slice(0, 2);
  }
  // Só o DDD (2 dígitos)
  if (digits.length === 2) {
    return digits;
  }
  return null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;

  // Tenta extrair de: menção, args, quoted message
  let rawInput = ctx.argl[0] ?? '';

  // Se há menção, usa o número do JID
  const targetInfo = resolveTarget(ctx);
  if (targetInfo.origin === 'mention' || targetInfo.origin === 'quoted-author' ||
      targetInfo.origin === 'arg-number' || targetInfo.origin === 'arg-jid') {
    rawInput = targetInfo.number;
  } else if (rawInput === "") {
    // Tenta extrair da mensagem citada
    const { text } = extractText(ctx, 0);
    rawInput = text;
  }

  const ddd = extractDdd(rawInput);

  if (ddd == null) {
    await session.reply(message, i18n.t('command.ddd.usage'));
    return;
  }

  const info = DDD_MAP[ddd];
  if (info == null) {
    await session.reply(message, i18n.t('command.ddd.not_found', { ddd }));
    return;
  }

  const cidades = info.cidades.join(', ');
  await session.reply(message, i18n.t('command.ddd.result', {
    ddd, estado: info.estado, uf: info.uf, cidades,
  }));
}

export const meta = {
  name:        'DDD',
  aliases:     ['ddd','codigo','codigoarea','areacode','telefone'],
  description: 'Descobre de qual estado/cidade é um DDD ou número brasileiro.',
  usage:       '!ddd <DDD|número> | !ddd @user | responda msg com !ddd',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
