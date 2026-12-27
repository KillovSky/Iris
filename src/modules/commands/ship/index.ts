// Calcula a "compatibilidade" entre dois usuários de forma divertida.
//
// Uso:
//   !ship @a @b         → compatibilidade entre dois mencionados
//   !ship @a            → compatibilidade entre você e o mencionado
//   !ship               → compatibilidade entre você e alguém aleatório do grupo
//   Responda com !ship  → você + autor da mensagem citada
import type { CommandModule, CommandContext } from '../contracts.js';
import { resolveTargets } from '../../../utils/target.js';
import { shortJid }       from '../../../utils/jid.js';
import { randomFloat } from '../../../utils/numbers.js';

function shipScore(a: string, b: string): number {
  // Score determinístico baseado nos JIDs - mesma dupla sempre tem o mesmo resultado
  const seed = Array.from(`${a}${b}`).reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return ((seed * 1_013_904_223 + 1_664_525) >>> 0) % 101; // 0-100
}

function scoreLabel(score: number): { emoji: string; label: string } {
  if (score >= 95) return { emoji: '💍', label: 'Almas Gêmeas!' };
  if (score >= 85) return { emoji: '💘', label: 'Amor Verdadeiro' };
  if (score >= 75) return { emoji: '❤️',  label: 'Muito Compatíveis' };
  if (score >= 60) return { emoji: '💕', label: 'Boa Química' };
  if (score >= 45) return { emoji: '💛', label: 'Pode Rolar' };
  if (score >= 30) return { emoji: '🤔', label: 'Incerto...' };
  if (score >= 15) return { emoji: '🙃', label: 'Improvável' };
  return { emoji: '💔', label: 'Incompatíveis' };
}

function progressBar(score: number): string {
  const filled = Math.round(score / 10);
  return '█'.repeat(filled) + '░'.repeat(10 - filled);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;
  const chatId  = message.chat.id;
  const selfId  = message.sender.id;

  if (argl.includes('--help')) {
    await session.reply(message, i18n.t('command.ship.help'));
    return;
  }

  // Resolve dois alvos
  const [t1, t2] = resolveTargets(ctx, 2);
  if (t1 == null || t2 == null) return;

  // Se só encontrou um alvo e é self, pega aleatório do grupo
  const jid1 = t1.jid;
  let jid2 = t2.jid;

  if (t2.origin === 'self' && t1.origin === 'self' && ctx.chat.members.length > 1) {
    const members  = ctx.chat.members.filter((m) => m !== selfId);
    const random   = members[Math.floor(randomFloat() * members.length)]!;
    jid2 = random;
  }

  const score = shipScore(jid1, jid2);
  const { emoji, label } = scoreLabel(score);
  const bar   = progressBar(score);

  const name1 = `@${shortJid(jid1)}`;
  const name2 = `@${shortJid(jid2)}`;

  // Nome do ship: primeiras metades dos números
  const n1 = shortJid(jid1).slice(0, 4);
  const n2 = shortJid(jid2).slice(-4);
  const shipName = `${n1}${n2}`;

  await session.sendText(chatId, i18n.t('command.ship.result', {
    ship_name: shipName, name1, name2, bar, score, emoji, label,
  }), { mentions: [jid1, jid2], quotedMessage: message });
}

export const meta = {
  name:          'Ship',
  aliases:       ['ship','shipp','casal','amor','compatibilidade','match','love'],
  description:   'Calcula a compatibilidade entre dois usuários de forma divertida!',
  requiredLevel: 'user' as const,
  usage:         '!ship [@a] [@b] | responda com !ship | !ship sozinho',
  category:      'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
