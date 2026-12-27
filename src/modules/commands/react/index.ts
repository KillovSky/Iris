// Reage a mensagens com emojis - individual ou aleatório.
//
// Uso:
//   Responda com !react ❤️      → reage com o emoji fornecido
//   Responda com !react         → reage com emoji aleatório
//   !react ❤️                   → reage na própria mensagem
//   !react amor                 → alias por nome (amor=❤️, legal=👍, etc.)
//   !react aleatório            → emoji aleatório
import type { CommandModule, CommandContext } from '../contracts.js';
import { getVipTier } from '../../../utils/modules/effects.js';
import { randomFloat } from '../../../utils/numbers.js';

// Reações exclusivas de VIP - precisa de pelo menos tier 1 (bronze).
const VIP_EMOJIS: Record<string, string> = {
  vip: '👑✨', exclusivo: '👑✨', realeza: '👑✨',
  coroa_dourada: '🥇👑', dragao: '🐉✨',
};

// Aliases por categoria
const ALIAS_MAP: Record<string, string> = {
  amor: '❤️', coração: '❤️', heart: '❤️', love: '❤️',
  fogo: '🔥', fire: '🔥', quente: '🔥',
  palmas: '👏', parabens: '🎉', festa: '🎉', legal: '👍',
  top: '👍', bom: '👍', otimo: '💯', perfeito: '💯',
  rir: '😂', haha: '😂', lol: '😂',
  triste: '😢', sad: '😢', choro: '😭',
  bravo: '😡', raiva: '😤', nao: '👎',
  surpreso: '😮', uau: '😮', wow: '🤩',
  dormir: '😴', sono: '😴', bored: '🥱',
  pensar: '🤔', duvida: '🤔',
  salvo: '🙏', amen: '🙏',
  olhos: '👀', ver: '👀',
  palhaco: '🤡', payaso: '🤡',
  caveira: '💀', morto: '💀',
};

const RANDOM_EMOJIS = [
  '❤️','🔥','😂','😮','😢','👍','👎','💯','🎉','🙏',
  '👀','🤔','😴','😡','🤩','💀','🤣','😍','🥳','⭐',
  '🏆','✅','❌','💪','🎯','🚀','💎','🌟','😎','🤯',
];

function extractEmoji(text: string): string | null {
  // Extrai qualquer emoji do texto
  const emojiRe = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F/u;
  const m = emojiRe.exec(text);
  return m?.[0] ?? null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const arg = ctx.argl[0]?.toLowerCase() ?? '';

  // Determina qual emoji usar
  let emoji: string;

  if (arg === "" || arg === 'aleatorio' || arg === 'aleatório' || arg === 'random') {
    emoji = RANDOM_EMOJIS[Math.floor(randomFloat() * RANDOM_EMOJIS.length)]!;
  } else if (VIP_EMOJIS[arg] != null) {
    const tier = await getVipTier(message.sender.id, 'default', ctx.sql.general).catch(() => 0);
    if (tier <= 0) {
      await session.reply(message, i18n.t('command.react.vip_only'));
      return;
    }
    emoji = VIP_EMOJIS[arg]!;
  } else if (ALIAS_MAP[arg] != null) {
    emoji = ALIAS_MAP[arg]!;
  } else {
    const extracted = extractEmoji(ctx.argl.join(' '));
    if (extracted != null) {
      emoji = extracted;
    } else {
      await session.reply(message, i18n.t('command.react.usage'));
      return;
    }
  }

  // Reage na mensagem citada (se houver) ou na própria mensagem
  const target = message.quotedMessage ?? message;

  try {
    await session.react(target, emoji);
  } catch {
    // Fallback se react não suportado para aquela mensagem
    await session.reply(message, emoji);
  }
}

export const meta = {
  name:        'React',
  aliases:     ['react','reagir','reacao','reação','emoji','emote'],
  description: 'Reage a mensagens com emojis. Responda com !react ❤️ ou !react aleatório!',
  usage:       'Responda com !react [emoji|alias|aleatório]',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
