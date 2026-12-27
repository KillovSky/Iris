// Caça ao tesouro em grupo - jogo coletivo rápido, "primeiro a acertar ganha".
//
//   !tesouro (ou !tesouro cavar)  → esconde um tesouro no grupo (dica mascarada)
//   !tesouro dica                 → revela mais uma letra (sem custo)
//   <palavra>                     → tenta adivinhar, SEM prefixo
import type { CommandModule, CommandContext } from '../contracts.js';
import { groupOnlyReply } from '../../../utils/dialogue.js';
import { ACTIVE_GAME_HANDLERS } from '../../../plugins/game-listener/index.js';
import { reportMissionProgress } from '../../../utils/modules/missions.js';
import { getVipRewardMultiplier } from '../../../utils/modules/effects.js';
import { reportSeasonScore } from '../../../utils/modules/season.js';
import { applyGodparentBonus } from '../../../utils/modules/godparent.js';
import { randomFloat } from '../../../utils/numbers.js';
import { background } from '../../../utils/background.js';

const TREASURE_WORDS: readonly string[] = [
  'ouro', 'prata', 'rubi', 'safira', 'esmeralda', 'diamante', 'topazio', 'ametista',
  'moeda', 'joia', 'coroa', 'lingote', 'baú', 'mapa', 'pirata', 'galeao', 'corsario',
  'ilha', 'caravela', 'ametrina', 'perola', 'bronze', 'medalhao',
];

const HUNT_TTL_MS       = 90_000;
const HUNT_COOLDOWN_MS  = 3 * 60_000;
const REWARD_BASE       = 150;
const REWARD_PER_LETTER = 60;

interface TreasureState {
  chatId:      string;
  word:        string;
  revealed:    Set<number>; // índices de letras já reveladas
  startedAt:   number;
  reward:      number;
}

const HUNTS      = new Map<string, TreasureState>();
const COOLDOWNS  = new Map<string, number>(); // chatId → timestamp em que o cooldown acaba

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function pickWord(): string {
  return TREASURE_WORDS[Math.floor(randomFloat() * TREASURE_WORDS.length)]!;
}

function buildMask(word: string, revealed: Set<number>): string {
  return Array.from(word).map((ch, i) => (revealed.has(i) ? ch : '▢')).join(' ');
}

function computeReward(word: string): number {
  const base = REWARD_BASE + word.length * REWARD_PER_LETTER;
  const jitter = 0.8 + randomFloat() * 0.4; // ±20%
  return Math.round(base * jitter / 10) * 10;
}

async function handleRawAnswer(
  chatId: string, userId: string, answer: string, extras: Record<string, unknown>,
): Promise<boolean> {
  const state = HUNTS.get(chatId);
  if (state == null) return false;

  if (normalize(answer) !== normalize(state.word)) return true; // não reage a palpite errado — evita spam de reação

  const session = extras['session'] as CommandContext['session'];
  const sql     = extras['sql'] as CommandContext['sql'];
  const i18n    = extras['i18n'] as CommandContext['i18n'];

  HUNTS.delete(chatId);
  ACTIVE_GAME_HANDLERS.delete(chatId);
  COOLDOWNS.set(chatId, Date.now() + HUNT_COOLDOWN_MS);

  await sql.users.upsert(userId);
  const vipMult = await getVipRewardMultiplier(userId, 'default', sql.general);
  const reward = Math.round(state.reward * vipMult);
  await sql.users.addCoins(userId, 'default', reward);
  await reportMissionProgress(userId, 'default', 'treasure_found', 1, sql.general);
  await reportSeasonScore(userId, 'default', reward, sql.general);
  await applyGodparentBonus(userId, 'default', reward, sql.general, async (pid, amt) => {
    await sql.users.upsert(pid);
    await sql.users.addCoins(pid, 'default', amt);
  });

  await session.sendText(chatId, i18n.t('command.tesouro.found', {
    finder: userId.replace(/@.*/, ''), word: state.word, reward: reward.toLocaleString('pt-BR'),
  }), { mentions: [userId] }).catch(() => void 0);

  return true;
}

async function handleStart(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;

  if (HUNTS.has(chatId)) {
    await session.reply(message, i18n.t('command.tesouro.already_active'));
    return;
  }

  const cooldownEnd = COOLDOWNS.get(chatId) ?? 0;
  const now         = Date.now();
  if (now < cooldownEnd) {
    await session.reply(message, i18n.t('command.tesouro.cooldown', {
      remaining: Math.ceil((cooldownEnd - now) / 1_000),
    }));
    return;
  }

  const word    = pickWord();
  const reward  = computeReward(word);
  const revealed = new Set<number>([0]); // primeira letra sempre visível

  const state: TreasureState = { chatId, word, revealed, startedAt: now, reward };
  HUNTS.set(chatId, state);
  ACTIVE_GAME_HANDLERS.set(chatId, handleRawAnswer);

  await session.sendText(chatId, i18n.t('command.tesouro.started', {
    mask: buildMask(word, revealed), length: word.length, reward: reward.toLocaleString('pt-BR'),
    seconds: Math.round(HUNT_TTL_MS / 1_000),
  }));

  setTimeout(() => {
    background((async () => {
      const cur = HUNTS.get(chatId);
      if (cur?.startedAt !== state.startedAt) return; // já foi encontrado ou substituído
      HUNTS.delete(chatId);
      ACTIVE_GAME_HANDLERS.delete(chatId);
      COOLDOWNS.set(chatId, Date.now() + HUNT_COOLDOWN_MS);
      await session.sendText(chatId, i18n.t('command.tesouro.expired', { word: state.word })).catch(() => void 0);
    })());
  }, HUNT_TTL_MS);

}

async function handleHint(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const chatId = message.chat.id;
  const state  = HUNTS.get(chatId);

  if (state == null) {
    await session.reply(message, i18n.t('command.tesouro.no_active'));
    return;
  }
  if (state.revealed.size >= state.word.length - 1) {
    await session.reply(message, i18n.t('command.tesouro.hint_maxed', { mask: buildMask(state.word, state.revealed) }));
    return;
  }

  const hidden = Array.from(state.word).map((_, i) => i).filter((i) => !state.revealed.has(i));
  const next   = hidden[Math.floor(randomFloat() * hidden.length)]!;
  state.revealed.add(next);

  await session.reply(message, i18n.t('command.tesouro.hint', { mask: buildMask(state.word, state.revealed) }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n } = ctx;

  if (!message.chat.isGroup) {
    await session.reply(message, await groupOnlyReply(sql, i18n));
    return;
  }

  const sub = (args[0] ?? '').toLowerCase();

  if (['dica', 'hint'].includes(sub)) { await handleHint(ctx); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.tesouro.help'));
    return;
  }

  // '', 'cavar', 'buscar', 'iniciar' - todos iniciam um novo tesouro.
  await handleStart(ctx);
}

export const meta = {
  name:          'tesouro',
  aliases:       ['tesouro', 'treasure', 'cacaotesouro', 'cavar'],
  description:   'Caça ao tesouro em grupo: acerte a palavra escondida antes de todo mundo e leve os coins.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     true,
  usage:         '!tesouro [cavar|dica]',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
