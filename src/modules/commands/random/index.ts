// `!random` - canivete suíço de aleatoriedade da Íris.
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid }   from '../../../utils/jid.js';
import {
  MATERIAL_KEYS, MATERIAL_EMOJIS, type MaterialKey,
  MATERIALS_GROUP, MATERIALS_SERVER,
} from '../../../utils/modules/materials.js';
import { randomFloat } from '../../../utils/numbers.js';

function pickOne<T>(arr: readonly T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[Math.floor(randomFloat() * arr.length)];
}

function pickN<T>(arr: readonly T[], count: number): T[] {
  const pool: T[] = [...arr];
  const result: T[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(randomFloat() * (pool.length - i));
    result.push(pool[idx] as T);
    [pool[idx], pool[pool.length - 1 - i]] = [pool[pool.length - 1 - i] as T, pool[idx] as T];
  }
  return result;
}

function randInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(randomFloat() * (hi - lo + 1)) + lo;
}

const FRASES = [
  'A sorte favorece quem tenta de novo. 🍀',
  'Hoje é um bom dia pra começar aquilo que você vem adiando.',
  'Nem toda tempestade vem pra atrapalhar sua vida.',
  'Feito é melhor que perfeito.',
  'Você é mais capaz do que ontem imaginava.',
  'Descanso também é produtividade.',
  'Pequenos passos todos os dias somam quilômetros no fim do ano.',
  'Ninguém constrói nada sólido com pressa.',
  'O medo é só a bússola apontando pra onde você deveria crescer.',
  'Comparar seu capítulo 3 com o capítulo 20 de outra pessoa não é justo.',
  'Errar faz parte — desistir é que é opcional.',
  'Se ninguém aplaudiu, aplauda você mesmo. Valeu igual.',
] as const;

const PERGUNTAS = [
  'Se você pudesse dominar um idioma instantaneamente, qual seria?',
  'Qual foi a última coisa que te fez rir sem parar?',
  'Praia ou montanha? Sem enrolação.',
  'Qual habilidade inútil você tem orgulho de ter?',
  'Se o grupo virasse um reality show, qual seria o nome?',
  'Qual foi a comida mais estranha que você já experimentou?',
  'Se pudesse teletransportar pra qualquer lugar agora, pra onde iria?',
  'Qual série você recomenda de olhos fechados?',
  'Manhã ou madrugada — quando você rende mais?',
  'Qual foi a mentira mais inocente que você já contou?',
  'Se ganhasse um dia de folga surpresa amanhã, o que faria?',
  'Qual é a sua teoria da conspiração favorita (mesmo sabendo que é boba)?',
] as const;

const DESAFIOS = [
  'Manda um áudio cantando (mal, se precisar) por 10 segundos.',
  'Troca seu nome no grupo por um apelido ridículo por 1 hora.',
  'Conta o segredo mais bobo que você guarda.',
  'Manda uma foto de como você tá agora, sem se arrumar antes.',
  'Elogia 3 pessoas do grupo, uma de cada vez.',
  'Fica 30 minutos sem usar emoji nas mensagens.',
  'Compartilha a última foto engraçada do seu rolo de câmera.',
  'Descreve seu dia usando só emojis.',
  'Conta uma piada — se ninguém rir, manda outra.',
  'Manda a música que tá tocando na sua cabeça agora.',
] as const;

const CORES: ReadonlyArray<{ name: string; hex: string; emoji: string }> = [
  { name: 'Vermelho Coral',  hex: '#FF6B5B', emoji: '🔴' },
  { name: 'Azul Petróleo',   hex: '#0A4D68', emoji: '🔵' },
  { name: 'Verde Menta',     hex: '#3EB489', emoji: '🟢' },
  { name: 'Amarelo Mostarda',hex: '#E1AD01', emoji: '🟡' },
  { name: 'Roxo Ametista',   hex: '#9966CC', emoji: '🟣' },
  { name: 'Laranja Queimado',hex: '#CC5500', emoji: '🟠' },
  { name: 'Rosa Chiclete',   hex: '#FF69B4', emoji: '🌸' },
  { name: 'Preto Ônix',      hex: '#0B0B0B', emoji: '⚫' },
  { name: 'Branco Neve',     hex: '#FAFAFA', emoji: '⚪' },
  { name: 'Marrom Terracota',hex: '#A0522D', emoji: '🟤' },
] as const;

