// Casino completo da Íris com prisão, apostas escalonadas, jokenpô, dados, caça-níqueis e duelos
// PvP.
//
// Subcomandos:
//   !roleta / !roll            → Roleta russa 50/50 (6 câmaras, 3 balas)
//   !cara / !coroa / !flip     → Cara ou coroa
//   !pedra / !papel / !tesoura → Jokenpô contra a Íris
//   !cassino / !slot / !spin   → Caça-níqueis 3 rolos (jackpot = 3 iguais)
//   !dado / !dice              → Dado de 6 faces (>3 = win)
//   !steal / !roubar @user     → Tenta roubar materiais de outro usuário
//   !duelo @user <aposta>      → Duelo PvP com escrow e timeout de 2 min
//   !preso                     → Tempo restante de prisão
//   !games                     → Menu de ajuda

import type { CommandContext } from '../contracts.js';
import type { QueryParam }     from '../../../contracts/database.js';
import { getDialogue }         from '../../../utils/dialogue.js';
import { MATERIAL_KEYS, MATERIAL_EMOJIS } from '../../../utils/modules/materials.js';
import { initGuildTables, getStealBonus, getBetMultiplier } from '../../../utils/modules/guilds.js';
import { getNetChanceBonus, applyShield, getVictimDefenseMalus } from '../../../utils/modules/effects.js';
import { randomFloat } from '../../../utils/numbers.js';

async function getPrisonTime(userId: string, ctx: CommandContext): Promise<number> {
  try {
    const row = await ctx.sql.general.queryOne<{ until: number }>(
      'SELECT until FROM prison WHERE uid=?', [userId],
    );
    if (row == null || row.until <= Date.now()) {
      if (row != null) await ctx.sql.general.execute('DELETE FROM prison WHERE uid=?', [userId]);
      return 0;
    }
    return row.until;
  } catch { return 0; }
}

async function imprison(userId: string, untilMs: number, ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    `INSERT INTO prison(uid,until) VALUES(?,?)
     ON CONFLICT(uid) DO UPDATE SET until=excluded.until`,
    [userId as QueryParam, untilMs as QueryParam],
  ).catch(() => void 0);
}

async function initPrisonTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(
    `CREATE TABLE IF NOT EXISTS prison (
       uid   TEXT    PRIMARY KEY,
       until INTEGER NOT NULL
     )`,
  ).catch(() => void 0);
}

interface Duel {
  readonly chatId:     string;
  readonly challenger: string;
  readonly challenged: string;
  readonly bet:        number;
  readonly expiresAt:  number;
}

const DUELS           = new Map<string, Duel>(); // key = `${chatId}:${challenged}`
const DUEL_TIMEOUT_MS = 2 * 60_000;

function shortJid(jid: string): string { return jid.replace(/@.*/, ''); }

function randomInt(min: number, max: number): number {
  return Math.floor(randomFloat() * (max - min + 1)) + min;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Ganhos/perdas escalonados: base percentual ± bônus por nível */
function scaledBet(coins: number, level: number, basePct: number): number {
  const base  = Math.floor(coins * basePct);
  const bonus = Math.max(2, Math.floor(level * 1.5));
  return clamp(base + randomInt(1, bonus), 2, Math.min(coins, 5_000));
}

const SLOT_REELS = ['🍒', '🍋', '🍇', '🍊', '⭐', '🔔', '💎'] as const;
type SlotSymbol = typeof SLOT_REELS[number];

const SLOT_MULT: Record<SlotSymbol, number> = {
  '🍒': 2, '🍋': 2, '🍇': 2, '🍊': 2, '⭐': 3, '🔔': 5, '💎': 10,
};

function spinSlots(): { reels: SlotSymbol[]; multiplier: number; win: boolean; nearMiss: boolean } {
  const reels = Array.from(
    { length: 3 },
    () => SLOT_REELS[randomInt(0, SLOT_REELS.length - 1)]!,
  );

  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    return { reels, multiplier: SLOT_MULT[reels[0]!], win: true, nearMiss: false };
  }
  const nearMiss = reels[0] === reels[1] || reels[1] === reels[2];
  return { reels, multiplier: 0, win: false, nearMiss };
}

