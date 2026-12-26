// `!debate <tema>` - gerador de ângulos de debate equilibrados.
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const LENSES: Array<{ label: string; forQ: string; againstQ: string }> = [
  { label: 'Custo/benefício', forQ: 'Quais ganhos concretos {tema} traria que compensem o esforço/custo?', againstQ: 'Existe um custo (tempo, dinheiro, atenção) que supera o benefício esperado?' },
  { label: 'Ética/valores',   forQ: 'Que princípio ou valor {tema} defende ou fortalece?', againstQ: 'Algum princípio ou valor é comprometido por {tema}?' },
  { label: 'Praticidade',     forQ: 'É viável implementar {tema} com os recursos disponíveis hoje?', againstQ: 'Que obstáculo prático torna {tema} difícil de executar bem?' },
  { label: 'Longo prazo',     forQ: 'Como {tema} se sustenta ou melhora com o tempo?', againstQ: 'Que efeito colateral {tema} pode gerar mais adiante?' },
  { label: 'Precedente',      forQ: 'Existe um caso parecido em que algo como {tema} deu certo?', againstQ: 'Existe um caso parecido em que algo como {tema} deu errado?' },
];

async function handler(ctx: CommandContext): Promise<void> {
  const { message, arg, session, i18n, argl } = ctx;
  const tema = arg.trim();

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.debate.help'));
    return;
  }

  if (tema === '') {
    await session.reply(message, usageTip('!debate <tema>', 'Ex: !debate mudar o horário das reuniões do grupo'));
    return;
  }

  const lines = LENSES.map((l) => {
    const forQ = l.forQ.replace(/\{tema\}/g, `*${tema}*`);
    const againstQ = l.againstQ.replace(/\{tema\}/g, `*${tema}*`);
    return `*${l.label}*\n  ➕ ${forQ}\n  ➖ ${againstQ}`;
  }).join('\n\n');

  await session.reply(message, i18n.t('command.debate.result', { tema, lenses: lines }));
}

export const meta = {
  name:          'debate',
  aliases:       ['debate', 'prosecontras'],
  description:   'Gera perguntas equilibradas (prós/contras) por categoria pra estruturar uma discussão saudável.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!debate <tema>',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