const EMOJIS = [
  '😂','🔥','💀','🎉','😎','🥶','🤡','👀','🚀','🌈','🍕','🐸',
  '🎲','🦖','🛸','🍩','😴','🤯','🐢','🎃','🧠','🍀','🐙','🎧',
] as const;

/** Palavras que ativam um "modo" dedicado quando usadas como primeiro argumento. */
const KEYWORD_MODES = new Set([
  'frase', 'motivacional', 'pergunta', 'desafio', 'casal', 'numero', 'número',
  'cor', 'emoji', 'decisao', 'decisão', 'loja',
]);

interface PendingModAction {
  readonly action:      'ban' | 'admin';
  readonly target:      string;
  readonly requestedBy: string;
  readonly expiresAt:   number;
}

const PENDING_MOD = new Map<string, PendingModAction>();
const MOD_CONFIRM_WINDOW_MS = 60_000; // 1 minuto

interface PendingLoja {
  readonly winner:    string;
  readonly material:  MaterialKey;
  readonly qty:        number;
  readonly expiresAt: number;
}

const PENDING_LOJA = new Map<string, PendingLoja>();
const LOJA_CONFIRM_WINDOW_MS = 5 * 60_000; // 5 minutos
const LOJA_COOLDOWN_MS = 24 * 60 * 60_000; // 1 vez por dia por grupo

/** Admin do grupo, dono do grupo ou owner do bot - mesmo critério de `!mute`/`!votarban`. */
function canModerate(ctx: CommandContext): boolean {
  const { chat, sender, perms } = ctx;
  return chat.isAdmin || chat.isCreator || perms.isOwner(sender.id);
}