const JOKENPO_BEATS: Record<string, string> = {
  pedra: 'tesoura', papel: 'pedra', tesoura: 'papel',
};
const JOKENPO_EMOJIS: Record<string, string> = {
  pedra: '✊', papel: '✋', tesoura: '✌️',
};
const JOKENPO_CHOICES = ['pedra', 'papel', 'tesoura'] as const;
type JokenpoChoice = typeof JOKENPO_CHOICES[number];

function jokenpoResult(
  player: JokenpoChoice,
): { bot: JokenpoChoice; outcome: 'win' | 'lose' | 'draw' } {
  const bot = JOKENPO_CHOICES[randomInt(0, 2)]!;
  if (bot === player)                return { bot, outcome: 'draw' };
  if (JOKENPO_BEATS[player] === bot) return { bot, outcome: 'win' };
  return { bot, outcome: 'lose' };
}

/** Verifica se leveling está ativo no grupo. */
async function isLevelingActive(ctx: CommandContext): Promise<boolean> {
  if (!ctx.message.chat.isGroup) return false;
  return Boolean((ctx.db.group as unknown as Record<string, unknown> | null)?.['leveling']);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, perms, i18n, logger } = ctx;

  await initPrisonTable(ctx);
  await initGuildTables(sql.general);

  const chatId   = message.chat.id;
  const userId   = message.sender.id;
  const cmd      = (message.command ?? 'games').toLowerCase();
  const isOwner  = perms.isOwner(userId);
  const isForced = args.includes('--force');

  if (!message.chat.isGroup && !isOwner) {
    await session.reply(message, i18n.t('command.games.group_only'));
    return;
  }

  // Guard de leveling: jogos de apostas requerem leveling ativo (ou --force)
  const isMenu  = cmd === 'games' || args.includes('--help');
  const isPreso = cmd === 'preso';
  if (!isMenu && !isPreso && !isOwner && !isForced) {
    if (!await isLevelingActive(ctx)) {
      await session.reply(message, i18n.t('command.games.leveling_disabled'));
      return;
    }
  }

  // Menu
  if (cmd === 'games' || args.includes('--help')) {
    const user = await sql.users.upsert(userId);
    await session.reply(message, i18n.t('command.games.menu', {
      coins: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Dados do usuário + verificação de prisão
  const user     = await sql.users.upsert(userId);
  const level    = Math.max(1, Math.floor(Math.sqrt(user.xp / 150)));
  // Guilda tipo 'aposta' aumenta os GANHOS (não a chance) nos jogos de
  // cassino - ver utils/modules/guilds.ts. Aplicado só ao valor ganho,
  // nunca à perda, então nunca piora o jogo pra quem não tem guilda.
  const betMult  = await getBetMultiplier(userId, sql.general);

  // !preso
  if (cmd === 'preso') {
    const until = await getPrisonTime(userId, ctx);
    if (until === 0) {
      await session.reply(message, i18n.t('command.games.prison_free'));
    } else {
      const remSec = Math.ceil((until - Date.now()) / 1_000);
      await session.reply(message, i18n.t('command.games.prison_remaining', {
        mins: String(Math.floor(remSec / 60)),
        secs: String(remSec % 60),
      }));
    }
    return;
  }

  // Verificar prisão antes de qualquer jogo
  const prisonUntil = await getPrisonTime(userId, ctx);
  if (prisonUntil > 0) {
    const remSec = Math.ceil((prisonUntil - Date.now()) / 1_000);
    await session.reply(message, i18n.t('command.games.prison_remaining', {
      mins: String(Math.floor(remSec / 60)),
      secs: String(remSec % 60),
    }));
    return;
  }

  // Roleta
  if (['roleta', 'roll', 'rolette'].includes(cmd)) {
    await session.reactWork(message, '🎰');
    await new Promise((r) => setTimeout(r, 1_500));

    const win     = randomFloat() > 0.5;
    const bet     = scaledBet(user.coins, level, 0.05);
    const gain    = Math.round(bet * betMult);
    const newCoin = Math.max(0, user.coins + (win ? gain : -bet));

    await sql.users.addCoins(userId, 'default', newCoin - user.coins);

    if (win) {
      await session.reply(message, i18n.t('command.games.roleta_click', {
        bet:     gain.toLocaleString('pt-BR'),
        balance: newCoin.toLocaleString('pt-BR'),
      }));
      await session.reactWork(message, '🏆');
    } else {
      const prisonMins = Math.max(1, Math.round(2 + level * 0.5));
      await imprison(userId, Date.now() + prisonMins * 60_000, ctx);
      await session.reply(message, i18n.t('command.games.roleta_bang', {
        bet:     bet.toLocaleString('pt-BR'),
        mins:    String(prisonMins),
        balance: newCoin.toLocaleString('pt-BR'),
      }));
      await session.reactWork(message, '💀');
    }
    return;
  }

  // Cara ou Coroa
  if (['cara', 'coroa', 'flip'].includes(cmd)) {
    const flip = randomFloat() > 0.5 ? 'cara' : 'coroa';
    // `!flip` não escolhe lado: só sorteia se ganhou (50/50).
    const win     = cmd === 'flip' ? randomFloat() > 0.5 : flip === cmd;
    const bet     = scaledBet(user.coins, level, 0.05);
    const gain    = Math.round(bet * betMult);
    const newCoin = Math.max(0, user.coins + (win ? gain : -bet));

    await session.reactWork(message, '🪙');
    await new Promise((r) => setTimeout(r, 1_000));
    await sql.users.addCoins(userId, 'default', newCoin - user.coins);

    const outcome = win
      ? i18n.t('command.games.cara_won', { bet: gain.toLocaleString('pt-BR') })
      : i18n.t('command.games.cara_lost', { bet: bet.toLocaleString('pt-BR') });

    await session.reply(message, i18n.t('command.games.cara_result', {
      flip, outcome, balance: newCoin.toLocaleString('pt-BR'),
    }));
    await session.reactWork(message, win ? '✅' : '❌');
    return;
  }

  // Jokenpô
  if (['pedra', 'papel', 'tesoura'].includes(cmd)) {
    const player = cmd as JokenpoChoice;
    const { bot, outcome } = jokenpoResult(player);
    const bet     = scaledBet(user.coins, level, 0.04);
    const gain    = Math.round(bet * betMult);
    const delta   = outcome === 'win' ? gain : outcome === 'lose' ? -bet : 0;
    const newCoin = Math.max(0, user.coins + delta);

    await session.reactWork(message, JOKENPO_EMOJIS[player]!);
    await new Promise((r) => setTimeout(r, 1_000));

    const outcomeText =
      outcome === 'win'  ? i18n.t('command.games.jokenpo_win', { bet: gain.toLocaleString('pt-BR') }) :
      outcome === 'lose' ? i18n.t('command.games.jokenpo_lose', { bet: bet.toLocaleString('pt-BR') }) :
                           i18n.t('command.games.jokenpo_draw');

    if (delta !== 0) await sql.users.addCoins(userId, 'default', newCoin - user.coins);

    await session.reply(message, i18n.t('command.games.jokenpo_vs', {
      player_emoji: JOKENPO_EMOJIS[player]!,
      player,
      bot,
      bot_emoji: JOKENPO_EMOJIS[bot]!,
      outcome:   outcomeText,
      balance:   newCoin.toLocaleString('pt-BR'),
    }));
    await session.reactWork(message, outcome === 'win' ? '🏆' : outcome === 'lose' ? '❌' : '🤝');
    return;
  }

  // Caça-níqueis
  if (['cassino', 'slot', 'spin'].includes(cmd)) {
    await session.reactWork(message, '🎰');
    await new Promise((r) => setTimeout(r, 1_500));

    const { reels, multiplier, win, nearMiss } = spinSlots();
    const baseBet = scaledBet(user.coins, level, 0.06);

    let newCoin = user.coins;
    let result  = '';

    if (win) {
      const prize = Math.floor(baseBet * multiplier * betMult);
      newCoin = user.coins + prize;
      result  = multiplier >= 10
        ? i18n.t('command.games.slot_jackpot', { amount: prize.toLocaleString('pt-BR'), mult: String(multiplier) })
        : i18n.t('command.games.slot_win',     { amount: prize.toLocaleString('pt-BR'), mult: String(multiplier) });
      await session.reactWork(message, multiplier >= 10 ? '💥' : '🏆');
    } else if (nearMiss) {
      result = i18n.t('command.games.slot_close');
    } else {
      newCoin = Math.max(0, user.coins - baseBet);
      result  = i18n.t('command.games.slot_loss', { amount: baseBet.toLocaleString('pt-BR') });
      await session.reactWork(message, '❌');
    }

    await sql.users.addCoins(userId, 'default', newCoin - user.coins);
    await session.reply(message, i18n.t('command.games.slot_header', {
      reels:   reels.join(' | '),
      result,
      balance: newCoin.toLocaleString('pt-BR'),
    }));
    return;
  }

  // Dado
  if (['dado', 'dice'].includes(cmd)) {
    await session.reactWork(message, '🎲');
    await new Promise((r) => setTimeout(r, 800));

    const roll    = randomInt(1, 6);
    const win     = roll > 3;
    const bet     = scaledBet(user.coins, level, 0.04);
    const gain    = Math.round(bet * betMult);
    const newCoin = Math.max(0, user.coins + (win ? gain : -bet));

    await sql.users.addCoins(userId, 'default', newCoin - user.coins);

    const outcome = win
      ? i18n.t('command.games.dado_won', { roll: String(roll), bet: gain.toLocaleString('pt-BR') })
      : i18n.t('command.games.dado_lost', { roll: String(roll), bet: bet.toLocaleString('pt-BR') });

    await session.reply(message, i18n.t('command.games.dado_result', {
      roll: String(roll), outcome, balance: newCoin.toLocaleString('pt-BR'),
    }));
    await session.reactWork(message, win ? '✅' : '❌');
    return;
  }

  // Chance de sucesso cresce com o nível do ladrão. Leva coins e materiais da vítima.
  if (['steal', 'roubar', 'roubos'].includes(cmd)) {
    const mentions = (message.mentions ?? []);
    const target   = mentions.find((j) => j !== userId);

    if (target == null) {
      await session.reply(message, i18n.t('command.games.steal_no_target'));
      return;
    }
    if (target === userId) {
      await session.reply(message, i18n.t('command.games.steal_no_target'));
      return;
    }

    const targetPrison = await getPrisonTime(target, ctx);
    if (targetPrison > 0) {
      await session.sendText(chatId,
        i18n.t('command.games.steal_target_jailed', { target: shortJid(target) }),
        { mentions: [target], quotedMessage: message });
      return;
    }

    await session.reactWork(message, '🦹');
    await new Promise((r) => setTimeout(r, 1_200));

    // Chance de sucesso: base fixa mais nível, limitada a 65% sem bônus de guilda e 80% no total.
    const thief       = await ctx.sql.leveling.upsert(userId, 'global').catch(() => null);
    const level       = thief?.level ?? 1;
    const guildBonus  = await getStealBonus(userId, ctx.sql.general);
    const effectBonus = await getNetChanceBonus(userId, 'default', ctx.sql.general);
    const defenseMalus = await getVictimDefenseMalus(target, 'default', ctx.sql.general);
    const baseChance  = Math.min(10 + level * 0.6 + randomInt(-3, 3), 65);
    const stealChance = Math.max(2, Math.min(baseChance + guildBonus + effectBonus + defenseMalus, 90));
    const roll        = randomFloat() * 100;

    const targetRow   = await ctx.sql.users.findById(target, 'default').catch(() => null);
    const targetCoins = targetRow?.coins ?? 0;
    const targetMats  = await ctx.sql.leveling.upsert(target, 'global').catch(() => null);
    const stealPool: ReadonlyArray<'coins' | typeof MATERIAL_KEYS[number]> = [
      ...(targetCoins > 0 ? (['coins'] as const) : []),
      ...MATERIAL_KEYS.filter((k) => (targetMats?.[k] ?? 0) > 0),
    ];

    if (roll <= stealChance) {
      // Sucesso
      if (stealPool.length === 0) {
        await session.sendText(chatId,
          i18n.t('command.games.steal_no_material', { target: shortJid(target), mat: 'nada' }),
          { mentions: [target], quotedMessage: message });
        return;
      }

      const resource = stealPool[randomInt(0, stealPool.length - 1)]!;
      let stolen: number;
      let icon: string;

      if (resource === 'coins') {
        stolen = randomFloat() <= 0.01 ? targetCoins : Math.max(1, randomInt(1, targetCoins));
        icon   = '💰';
        await ctx.sql.users.addCoins(target, 'default', -(stolen));
        await ctx.sql.users.upsert(userId, 'default');
        await ctx.sql.users.addCoins(userId, 'default', stolen);
      } else {
        const available = targetMats![resource];
        stolen = randomFloat() <= 0.01 ? available : Math.max(1, randomInt(1, available));
        icon   = MATERIAL_EMOJIS[resource];
        await ctx.sql.general.execute(
          `UPDATE leveling SET ${resource}=MAX(0,${resource}-?) WHERE user_id=? AND group_id='global' AND server='default'`,
          [stolen as QueryParam, target as QueryParam],
        ).catch(() => void 0);
        await ctx.sql.general.execute(
          `UPDATE leveling SET ${resource}=${resource}+? WHERE user_id=? AND group_id='global' AND server='default'`,
          [stolen as QueryParam, userId as QueryParam],
        ).catch(() => void 0);
      }

      const winMsg = await getDialogue(ctx.sql, i18n, 'games', 'winsteal', 'command.games.steal_success', {
        qty: String(stolen), icon, item: icon, mat: resource === 'coins' ? 'coins' : resource,
        target: shortJid(target), amount: String(stolen), chance: stealChance.toFixed(1),
      });
      await session.sendText(chatId, i18n.t('command.games.steal_chance_note', {
        win_msg: winMsg, chance: stealChance.toFixed(1),
        guild_note: guildBonus > 0 ? i18n.t('command.games.guild_bonus_note', { bonus: guildBonus }) : '',
      }), { mentions: [target, userId], quotedMessage: message });
      await session.reactWork(message, '💰');
    } else {
      // Pego! Paga suborno à vítima, ou vai pra cadeia se não tiver nada
      const thiefRow   = await ctx.sql.users.findById(userId, 'default').catch(() => null);
      const thiefCoins = thiefRow?.coins ?? 0;
      const thiefMats  = await ctx.sql.leveling.upsert(userId, 'global').catch(() => null);
      const payPool: ReadonlyArray<'coins' | typeof MATERIAL_KEYS[number]> = [
        ...(thiefCoins > 0 ? (['coins'] as const) : []),
        ...MATERIAL_KEYS.filter((k) => (thiefMats?.[k] ?? 0) > 0),
      ];

      if (payPool.length === 0) {
        const prisonMins = 5;
        await imprison(userId, Date.now() + prisonMins * 60_000, ctx);
        const lostMsg = await getDialogue(ctx.sql, i18n, 'games', 'loststeal_jail', 'command.games.steal_caught', {
          target: shortJid(target), mins: String(prisonMins), qty: '0', item: '🚔',
        });
        await session.sendText(chatId, lostMsg, { mentions: [target, userId], quotedMessage: message });
        await session.reactWork(message, '🚔');
        return;
      }

      // O item Segunda Chance é consumido automaticamente e reduz o suborno pela metade.
      const hadSecondChance = await ctx.sql.shop.removeFromInventory(userId, 'segunda_chance', 1).catch(() => false);

      const payRes = payPool[randomInt(0, payPool.length - 1)]!;
      let payQty: number;
      let payIcon: string;

      if (payRes === 'coins') {
        payQty  = randomFloat() <= 0.01 ? thiefCoins : Math.max(1, randomInt(1, thiefCoins));
        payQty  = Math.max(1, await applyShield(userId, 'default', payQty, ctx.sql.general));
        if (hadSecondChance) payQty = Math.max(1, Math.round(payQty / 2));
        payIcon = '💰';
        await ctx.sql.users.addCoins(userId, 'default', -(payQty));
        await ctx.sql.users.upsert(target, 'default');
        await ctx.sql.users.addCoins(target, 'default', payQty);
      } else {
        const payAvail = thiefMats![payRes];
        payQty  = randomFloat() <= 0.01 ? payAvail : Math.max(1, randomInt(1, payAvail));
        payQty  = Math.max(1, await applyShield(userId, 'default', payQty, ctx.sql.general));
        if (hadSecondChance) payQty = Math.max(1, Math.round(payQty / 2));
        payIcon = MATERIAL_EMOJIS[payRes];
        await ctx.sql.general.execute(
          `UPDATE leveling SET ${payRes}=MAX(0,${payRes}-?) WHERE user_id=? AND group_id='global' AND server='default'`,
          [payQty as QueryParam, userId as QueryParam],
        ).catch(() => void 0);
        await ctx.sql.general.execute(
          `UPDATE leveling SET ${payRes}=${payRes}+? WHERE user_id=? AND group_id='global' AND server='default'`,
          [payQty as QueryParam, target as QueryParam],
        ).catch(() => void 0);
      }

      const lostMsg = await getDialogue(ctx.sql, i18n, 'games', 'loststeal', 'command.games.steal_caught_bribe', {
        target: shortJid(target), qty: String(payQty), item: payIcon, mat: payRes === 'coins' ? 'coins' : payRes,
      });
      await session.sendText(chatId, i18n.t('command.games.steal_caught_chance_note', {
        lost_msg: lostMsg, chance: stealChance.toFixed(1),
      }) + (hadSecondChance ? `\n\n${i18n.t('command.games.second_chance_used')}` : ''),
        { mentions: [target, userId], quotedMessage: message });
      await session.reactWork(message, '👮');
    }
    return;
  }

  // Duelo PvP
  if (cmd === 'duelo') {
    const sub2       = (args[0] ?? '').toLowerCase();
    const duelKey    = `${chatId}:${userId}`; // chave = "desafio pendente CONTRA este usuário neste chat"
    const myPending  = DUELS.get(duelKey);

    // Aceitar (automático): !duelo aceitar | !duelo aceitar @challenger | !duelo (bare, com desafio pendente)
    const isAcceptWord = ['aceitar', 'aceito', 'accept', 'sim', 'ok'].includes(sub2);
    const isBareAccept = sub2 === '' && myPending != null; // !duelo sozinho já aceita se houver desafio pendente
    if ((isAcceptWord || isBareAccept) && myPending != null) {
      DUELS.delete(duelKey);

      if (Date.now() > myPending.expiresAt) {
        await session.reply(message, i18n.t('command.games.duelo_expired'));
        return;
      }

      const challenger = myPending.challenger;
      const challengerUser = await sql.users.upsert(challenger);
      if (challengerUser.coins < myPending.bet) {
        await session.sendText(chatId,
          i18n.t('command.games.duelo_challenged_no_coins', { target: shortJid(challenger) }),
          { mentions: [challenger] });
        return;
      }
      if (user.coins < myPending.bet) {
        await session.reply(message, i18n.t('command.games.duelo_no_coins', {
          bet: myPending.bet.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
        }));
        return;
      }

      await session.reactWork(message, '⚔️');
      await new Promise((r) => setTimeout(r, 2_000));

      // 50/50 na base, mas sorte/maldição de cada lado inclinam a moeda -
      // cada ponto percentual líquido de efeito desloca ~0.5pp de chance real.
      const [challengerBonus, acceptorBonus] = await Promise.all([
        getNetChanceBonus(challenger, 'default', ctx.sql.general),
        getNetChanceBonus(userId, 'default', ctx.sql.general),
      ]);
      const challengerOdds = Math.min(0.85, Math.max(0.15, 0.5 + (challengerBonus - acceptorBonus) / 200));
      const challengerWins = randomFloat() < challengerOdds;
      const winner = challengerWins ? challenger : userId;
      const loser  = challengerWins ? userId : challenger;

      await sql.users.upsert(winner);
      await sql.users.upsert(loser);
      await sql.users.addCoins(winner, 'default', myPending.bet);
      await sql.users.addCoins(loser, 'default', -(myPending.bet));

      await session.sendText(chatId, i18n.t('command.games.duelo_result', {
        winner: shortJid(winner), loser: shortJid(loser), bet: myPending.bet.toLocaleString('pt-BR'),
      }), { mentions: [winner, loser], quotedMessage: message });
      await session.reactWork(message, '🏆');
      return;
    }

    // Recusar: !duelo recusar
    if (['recusar', 'cancelar', 'decline', 'nao', 'não'].includes(sub2) && myPending != null) {
      DUELS.delete(duelKey);
      await session.sendText(chatId,
        i18n.t('command.games.duel_declined', { user: shortJid(userId), challenger: shortJid(myPending.challenger) }),
        { mentions: [userId, myPending.challenger], quotedMessage: message });
      return;
    }

    // Criar novo desafio: !duelo @user [aposta]
    const mentions   = (message.mentions ?? []);
    const challenged = mentions.find((j) => j !== userId);
    const betArg     = args.find((a) => /^\d+$/.test(a));
    const bet        = betArg != null ? Math.max(10, parseInt(betArg, 10)) : 100;

    if (challenged == null) {
      // Nenhuma menção e nenhum desafio pendente contra o remetente
      await session.reply(message, i18n.t('command.games.duelo_no_target'));
      return;
    }

    if (challenged === userId) {
      await session.reply(message, i18n.t('command.games.duelo_no_target'));
      return;
    }

    if (user.coins < bet) {
      await session.reply(message, i18n.t('command.games.duelo_no_coins', {
        bet:     bet.toLocaleString('pt-BR'),
        balance: user.coins.toLocaleString('pt-BR'),
      }));
      return;
    }

    const targetKey = `${chatId}:${challenged}`;
    if (DUELS.has(targetKey)) {
      await session.reply(message, i18n.t('command.games.duelo_already_pending', { target: shortJid(challenged) }));
      return;
    }

    DUELS.set(targetKey, {
      chatId, challenger: userId, challenged, bet, expiresAt: Date.now() + DUEL_TIMEOUT_MS,
    });
    setTimeout(() => DUELS.delete(targetKey), DUEL_TIMEOUT_MS);

    await session.sendText(chatId, i18n.t('command.games.duelo_challenged', {
      challenger:      shortJid(userId),
      challenged:      shortJid(challenged),
      challenger_short: shortJid(userId),
      bet:             bet.toLocaleString('pt-BR'),
    }), { mentions: [userId, challenged], quotedMessage: message });
    return;
  }

  // Fallback
  await session.reply(message, i18n.t('command.games.menu', {
    coins: user.coins.toLocaleString('pt-BR'),
  }));
  logger.warn('games: subcomando desconhecido', { cmd });
}

export const meta = {
  name:          'games',
  aliases:       ['games', 'jogos', 'casino', 'cassino', 'flip', 'roleta',
                  'slot', 'spin', 'cara', 'coroa', 'steal', 'roubar', 'duelo', 'preso'],
  description:   'Casino completo: roleta, caça-níqueis, jokenpô, dados, roubo e duelos PvP.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!games | !roleta | !cara | !cassino | !dado | !steal @user | !duelo @user <bet> | !duelo aceitar | !duelo recusar',
  category:      'fun',
} as const;

export default { handler, meta };
export { handler };
