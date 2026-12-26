// Bichinhos de estimação: adote, cuide e batalhe com pets de outros membros do grupo.
//
// Subcomandos:
//   !pet                          → seu pet (status)
//   !pet @user                    → pet de outra pessoa (status, sem ações)
//   !pet adotar <nome> <especie>  → adota um pet novo
//   !pet alimentar                → alimenta (restaura fome)
//   !pet brincar                  → brinca (restaura felicidade + XP)
//   !pet batalhar @user           → batalha PvP entre pets
//   !pet renomear <novo nome>     → renomeia o pet
//   !pet abandonar                → libera o pet atual (permite adotar outro)
//   !pet especies                 → lista espécies disponíveis pra adoção
//   !pet --help                   → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import { shortJid } from '../../../utils/jid.js';
import { resolveTarget } from '../../../utils/target.js';
import { checkPvpCooldown, markPvpUsed, formatRemaining } from '../../../utils/modules/pvp.js';
import {
  SPECIES, getSpecies, type PetRecord,
  xpForLevel, applyDecay, getMood, computeBattlePower, addXpAndLevel, buildXpBar, formatCooldown,
  FEED_COST, FEED_HUNGER_RESTORE, FEED_COOLDOWN_SEC, FEED_XP_GAIN,
  PLAY_HAPPINESS_RESTORE, PLAY_COOLDOWN_SEC, PLAY_XP_GAIN,
  RENAME_COST, NAME_MAX_LEN,
  BATTLE_XP_WIN, BATTLE_XP_LOSS, BATTLE_COINS_STAKE,
} from '../../../utils/modules/pets.js';
import { reportMissionProgress } from '../../../utils/modules/missions.js';
import { reportSeasonScore } from '../../../utils/modules/season.js';
import { getCooldownReduction } from '../../../utils/modules/effects.js';
import { maybeProduceFertilizer } from '../../../utils/modules/fertilizer.js';
import { unlockAchievement, type AchievementKey } from '../../../utils/modules/achievements.js';

const SERVER = 'default';

async function getPet(ctx: CommandContext, userId: string): Promise<PetRecord | undefined> {
  return ctx.sql.extras.queryOne<PetRecord>(
    `SELECT * FROM pets WHERE user_id = ? AND server = ?`, [userId, SERVER],
  );
}

/** Lê o pet e já resolve o decaimento de fome/felicidade em memória (não persiste sozinho). */
async function getDecayedPet(ctx: CommandContext, userId: string): Promise<PetRecord | undefined> {
  const pet = await getPet(ctx, userId);
  if (pet == null) return undefined;
  const now   = Math.floor(Date.now() / 1_000);
  const decay = applyDecay(pet, now);
  return { ...pet, hunger: decay.hunger, happiness: decay.happiness, last_decay_at: now };
}

async function persistDecay(ctx: CommandContext, pet: PetRecord): Promise<void> {
  await ctx.sql.extras.execute(
    `UPDATE pets SET hunger = ?, happiness = ?, last_decay_at = ? WHERE user_id = ? AND server = ?`,
    [pet.hunger, pet.happiness, pet.last_decay_at, pet.user_id, pet.server],
  );
}

/** Tenta desbloquear uma conquista e, se for a primeira vez, credita a recompensa e avisa no chat. */
async function tryUnlockAndAnnounce(ctx: CommandContext, userId: string, key: AchievementKey, chatId: string): Promise<void> {
  const { sql, session, i18n } = ctx;
  const def = await unlockAchievement(userId, SERVER, key, sql.general).catch(() => null);
  if (def == null) return;

  if (def.rewardCoins > 0) {
    const user = await sql.users.upsert(userId).catch(() => null);
    if (user != null) await sql.users.addCoins(userId, SERVER, def.rewardCoins).catch(() => void 0);
  }

  await session.sendText(chatId, i18n.t('command.pets.achievement_unlocked', {
    caster: shortJid(userId), emoji: def.emoji, label: def.label, desc: def.desc,
    reward: def.rewardCoins > 0 ? i18n.t('command.pets.achievement_reward', { reward: def.rewardCoins.toLocaleString('pt-BR') }) : '',
  }), { mentions: [userId] }).catch(() => void 0);
}

function renderCard(pet: PetRecord, ownerLabel: string): string {
  const species  = getSpecies(pet.species);
  const required = xpForLevel(pet.level);
  const mood     = getMood(pet.hunger, pet.happiness);
  const bar      = buildXpBar(pet.xp, required);

  return [
    `${species?.emoji ?? '🐾'} *${pet.name}* — ${ownerLabel}`,
    `${species?.name ?? pet.species} (${species?.rarity ?? '?'})`,
    ``,
    `📊 Nível *${pet.level}* — XP ${pet.xp}/${required}`,
    `  ${bar}`,
    ``,
    `🍖 Fome: ${pet.hunger}/100`,
    `💖 Felicidade: ${pet.happiness}/100`,
    `${mood.emoji} Humor: ${mood.label}`,
    ``,
    `⚔️ Vitórias: ${pet.wins} | Derrotas: ${pet.losses}`,
  ].join('\n');
}

