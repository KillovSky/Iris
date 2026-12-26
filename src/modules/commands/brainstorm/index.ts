// `!brainstorm <tema>` - assistente de brainstorm.
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const ANGLES = [
  'Substituir: o que dá pra trocar por outra coisa e ainda funcionar?',
  'Combinar: dá pra juntar {tema} com outra ideia/área que já funciona bem?',
  'Adaptar: o que outros grupos/projetos parecidos já fizeram que dá pra copiar/adaptar?',
  'Modificar: o que acontece se aumentar/diminuir a escala, o tempo ou o orçamento de {tema}?',
  'Outro uso: {tema} serve pra algo além do óbvio? Que outro público se beneficiaria?',
  'Eliminar: o que dá pra tirar de {tema} e ainda funcionar (ou ficar até melhor)?',
  'Reverter/reorganizar: e se {tema} fosse feito na ordem inversa, ou por outra pessoa?',
];

const FIVE_W = [
  'Quem: quem são as pessoas envolvidas/afetadas por {tema}, e quem mais poderia estar?',
  'O quê: qual é o resultado mínimo aceitável de {tema}, e qual seria o resultado ideal?',
  'Quando: existe um prazo natural ou sazonalidade que ajuda (ou atrapalha) {tema}?',
  'Onde: {tema} muda se o lugar/contexto for diferente?',
  'Por quê: qual problema real {tema} resolve — e existe uma forma mais simples de resolver o mesmo problema?',
  'Como: qual é o primeiro passo pequeno e concreto pra começar {tema} hoje?',
];

async function handler(ctx: CommandContext): Promise<void> {
  const { message, arg, session, i18n, argl } = ctx;
  const tema = arg.trim();

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.brainstorm.help'));
    return;
  }

  if (tema === '') {
    await session.reply(message, usageTip('!brainstorm <tema>', 'Ex: !brainstorm festa de fim de ano do grupo'));
    return;
  }

  const fill = (line: string): string => `• ${line.replace(/\{tema\}/g, `*${tema}*`)}`;

  await session.reply(message, i18n.t('command.brainstorm.result', {
    tema,
    angles: ANGLES.map(fill).join('\n'),
    fivew:  FIVE_W.map(fill).join('\n'),
  }));
}

export const meta = {
  name:          'brainstorm',
  aliases:       ['brainstorm', 'chuvadeideias'],
  description:   'Gera perguntas/ângulos estruturados (SCAMPER + 5W1H) pra ajudar o grupo a ter ideias sobre um tema.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!brainstorm <tema>',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