/** Membros elegíveis para virar alvo de `-ban`/`-admin`: exclui admins, criador e owner do bot. */
function eligibleForModAction(ctx: CommandContext): string[] {
  const { chat, perms } = ctx;
  return chat.members.filter((m) =>
    !chat.admins.includes(m) &&
    m !== chat.creator &&
    !perms.isOwner(m),
  );
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, args, chat, sender, perms, sql, i18n, groups, logger } = ctx;
  const chatId  = message.chat.id;
  const isGroup = message.chat.isGroup;

  if (argl.includes('--help') || argl[0] === 'ajuda') {
    await session.reply(message, i18n.t('command.random.help'));
    return;
  }

  const sub = (argl[0] ?? '').toLowerCase();

  // coins <quantidade> - só owner do bot
  if (sub === 'coins') {
    if (!perms.isOwner(sender.id)) {
      await session.reply(message, i18n.t('extras.owner_only'));
      return;
    }
    if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }

    const amount = Number(args[1]);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) {
      await session.reply(message, i18n.t('command.random.coins_usage'));
      return;
    }

    const pool = chat.members.filter((m) => m !== sender.id);
    const winner = pickOne(pool.length > 0 ? pool : chat.members);
    if (winner == null) { await session.reply(message, i18n.t('command.sortear.no_members')); return; }

    await sql.bank.upsert(winner, 'default');
    await sql.bank.addCoins(winner, 'default', amount);
    logger.info('random.coins', { chatId, winner, amount, grantedBy: sender.id });

    await session.sendText(chatId,
      i18n.t('command.random.coins_result', { winner: shortJid(winner), amount: String(amount) }),
      { mentions: [winner], quotedMessage: message },
    );
    return;
  }

  // -ban / -admin - só admin/dono do grupo ou owner do bot
  if (sub === '-ban' || sub === '-admin') {
    const action: 'ban' | 'admin' = sub === '-ban' ? 'ban' : 'admin';

    if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
    if (!canModerate(ctx)) { await session.reply(message, i18n.t('extras.no_permission')); return; }
    if (!chat.isBotAdmin) { await session.reply(message, i18n.t('extras.bot_not_admin')); return; }

    const confirming = argl[1] === 'confirmar' || argl[1] === 'confirm';

    if (confirming) {
      const pending = PENDING_MOD.get(chatId);
      if (pending?.action !== action) {
        await session.reply(message, i18n.t('command.random.mod_no_pending'));
        return;
      }
      if (Date.now() > pending.expiresAt) {
        PENDING_MOD.delete(chatId);
        await session.reply(message, i18n.t('command.random.mod_expired'));
        return;
      }

      PENDING_MOD.delete(chatId);
      try {
        if (action === 'ban') {
          await groups.updateParticipants(chatId, [pending.target], 'remove');
          await session.sendText(chatId,
            i18n.t('command.random.ban_executed', { target: shortJid(pending.target) }),
            { mentions: [pending.target], quotedMessage: message });
        } else {
          await groups.updateParticipants(chatId, [pending.target], 'promote');
          await session.sendText(chatId,
            i18n.t('command.random.admin_executed', { target: shortJid(pending.target) }),
            { mentions: [pending.target], quotedMessage: message });
        }
        logger.info(`random.${action}.executed`, { chatId, target: pending.target, by: sender.id });
      } catch (err) {
        logger.warn(`random.${action}.failed`, { chatId, target: pending.target, error: String(err) });
        await session.reply(message, i18n.t('command.random.mod_exec_failed'));
      }
      return;
    }

    const eligible = eligibleForModAction(ctx);
    if (eligible.length === 0) {
      await session.reply(message, i18n.t('command.random.mod_no_targets'));
      return;
    }

    const target = pickOne(eligible)!;
    PENDING_MOD.set(chatId, { action, target, requestedBy: sender.id, expiresAt: Date.now() + MOD_CONFIRM_WINDOW_MS });

    const key = action === 'ban' ? 'command.random.ban_confirm' : 'command.random.admin_confirm';
    await session.sendText(chatId,
      i18n.t(key, { target: shortJid(target), seconds: String(MOD_CONFIRM_WINDOW_MS / 1000) }),
      { mentions: [target], quotedMessage: message },
    );
    return;
  }

  // loja - sorteio diário de material, disponível a qualquer usuário
  if (sub === 'loja') {
    if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }

    if (argl[1] === 'confirmar' || argl[1] === 'confirm') {
      const pending = PENDING_LOJA.get(chatId);
      if (pending == null) { await session.reply(message, i18n.t('command.random.loja_no_pending')); return; }
      if (Date.now() > pending.expiresAt) {
        PENDING_LOJA.delete(chatId);
        await session.reply(message, i18n.t('command.random.loja_expired'));
        return;
      }
      if (sender.id !== pending.winner) {
        await session.reply(message, i18n.t('command.random.loja_not_your_prize'));
        return;
      }

      PENDING_LOJA.delete(chatId);
      await sql.leveling.upsert(pending.winner, MATERIALS_GROUP, MATERIALS_SERVER);
      await sql.general.execute(
        `UPDATE leveling SET ${pending.material} = ${pending.material} + ? WHERE user_id = ? AND group_id = ? AND server = ?`,
        [pending.qty, pending.winner, MATERIALS_GROUP, MATERIALS_SERVER],
      );
      logger.info('random.loja.claimed', { chatId, winner: pending.winner, material: pending.material, qty: pending.qty });

      await session.sendText(chatId,
        i18n.t('command.random.loja_claimed', {
          winner: shortJid(pending.winner),
          emoji: MATERIAL_EMOJIS[pending.material], qty: String(pending.qty), material: pending.material,
        }),
        { mentions: [pending.winner], quotedMessage: message },
      );
      return;
    }

    await sql.groups.upsert(chatId, 'default');
    const meta = await sql.groups.getMeta(chatId, 'default');
    const last = meta.randomLottery?.lastDrawAt ?? 0;

    if (Date.now() - last < LOJA_COOLDOWN_MS) {
      const remainingH = Math.ceil((LOJA_COOLDOWN_MS - (Date.now() - last)) / 3_600_000);
      await session.reply(message, i18n.t('command.random.loja_cooldown', { hours: String(remainingH) }));
      return;
    }

    if (chat.members.length === 0) { await session.reply(message, i18n.t('command.sortear.no_members')); return; }

    const winner   = pickOne(chat.members)!;
    const material = pickOne(MATERIAL_KEYS)!;
    const qty      = randInt(1, material === 'diamond' || material === 'rubi' ? 1 : material === 'gold' ? 2 : 5);

    await sql.groups.updateMeta(chatId, 'default', { randomLottery: { lastDrawAt: Date.now() } });
    PENDING_LOJA.set(chatId, { winner, material, qty, expiresAt: Date.now() + LOJA_CONFIRM_WINDOW_MS });

    await session.sendText(chatId,
      i18n.t('command.random.loja_result', {
        winner: shortJid(winner), emoji: MATERIAL_EMOJIS[material], qty: String(qty), material,
        minutes: String(LOJA_CONFIRM_WINDOW_MS / 60_000),
      }),
      { mentions: [winner], quotedMessage: message },
    );
    return;
  }

  // numero <min> <max>
  if (sub === 'numero' || sub === 'número') {
    const min = Number(args[1] ?? '1');
    const max = Number(args[2] ?? '100');
    if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
      await session.reply(message, i18n.t('command.random.numero_usage'));
      return;
    }
    await session.reply(message, i18n.t('command.random.numero_result', {
      result: String(randInt(min, max)), min: String(Math.min(min, max)), max: String(Math.max(min, max)),
    }));
    return;
  }

  // decisao [opções separadas por espaço]
  if (sub === 'decisao' || sub === 'decisão') {
    const options = args.slice(1);
    if (options.length >= 2) {
      await session.reply(message, i18n.t('command.random.decisao_options', {
        options: options.join(', '), result: pickOne(options)!,
      }));
      return;
    }
    const result = pickOne(['Sim ✅', 'Não ❌'] as const)!;
    await session.reply(message, i18n.t('command.random.decisao_result', { result }));
    return;
  }

  // frase / motivacional
  if (sub === 'frase' || sub === 'motivacional') {
    await session.reply(message, i18n.t('command.random.frase_result', { frase: pickOne(FRASES)! }));
    return;
  }

  // pergunta
  if (sub === 'pergunta') {
    await session.reply(message, i18n.t('command.random.pergunta_result', { pergunta: pickOne(PERGUNTAS)! }));
    return;
  }

  // desafio
  if (sub === 'desafio') {
    if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
    const target = pickOne(chat.members.length > 0 ? chat.members : [sender.id])!;
    await session.sendText(chatId,
      i18n.t('command.random.desafio_result', { target: shortJid(target), desafio: pickOne(DESAFIOS)! }),
      { mentions: [target], quotedMessage: message },
    );
    return;
  }

  // casal
  if (sub === 'casal') {
    if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
    if (chat.members.length < 2) { await session.reply(message, i18n.t('command.random.casal_not_enough')); return; }
    const [a, b] = pickN(chat.members, 2) as [string, string];
    await session.sendText(chatId,
      i18n.t('command.random.casal_result', { a: shortJid(a), b: shortJid(b) }),
      { mentions: [a, b], quotedMessage: message },
    );
    return;
  }

  // cor
  if (sub === 'cor') {
    const c = pickOne(CORES)!;
    await session.reply(message, i18n.t('command.random.cor_result', { emoji: c.emoji, name: c.name, hex: c.hex }));
    return;
  }

  // emoji
  if (sub === 'emoji') {
    await session.reply(message, i18n.t('command.random.emoji_result', { emoji: pickOne(EMOJIS)! }));
    return;
  }

  // <assunto> - sorteio temático de membro
  if (sub !== "" && !KEYWORD_MODES.has(sub)) {
    if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
    if (chat.members.length === 0) { await session.reply(message, i18n.t('command.sortear.no_members')); return; }
    const winner = pickOne(chat.members)!;
    await session.sendText(chatId,
      i18n.t('command.random.assunto_result', { assunto: args.join(' '), winner: shortJid(winner) }),
      { mentions: [winner], quotedMessage: message },
    );
    return;
  }

  // padrão (sem argumentos): sorteia 1 membro do grupo
  if (!isGroup) { await session.reply(message, i18n.t('extras.only_groups')); return; }
  if (chat.members.length === 0) { await session.reply(message, i18n.t('command.sortear.no_members')); return; }
  const winner = pickOne(chat.members)!;
  await session.sendText(chatId,
    i18n.t('command.random.default_result', { total: String(chat.members.length), winner: shortJid(winner) }),
    { mentions: [winner], quotedMessage: message },
  );
}

export const meta = {
  name:        'Random',
  aliases:     ['random', 'rand', 'aleatorio', 'aleatório'],
  description: 'Canivete suíço de aleatoriedade: sorteios temáticos, frases, desafios e ações administrativas por sorteio (com permissão).',
  usage:       '!random --help',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
