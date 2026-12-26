// `!roletadesafio [@pessoa]` - sorteia um desafio leve.
import type { CommandContext } from '../contracts.js';
import { pickRandom }          from '../../../utils/dialogue.js';

const DARES = [
  'Manda um áudio cantando os parabéns pra ninguém em especial.',
  'Descreva seu dia usando só emojis.',
  'Conte a piada mais sem graça que você conhece.',
  'Mande uma foto de algo aleatório perto de você agora.',
  'Escreva um elogio sincero pra pessoa acima na conversa.',
  'Fale 3 coisas que você é grato(a) hoje.',
  'Imite o áudio de alguém do grupo (com carinho!).',
  'Compartilhe a última foto engraçada do seu celular.',
  'Diga uma curiosidade aleatória que você sabe.',
  'Mande uma figurinha/sticker que represente seu humor agora.',
  'Recomende um filme ou série pro grupo assistir.',
  'Conte uma pequena vergonha alheia (sem citar nomes reais).',
];

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n, argl } = ctx;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.roletadesafio.help'));
    return;
  }

  const target = message.mentions?.[0];
  const dare = pickRandom(DARES) ?? DARES[0]!;

  if (target != null) {
    await session.replyWithMentions(message, i18n.t('command.roletadesafio.for_target', { target: `@${target.split('@')[0]}`, dare }), [target]);
    return;
  }

  await session.reply(message, i18n.t('command.roletadesafio.result', { dare }));
}

export const meta = {
  name:          'roletadesafio',
  aliases:       ['roletadesafio', 'desafioaleatorio'],
  description:   'Sorteia um desafio leve e seguro — pra você ou pra quem você mencionar.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!roletadesafio [@pessoa]',
  category:      'fun',
} as const;

export default { handler, meta };
export { handler };