async function handleStatus(ctx: CommandContext, userId: string, isSelf: boolean): Promise<void> {
  const { session, message, i18n } = ctx;
  const pet = await getDecayedPet(ctx, userId);

  if (pet == null) {
    await session.reply(message, isSelf ? i18n.t('command.pets.no_pet_self') : i18n.t('command.pets.no_pet_other', { target: shortJid(userId) }));
    return;
  }
  await persistDecay(ctx, pet);

  const ownerLabel = isSelf ? i18n.t('command.pets.owner_self') : i18n.t('command.pets.owner_other', { target: shortJid(userId) });
  await session.sendText(message.chat.id, renderCard(pet, ownerLabel), {
    mentions: isSelf ? [] : [userId], quotedMessage: message,
  });
}

async function handleAdopt(ctx: CommandContext, userId: string, name: string, speciesId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const chatId = message.chat.id;

  const existing = await getPet(ctx, userId);
  if (existing != null) {
    await session.reply(message, i18n.t('command.pets.already_have', { name: existing.name }));
    return;
  }

  const species = getSpecies(speciesId);
  if (species == null) {
    await session.reply(message, i18n.t('command.pets.invalid_species', {
      list: SPECIES.map((s) => s.id).join(', '),
    }));
    return;
  }

  const cleanName = name.replace(/[\n\r`*_~]/g, '').trim();
  if (cleanName === '' || cleanName.length > NAME_MAX_LEN) {
    await session.reply(message, i18n.t('command.pets.invalid_name', { max: NAME_MAX_LEN }));
    return;
  }

  const user = await sql.users.upsert(userId);
  if (user.coins < species.price) {
    await session.reply(message, i18n.t('command.pets.not_enough_coins', {
      cost: species.price.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  const now = Math.floor(Date.now() / 1_000);
  await sql.users.addCoins(userId, SERVER, -(species.price));
  await sql.extras.execute(
    `INSERT INTO pets (user_id, server, name, species, level, xp, hunger, happiness, wins, losses,
                        last_fed_at, last_played_at, last_decay_at, created_at)
     VALUES (?, ?, ?, ?, 1, 0, 100, 100, 0, 0, 0, 0, ?, ?)`,
    [userId, SERVER, cleanName, species.id, now, now],
  );

  await session.sendText(chatId, i18n.t('command.pets.adopted', {
    caster: shortJid(userId), emoji: species.emoji, name: cleanName, species: species.name,
    cost: species.price.toLocaleString('pt-BR'),
  }), { mentions: [userId], quotedMessage: message });

  await tryUnlockAndAnnounce(ctx, userId, 'first_pet_adopt', chatId);
}

async function handleFeed(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const pet = await getDecayedPet(ctx, userId);
  if (pet == null) { await session.reply(message, i18n.t('command.pets.no_pet_self')); return; }

  const now     = Math.floor(Date.now() / 1_000);
  const elapsed = now - pet.last_fed_at;
  const feedReduction = await getCooldownReduction(userId, SERVER, sql.general);
  const effectiveFeedCd = Math.round(FEED_COOLDOWN_SEC * (1 - feedReduction));
  if (elapsed < effectiveFeedCd) {
    await session.reply(message, i18n.t('command.pets.feed_cooldown', {
      remaining: formatCooldown(effectiveFeedCd - elapsed),
    }));
    return;
  }
  if (pet.hunger >= 95) {
    await session.reply(message, i18n.t('command.pets.feed_full'));
    return;
  }

  const user = await sql.users.upsert(userId);
  if (user.coins < FEED_COST) {
    await session.reply(message, i18n.t('command.pets.not_enough_coins', {
      cost: FEED_COST.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  const newHunger = Math.min(100, pet.hunger + FEED_HUNGER_RESTORE);
  const leveled    = addXpAndLevel(pet, FEED_XP_GAIN);

  await sql.users.addCoins(userId, SERVER, -(FEED_COST));
  await sql.extras.execute(
    `UPDATE pets SET hunger = ?, happiness = ?, xp = ?, level = ?, last_fed_at = ?, last_decay_at = ?
     WHERE user_id = ? AND server = ?`,
    [newHunger, pet.happiness, leveled.xp, leveled.level, now, now, userId, SERVER],
  );

  // Bônus: alimentar tem chance de gerar adubo (as "necessidades" do pet),
  // usável de graça em !fazenda adubar - ponte entre os dois minigames.
  const fertilizerGained = await maybeProduceFertilizer(userId, SERVER, sql.extras).catch(() => 0);

  await session.reply(message, i18n.t('command.pets.fed', {
    name: pet.name, hunger: newHunger,
    levelup: leveled.levelsGained > 0 ? i18n.t('command.pets.level_up', { level: leveled.level }) : '',
    fertilizer: fertilizerGained > 0 ? i18n.t('command.pets.fed_fertilizer', { amount: fertilizerGained }) : '',
  }));

  if (leveled.level >= 10) await tryUnlockAndAnnounce(ctx, userId, 'pet_level_10', message.chat.id);
}

async function handlePlay(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const pet = await getDecayedPet(ctx, userId);
  if (pet == null) { await session.reply(message, i18n.t('command.pets.no_pet_self')); return; }

  const now     = Math.floor(Date.now() / 1_000);
  const elapsed = now - pet.last_played_at;
  const playReduction = await getCooldownReduction(userId, SERVER, sql.general);
  const effectivePlayCd = Math.round(PLAY_COOLDOWN_SEC * (1 - playReduction));
  if (elapsed < effectivePlayCd) {
    await session.reply(message, i18n.t('command.pets.play_cooldown', {
      remaining: formatCooldown(effectivePlayCd - elapsed),
    }));
    return;
  }

  const newHappiness = Math.min(100, pet.happiness + PLAY_HAPPINESS_RESTORE);
  const leveled       = addXpAndLevel(pet, PLAY_XP_GAIN);

  await ctx.sql.extras.execute(
    `UPDATE pets SET happiness = ?, hunger = ?, xp = ?, level = ?, last_played_at = ?, last_decay_at = ?
     WHERE user_id = ? AND server = ?`,
    [newHappiness, pet.hunger, leveled.xp, leveled.level, now, now, userId, SERVER],
  );

  await session.reply(message, i18n.t('command.pets.played', {
    name: pet.name, happiness: newHappiness,
    levelup: leveled.levelsGained > 0 ? i18n.t('command.pets.level_up', { level: leveled.level }) : '',
  }));

  if (leveled.level >= 10) await tryUnlockAndAnnounce(ctx, userId, 'pet_level_10', message.chat.id);
}

async function handleRename(ctx: CommandContext, userId: string, newName: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const pet = await getPet(ctx, userId);
  if (pet == null) { await session.reply(message, i18n.t('command.pets.no_pet_self')); return; }

  const clean = newName.replace(/[\n\r`*_~]/g, '').trim();
  if (clean === '' || clean.length > NAME_MAX_LEN) {
    await session.reply(message, i18n.t('command.pets.invalid_name', { max: NAME_MAX_LEN }));
    return;
  }

  const user = await sql.users.upsert(userId);
  if (user.coins < RENAME_COST) {
    await session.reply(message, i18n.t('command.pets.not_enough_coins', {
      cost: RENAME_COST.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, SERVER, -(RENAME_COST));
  await sql.extras.execute(`UPDATE pets SET name = ? WHERE user_id = ? AND server = ?`, [clean, userId, SERVER]);

  await session.reply(message, i18n.t('command.pets.renamed', { old: pet.name, new: clean }));
}

async function handleRelease(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, i18n } = ctx;
  const pet = await getPet(ctx, userId);
  if (pet == null) { await session.reply(message, i18n.t('command.pets.no_pet_self')); return; }

  await ctx.sql.extras.execute(`DELETE FROM pets WHERE user_id = ? AND server = ?`, [userId, SERVER]);
  await session.reply(message, i18n.t('command.pets.released', { name: pet.name }));
}

async function handleSpeciesList(ctx: CommandContext): Promise<void> {
  const { session, message, i18n } = ctx;
  const lines = SPECIES.map((s) =>
    `${s.emoji} *${s.name}* (\`${s.id}\`) — ${s.rarity} — poder ${s.basePower} — 💰 ${s.price.toLocaleString('pt-BR')}`
  );
  await session.reply(message, i18n.t('command.pets.species_list', { list: lines.join('\n') }));
}

async function handleBattle(ctx: CommandContext, userId: string, target: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const chatId = message.chat.id;

  if (target === userId) { await session.reply(message, i18n.t('command.pets.battle_no_target')); return; }

  const [myPet, theirPet] = await Promise.all([getDecayedPet(ctx, userId), getDecayedPet(ctx, target)]);
  if (myPet == null)    { await session.reply(message, i18n.t('command.pets.no_pet_self')); return; }
  if (theirPet == null) { await session.reply(message, i18n.t('command.pets.no_pet_other', { target: shortJid(target) })); return; }

  const cd = await checkPvpCooldown(userId, target, 'pet_battle', sql.general).catch(() => ({ allowed: true as const }));
  if (!cd.allowed) {
    await session.reply(message, i18n.t('command.pets.battle_cooldown', {
      target: shortJid(target), remaining: formatRemaining(cd.remainingSec),
    }));
    return;
  }

  await persistDecay(ctx, myPet);
  await persistDecay(ctx, theirPet);

  const mySpecies    = getSpecies(myPet.species)!;
  const theirSpecies  = getSpecies(theirPet.species)!;
  const myPower       = computeBattlePower(myPet, mySpecies);
  const theirPower     = computeBattlePower(theirPet, theirSpecies);
  const iWon           = myPower >= theirPower;

  const winner  = iWon ? myPet : theirPet;
  const loser   = iWon ? theirPet : myPet;
  const winnerId = iWon ? userId : target;
  const loserId  = iWon ? target : userId;

  const winnerLevelUp = addXpAndLevel(winner, BATTLE_XP_WIN);
  const loserLevelUp  = addXpAndLevel(loser,  BATTLE_XP_LOSS);

  await sql.extras.execute(
    `UPDATE pets SET xp = ?, level = ?, wins = wins + 1 WHERE user_id = ? AND server = ?`,
    [winnerLevelUp.xp, winnerLevelUp.level, winnerId, SERVER],
  );
  await sql.extras.execute(
    `UPDATE pets SET xp = ?, level = ?, losses = losses + 1 WHERE user_id = ? AND server = ?`,
    [loserLevelUp.xp, loserLevelUp.level, loserId, SERVER],
  );

  // Aposta simbólica: perdedor paga uma taxa fixa ao vencedor (nunca fica negativo).
  const loserUser = await sql.users.upsert(loserId);
  const stake      = Math.min(BATTLE_COINS_STAKE, loserUser.coins);
  if (stake > 0) {
    await sql.users.addCoins(loserId, SERVER, -(stake));
    await sql.users.upsert(winnerId);
    await sql.users.addCoins(winnerId, SERVER, stake);
  }

  await markPvpUsed(userId, target, 'pet_battle', sql.general);
  await reportMissionProgress(winnerId, SERVER, 'pet_battle_win', 1, sql.general);
  await reportSeasonScore(winnerId, SERVER, stake, sql.general);

  await session.sendText(chatId, i18n.t('command.pets.battle_result', {
    p1: shortJid(userId), p1_pet: myPet.name, p1_power: myPower.toFixed(1),
    p2: shortJid(target), p2_pet: theirPet.name, p2_power: theirPower.toFixed(1),
    winner: shortJid(winnerId), winner_pet: winner.name, stake: stake.toLocaleString('pt-BR'),
  }), { mentions: [userId, target], quotedMessage: message });

  await tryUnlockAndAnnounce(ctx, winnerId, 'first_pet_battle_win', chatId);
  if (winnerLevelUp.level >= 10) await tryUnlockAndAnnounce(ctx, winnerId, 'pet_level_10', chatId);
  if (loserLevelUp.level >= 10)  await tryUnlockAndAnnounce(ctx, loserId, 'pet_level_10', chatId);
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (['adotar', 'adopt'].includes(sub)) {
    const name    = args[1] ?? '';
    const species = args[2] ?? '';
    await handleAdopt(ctx, userId, name, species);
    return;
  }
  if (['alimentar', 'feed', 'comida'].includes(sub)) { await handleFeed(ctx, userId); return; }
  if (['brincar', 'play', 'treinar'].includes(sub))  { await handlePlay(ctx, userId); return; }
  if (['renomear', 'rename'].includes(sub)) {
    await handleRename(ctx, userId, args.slice(1).join(' '));
    return;
  }
  if (['abandonar', 'release', 'liberar'].includes(sub)) { await handleRelease(ctx, userId); return; }
  if (['especies', 'species', 'racas'].includes(sub))    { await handleSpeciesList(ctx); return; }

  if (['batalhar', 'battle', 'lutar'].includes(sub)) {
    const target = (message.mentions ?? []).find((j) => j !== userId);
    if (target == null) { await session.reply(message, i18n.t('command.pets.battle_no_target')); return; }
    await handleBattle(ctx, userId, target);
    return;
  }

  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.pets.help'));
    return;
  }

  // Sem subcomando (ou @mention direta): mostra status.
  const targetInfo = resolveTarget(ctx);
  await handleStatus(ctx, targetInfo.jid, targetInfo.isSelf);
}

export const meta = {
  name:          'pets',
  aliases:       ['pet', 'pets', 'bichinho', 'bicho'],
  description:   'Adote, cuide e batalhe com bichinhos de estimação.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!pet | adotar <nome> <especie> | alimentar | brincar | batalhar @user | renomear <nome> | abandonar | especies',
};

export const module: CommandModule = { handler, meta };
export default module;
