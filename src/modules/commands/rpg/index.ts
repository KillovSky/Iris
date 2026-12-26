// RPG de combate por turnos.
//
// Subcomandos:
//   !rpg                       → seu personagem (ou ajuda pra criar um)
//   !rpg criar <raça> <classe> <gênero>
//   !rpg perfil [@user]
//   !rpg racas | classes       → listas pra character creation
//   !rpg lutar [inimigo]       → combate PvE contra um inimigo aleatório/escolhido
//   !rpg pvp @user             → PvPlayer
//   !rpg pvpet [@user]         → seu personagem contra seu (ou de alguém) pet do !pet
//   !rpg pviris                → PvIris - chefão especial contra a própria Íris
//   !rpg loja                  → espadas disponíveis
//   !rpg comprar <espada>
//   !rpg equipar <espada>

import type { CommandModule, CommandContext } from '../contracts.js';
import type { QueryParam }     from '../../../contracts/database.js';
import { formatMention }       from '../../../utils/jid.js';
import { resolveTarget }       from '../../../utils/target.js';
import {
  getSpecies as getPetSpecies, applyDecay as applyPetDecay,
  computeBattlePower as computePetPower, type PetRecord,
} from '../../../utils/modules/pets.js';

const SERVER = 'default';

type StatKey = 'str' | 'vit' | 'dex' | 'int' | 'per' | 'car';
const STAT_KEYS: readonly StatKey[] = ['str', 'vit', 'dex', 'int', 'per', 'car'];
const STAT_LABEL: Record<StatKey, string> = {
  str: 'Força', vit: 'Vitalidade', dex: 'Destreza', int: 'Inteligência', per: 'Percepção', car: 'Carisma',
};

const RACES   = ['humano', 'elfo', 'gnomo', 'orc', 'anao', 'demonio', 'alien', 'goblin', 'reptil'] as const;
const CLASSES = ['templario', 'monge', 'guerreiro', 'feiticeiro', 'ladrao', 'clerigo', 'arqueiro', 'bardo'] as const;
const GENDERS = ['mulher', 'homem', 'outro'] as const;

const CLASS_EMOJI: Record<string, string> = {
  templario: '🛡️', monge: '🥋', guerreiro: '⚔️', feiticeiro: '🔮',
  ladrao: '🗡️', clerigo: '✨', arqueiro: '🏹', bardo: '🎵',
};

const BASE_STATS: Record<StatKey, number> = { str: 10, vit: 150, dex: 10, int: 10, per: 10, car: 10 };

/** Bônus de atributo por classe. */
const CLASS_EFFECTS: Record<string, Record<StatKey, number>> = {
  templario:  { str: 10, vit: 15, dex: 2,  int: 1,  per: 1,  car: 1  },
  monge:      { str: 10, vit: 10, dex: 5,  int: 2,  per: 2,  car: 1  },
  feiticeiro: { str: 5,  vit: 2,  dex: 5,  int: 15, per: 2,  car: 1  },
  guerreiro:  { str: 20, vit: 5,  dex: 2,  int: 1,  per: 1,  car: 1  },
  ladrao:     { str: 10, vit: 2,  dex: 15, int: 1,  per: 1,  car: 1  },
  clerigo:    { str: 2,  vit: 10, dex: 3,  int: 10, per: 2,  car: 3  },
  arqueiro:   { str: 10, vit: 2,  dex: 5,  int: 2,  per: 10, car: 1  },
  bardo:      { str: 10, vit: 3,  dex: 3,  int: 2,  per: 2,  car: 10 },
};

/** Ganho por nível. */
const LEVELUP_PERSON  = { all: 10, vit: 50 };
const LEVELUP_ENEMY   = { all: 12, vit: 60 };

interface EnemyDef { readonly emoji: string; readonly name: string; readonly vit: number; readonly str: number; readonly xp: number; readonly coins: number; }

/** Inimigos genéricos de fantasia. */
const ENEMIES: readonly EnemyDef[] = [
  { emoji: '🕷️', name: 'Aranha Gigante',      vit: 200, str: 25, xp: 30,  coins: 40  },
  { emoji: '🧟', name: 'Morto-Vivo Errante',   vit: 150, str: 15, xp: 20,  coins: 25  },
  { emoji: '💀', name: 'Esqueleto Guerreiro',  vit: 180, str: 30, xp: 32,  coins: 45  },
  { emoji: '👻', name: 'Espectro Vingativo',   vit: 180, str: 25, xp: 28,  coins: 40  },
  { emoji: '🐺', name: 'Lobo Sombrio',         vit: 160, str: 28, xp: 26,  coins: 35  },
  { emoji: '🧙', name: 'Feiticeiro Renegado',  vit: 200, str: 25, xp: 34,  coins: 50  },
  { emoji: '🐻', name: 'Urso Feral',           vit: 150, str: 35, xp: 30,  coins: 40  },
  { emoji: '👹', name: 'Ogro da Caverna',      vit: 300, str: 50, xp: 55,  coins: 90  },
  { emoji: '🗿', name: 'Golem de Pedra',       vit: 350, str: 40, xp: 60,  coins: 100 },
  { emoji: '🏹', name: 'Bandido de Estrada',   vit: 140, str: 20, xp: 18,  coins: 30  },
  { emoji: '🐍', name: 'Serpente Venenosa',    vit: 130, str: 22, xp: 20,  coins: 28  },
  { emoji: '🦇', name: 'Morcego Gigante',      vit: 110, str: 18, xp: 14,  coins: 20  },
  { emoji: '🧌', name: 'Troll das Montanhas',  vit: 400, str: 55, xp: 70,  coins: 120 },
  { emoji: '🐉', name: 'Dragão Jovem',         vit: 600, str: 80, xp: 150, coins: 300 },
];

interface WeaponDef {
  readonly id: string; readonly name: string; readonly emoji: string;
  readonly power: number; readonly price: number; readonly rarity: 'normal' | 'rara';
  readonly desc: string;
}

/** Espadas à venda. */
const SWORDS: readonly WeaponDef[] = [
  { id: 'pedra',    name: 'Espada de Pedra',    emoji: '🗡️', power: 3,  price: 100,  rarity: 'normal', desc: 'Frágil, mas é um começo.' },
  { id: 'ferro',    name: 'Espada de Ferro',    emoji: '⚔️', power: 4,  price: 250,  rarity: 'normal', desc: 'Confiável e balanceada.' },
  { id: 'aco',      name: 'Espada de Aço',      emoji: '🔪', power: 5,  price: 500,  rarity: 'normal', desc: 'Corte afiado, boa durabilidade.' },
  { id: 'chama',    name: 'Espada Flamejante',  emoji: '🔥', power: 9,  price: 1_500, rarity: 'rara',  desc: 'A lâmina arde com fogo eterno.' },
  { id: 'lua',      name: 'Espada da Lua',      emoji: '🌙', power: 10, price: 2_000, rarity: 'rara',  desc: 'Reluz sob o luar, corta como sombra.' },
  { id: 'sangue',   name: 'Espada Sangrenta',   emoji: '🩸', power: 11, price: 2_500, rarity: 'rara',  desc: 'Fere de um jeito que a magia mal cura.' },
  { id: 'excalibur',name: 'Excalibur',          emoji: '👑', power: 15, price: 5_000, rarity: 'rara',  desc: 'A lendária espada dos reis.' },
];
const SWORD_BY_ID = new Map(SWORDS.map((s) => [s.id, s]));

const BATTLE_XP_WIN  = 25;
const BATTLE_XP_LOSS = 8;

interface RpgCharacter {
  user_id: string; server: string; race: string; class: string; gender: string;
  level: number; xp: number; wins: number; losses: number;
  weapon: string | null; owned_weapons: string; created_at: number;
}

async function initTable(ctx: CommandContext): Promise<void> {
  await ctx.sql.general.execute(`
    CREATE TABLE IF NOT EXISTS rpg_characters (
      user_id       TEXT NOT NULL,
      server        TEXT NOT NULL DEFAULT 'default',
      race          TEXT NOT NULL,
      class         TEXT NOT NULL,
      gender        TEXT NOT NULL,
      level         INTEGER NOT NULL DEFAULT 1,
      xp            INTEGER NOT NULL DEFAULT 0,
      wins          INTEGER NOT NULL DEFAULT 0,
      losses        INTEGER NOT NULL DEFAULT 0,
      weapon        TEXT,
      owned_weapons TEXT NOT NULL DEFAULT '[]',
      created_at    INTEGER NOT NULL,
      PRIMARY KEY (user_id, server)
    )
  `).catch(() => void 0);
}

async function getCharacter(userId: string, ctx: CommandContext): Promise<RpgCharacter | null> {
  const row = await ctx.sql.general.queryOne<RpgCharacter>(
    `SELECT * FROM rpg_characters WHERE user_id=? AND server=?`,
    [userId as QueryParam, SERVER as QueryParam],
  ).catch(() => undefined);
  return row ?? null;
}

function ownedWeapons(char: RpgCharacter): string[] {
  try {
    const parsed: unknown = JSON.parse(char.owned_weapons);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

function computeStats(char: RpgCharacter): Record<StatKey, number> {
  const classEff   = CLASS_EFFECTS[char.class] ?? BASE_STATS;
  const levelBonus = char.level - 1;
  const out = {} as Record<StatKey, number>;
  for (const k of STAT_KEYS) {
    let v = BASE_STATS[k] + (classEff[k] ?? 0) + levelBonus * LEVELUP_PERSON.all;
    if (k === 'vit') v += levelBonus * LEVELUP_PERSON.vit;
    out[k] = v;
  }
  const weapon = char.weapon != null ? SWORD_BY_ID.get(char.weapon) : undefined;
  if (weapon != null) out.str += weapon.power;
  return out;
}

/** XP para o próximo nível, linear com o nível. */
function xpForLevel(level: number): number { return level * 100; }

function addXpAndLevel(char: { level: number; xp: number }, gained: number): { level: number; xp: number; levelsGained: number } {
  let { level, xp } = char;
  xp += gained;
  let levelsGained = 0;
  while (xp >= xpForLevel(level)) {
    xp -= xpForLevel(level);
    level += 1;
    levelsGained += 1;
  }
  return { level, xp, levelsGained };
}

interface Combatant { readonly name: string; readonly emoji: string; readonly vit: number; readonly str: number; readonly dex: number; }
interface BattleResult { readonly log: string[]; readonly winnerIsA: boolean; readonly rounds: number; readonly hpA: number; readonly hpB: number; }

function simulateBattle(a: Combatant, b: Combatant, maxRounds = 20): BattleResult {
  let hpA = a.vit;
  let hpB = b.vit;
  const log: string[] = [];
  let round  = 0;
  let aTurn  = true;

  while (hpA > 0 && hpB > 0 && round < maxRounds) {
    round++;
    const attacker = aTurn ? a : b;
    const defender = aTurn ? b : a;
    const dodgeChance = Math.min(35, defender.dex * 1.5);

    if (Math.random() * 100 < dodgeChance) {
      log.push(`${defender.emoji} *${defender.name}* desviou do ataque de *${attacker.name}*!`);
    } else {
      const variance = 0.75 + Math.random() * 0.5;
      const dmg = Math.max(1, Math.round(attacker.str * variance));
      if (aTurn) hpB = Math.max(0, hpB - dmg); else hpA = Math.max(0, hpA - dmg);
      const hpLeft = aTurn ? hpB : hpA;
      log.push(`${attacker.emoji} *${attacker.name}* acertou *${defender.name}* causando *${dmg}* de dano! (${hpLeft} HP restante)`);
    }
    aTurn = !aTurn;
  }

  return { log, winnerIsA: hpA >= hpB, rounds: round, hpA, hpB };
}

/** Formata o combate pra chat: primeiros 2 golpes + últimos 4 (evita mensagens gigantes). */
function fmtBattleLog(log: string[]): string {
  if (log.length <= 6) return log.join('\n');
  return [...log.slice(0, 2), '_(...)_', ...log.slice(-4)].join('\n');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger } = ctx;
  const userId = message.sender.id;
  const sub    = args[0]?.toLowerCase() ?? '';

  await initTable(ctx);

  // Ajuda
  if (sub === 'help' || sub === '--help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.rpg.help')); return;
  }

  // Listas pra character creation
  if (sub === 'racas' || sub === 'raças' || sub === 'races') {
    await session.reply(message, i18n.t('command.rpg.races_list', { list: RACES.join(', ') })); return;
  }
  if (sub === 'classes') {
    const list = CLASSES.map((c) => `${CLASS_EMOJI[c] ?? '⚔️'} ${c}`).join(', ');
    await session.reply(message, i18n.t('command.rpg.classes_list', { list })); return;
  }

  // Criação de personagem
  if (sub === 'criar' || sub === 'create') {
    const existing = await getCharacter(userId, ctx);
    if (existing != null) { await session.reply(message, i18n.t('command.rpg.already_have')); return; }

    const race   = args[1]?.toLowerCase() ?? '';
    const clazz  = args[2]?.toLowerCase() ?? '';
    const gender = args[3]?.toLowerCase() ?? '';

    if (!(RACES as readonly string[]).includes(race)) {
      await session.reply(message, i18n.t('command.rpg.invalid_race', { list: RACES.join(', ') })); return;
    }
    if (!(CLASSES as readonly string[]).includes(clazz)) {
      await session.reply(message, i18n.t('command.rpg.invalid_class', { list: CLASSES.join(', ') })); return;
    }
    if (!(GENDERS as readonly string[]).includes(gender)) {
      await session.reply(message, i18n.t('command.rpg.invalid_gender', { list: GENDERS.join(', ') })); return;
    }

    await sql.general.execute(
      `INSERT INTO rpg_characters(user_id,server,race,class,gender,level,xp,wins,losses,weapon,owned_weapons,created_at)
       VALUES(?,?,?,?,?,1,0,0,0,NULL,'[]',?)`,
      [userId as QueryParam, SERVER as QueryParam, race as QueryParam, clazz as QueryParam, gender as QueryParam, Date.now() as QueryParam],
    );

    await session.reply(message, i18n.t('command.rpg.created', {
      emoji: CLASS_EMOJI[clazz] ?? '⚔️', race, class: clazz, gender,
    }));
    return;
  }

  // Loja de espadas
  if (sub === 'loja' || sub === 'shop') {
    const list = SWORDS.map((w) =>
      `${w.emoji} *${w.name}* (${w.rarity}) — ${w.price.toLocaleString('pt-BR')} coins\n   ⚔️ +${w.power} dano — _${w.desc}_`,
    ).join('\n\n');
    await session.reply(message, i18n.t('command.rpg.shop', { list })); return;
  }

  if (sub === 'comprar' || sub === 'buy') {
    const char = await getCharacter(userId, ctx);
    if (char == null) { await session.reply(message, i18n.t('command.rpg.no_character')); return; }

    const weaponArg = args.slice(1).join(' ').toLowerCase().trim();
    const weapon = SWORDS.find((w) => w.id === weaponArg || w.name.toLowerCase() === weaponArg);
    if (weapon == null) {
      await session.reply(message, i18n.t('command.rpg.invalid_weapon', { list: SWORDS.map((w) => w.id).join(', ') }));
      return;
    }

    const owned = ownedWeapons(char);
    if (owned.includes(weapon.id)) { await session.reply(message, i18n.t('command.rpg.already_owned', { name: weapon.name })); return; }

    const user = await sql.users.upsert(userId).catch(() => null);
    if (user == null || user.coins < weapon.price) {
      await session.reply(message, i18n.t('command.rpg.not_enough_coins', {
        cost: weapon.price.toLocaleString('pt-BR'), balance: (user?.coins ?? 0).toLocaleString('pt-BR'),
      }));
      return;
    }

    await sql.users.addCoins(userId, SERVER, -(weapon.price));
    owned.push(weapon.id);
    const autoEquip = char.weapon == null;
    await sql.general.execute(
      `UPDATE rpg_characters SET owned_weapons=?, weapon=? WHERE user_id=? AND server=?`,
      [JSON.stringify(owned) as QueryParam, (autoEquip ? weapon.id : char.weapon) as QueryParam, userId as QueryParam, SERVER as QueryParam],
    );

    await session.reply(message, i18n.t('command.rpg.bought', {
      emoji: weapon.emoji, name: weapon.name, cost: weapon.price.toLocaleString('pt-BR'),
      equipped: autoEquip ? i18n.t('command.rpg.auto_equipped') : '',
    }));
    return;
  }

  if (sub === 'equipar' || sub === 'equip') {
    const char = await getCharacter(userId, ctx);
    if (char == null) { await session.reply(message, i18n.t('command.rpg.no_character')); return; }

    const weaponArg = args.slice(1).join(' ').toLowerCase().trim();
    const weapon = SWORDS.find((w) => w.id === weaponArg || w.name.toLowerCase() === weaponArg);
    const owned  = ownedWeapons(char);
    if (weapon == null || !owned.includes(weapon.id)) {
      await session.reply(message, i18n.t('command.rpg.not_owned', {
        list: owned.length > 0 ? owned.join(', ') : '_nenhuma_',
      }));
      return;
    }

    await sql.general.execute(`UPDATE rpg_characters SET weapon=? WHERE user_id=? AND server=?`,
      [weapon.id as QueryParam, userId as QueryParam, SERVER as QueryParam]);
    await session.reply(message, i18n.t('command.rpg.equipped', { emoji: weapon.emoji, name: weapon.name }));
    return;
  }

  // Perfil
  if (sub === 'perfil' || sub === 'profile' || sub === '') {
    const target = sub === '' ? userId : resolveTarget(ctx).jid;
    const char   = await getCharacter(target, ctx);
    if (char == null) {
      await session.reply(message, target === userId ? i18n.t('command.rpg.no_character_self') : i18n.t('command.rpg.no_character_other'));
      return;
    }
    const stats  = computeStats(char);
    const weapon = char.weapon != null ? SWORD_BY_ID.get(char.weapon) : undefined;
    const statsLines = STAT_KEYS.map((k) => `${STAT_LABEL[k]}: *${stats[k]}*`).join(' | ');

    await session.replyWithMentions(message, i18n.t('command.rpg.profile', {
      user: formatMention(target), emoji: CLASS_EMOJI[char.class] ?? '⚔️',
      race: char.race, class: char.class, gender: char.gender,
      level: char.level, xp: char.xp, next: xpForLevel(char.level),
      stats: statsLines, weapon: weapon != null ? `${weapon.emoji} ${weapon.name}` : '_nenhuma_',
      wins: char.wins, losses: char.losses,
    }), [target]);
    return;
  }

  // PvE: !rpg lutar [inimigo]
  if (sub === 'lutar' || sub === 'fight' || sub === 'cacar') {
    const char = await getCharacter(userId, ctx);
    if (char == null) { await session.reply(message, i18n.t('command.rpg.no_character')); return; }

    const enemyArg = args.slice(1).join(' ').toLowerCase().trim();
    const base = enemyArg !== ""
      ? ENEMIES.find((e) => e.name.toLowerCase().includes(enemyArg))
      : ENEMIES[Math.floor(Math.random() * ENEMIES.length)];
    if (base == null) {
      await session.reply(message, i18n.t('command.rpg.enemy_not_found', { list: ENEMIES.map((e) => e.name).join(', ') }));
      return;
    }

    // Escala o inimigo pelo nível do personagem.
    const scale = char.level - 1;
    const enemy: Combatant = {
      name: base.name, emoji: base.emoji,
      vit: base.vit + scale * LEVELUP_ENEMY.vit,
      str: base.str + scale * LEVELUP_ENEMY.all,
      dex: 5,
    };
    const stats = computeStats(char);
    const player: Combatant = { name: 'Você', emoji: CLASS_EMOJI[char.class] ?? '⚔️', vit: stats.vit, str: stats.str, dex: stats.dex };

    const battle = simulateBattle(player, enemy);
    const won = battle.winnerIsA;

    const xpGain = won ? base.xp : Math.round(base.xp * 0.3);
    const leveled = addXpAndLevel(char, xpGain);
    await sql.general.execute(
      `UPDATE rpg_characters SET level=?, xp=?, wins=wins+?, losses=losses+? WHERE user_id=? AND server=?`,
      [leveled.level as QueryParam, leveled.xp as QueryParam, (won ? 1 : 0) as QueryParam, (won ? 0 : 1) as QueryParam, userId as QueryParam, SERVER as QueryParam],
    );

    let coinsLine = '';
    if (won) {
      const user = await sql.users.upsert(userId).catch(() => null);
      if (user != null) {
        await sql.users.addCoins(userId, SERVER, base.coins);
        coinsLine = i18n.t('command.rpg.coins_won', { coins: base.coins });
      }
    }

    await session.reply(message, i18n.t('command.rpg.battle_result', {
      enemy_emoji: base.emoji, enemy_name: base.name,
      log: fmtBattleLog(battle.log),
      result: won ? i18n.t('command.rpg.victory') : i18n.t('command.rpg.defeat'),
      xp: xpGain, coins_line: coinsLine,
      levelup: leveled.levelsGained > 0 ? i18n.t('command.rpg.level_up', { level: leveled.level }) : '',
    }));
    return;
  }

  // PvP: !rpg pvp @user
  if (sub === 'pvp') {
    const myChar = await getCharacter(userId, ctx);
    if (myChar == null) { await session.reply(message, i18n.t('command.rpg.no_character')); return; }

    const target = resolveTarget(ctx).jid;
    if (target === userId) { await session.reply(message, i18n.t('command.rpg.pvp_no_target')); return; }

    const theirChar = await getCharacter(target, ctx);
    if (theirChar == null) { await session.reply(message, i18n.t('command.rpg.target_no_character')); return; }

    const myStats    = computeStats(myChar);
    const theirStats = computeStats(theirChar);
    const a: Combatant = { name: formatMention(userId), emoji: CLASS_EMOJI[myChar.class] ?? '⚔️', vit: myStats.vit, str: myStats.str, dex: myStats.dex };
    const b: Combatant = { name: formatMention(target), emoji: CLASS_EMOJI[theirChar.class] ?? '⚔️', vit: theirStats.vit, str: theirStats.str, dex: theirStats.dex };

    const battle   = simulateBattle(a, b);
    const winnerId = battle.winnerIsA ? userId : target;
    const loserId  = battle.winnerIsA ? target : userId;

    await sql.general.execute(`UPDATE rpg_characters SET wins=wins+1 WHERE user_id=? AND server=?`, [winnerId as QueryParam, SERVER as QueryParam]);
    await sql.general.execute(`UPDATE rpg_characters SET losses=losses+1 WHERE user_id=? AND server=?`, [loserId as QueryParam, SERVER as QueryParam]);

    await session.replyWithMentions(message, i18n.t('command.rpg.pvp_result', {
      log: fmtBattleLog(battle.log), winner: formatMention(winnerId),
    }), [userId, target]);
    return;
  }

  // PvPet: personagem contra um pet do !pet
  if (sub === 'pvpet') {
    const char = await getCharacter(userId, ctx);
    if (char == null) { await session.reply(message, i18n.t('command.rpg.no_character')); return; }

    const petOwner = args[1] != null ? resolveTarget(ctx).jid : userId;
    const petRow = await sql.extras.queryOne<PetRecord>(
      `SELECT * FROM pets WHERE user_id=? AND server=?`, [petOwner as QueryParam, SERVER as QueryParam],
    ).catch(() => undefined);
    if (petRow == null) { await session.reply(message, i18n.t('command.rpg.no_pet_target')); return; }

    const species = getPetSpecies(petRow.species);
    if (species == null) { await session.reply(message, i18n.t('command.rpg.no_pet_target')); return; }

    const decayed  = applyPetDecay(petRow, Math.floor(Date.now() / 1_000));
    const petPower = computePetPower({ ...petRow, ...decayed }, species);

    const stats = computeStats(char);
    const a: Combatant = { name: 'Você', emoji: CLASS_EMOJI[char.class] ?? '⚔️', vit: stats.vit, str: stats.str, dex: stats.dex };
    // Converte o "poder" escalar do pet num par vit/str proporcional, só pra
    // essa batalha cruzada fazer sentido dentro do sistema de turnos do RPG.
    const b: Combatant = { name: `${species.name} de ${petOwner === userId ? 'você' : formatMention(petOwner)}`, emoji: species.emoji, vit: Math.round(petPower * 12), str: Math.round(petPower * 1.4), dex: 8 };

    const battle = simulateBattle(a, b);
    const won    = battle.winnerIsA;

    const leveled = addXpAndLevel(char, won ? BATTLE_XP_WIN : BATTLE_XP_LOSS);
    await sql.general.execute(
      `UPDATE rpg_characters SET level=?, xp=?, wins=wins+?, losses=losses+? WHERE user_id=? AND server=?`,
      [leveled.level as QueryParam, leveled.xp as QueryParam, (won ? 1 : 0) as QueryParam, (won ? 0 : 1) as QueryParam, userId as QueryParam, SERVER as QueryParam],
    );

    await session.reply(message, i18n.t('command.rpg.pvpet_result', {
      pet_emoji: species.emoji, pet_name: species.name,
      log: fmtBattleLog(battle.log),
      result: won ? i18n.t('command.rpg.victory') : i18n.t('command.rpg.defeat'),
      levelup: leveled.levelsGained > 0 ? i18n.t('command.rpg.level_up', { level: leveled.level }) : '',
    }));
    return;
  }

  // PvIris: chefão especial contra a própria Íris
  if (sub === 'pviris' || sub === 'boss') {
    const char = await getCharacter(userId, ctx);
    if (char == null) { await session.reply(message, i18n.t('command.rpg.no_character')); return; }

    const stats = computeStats(char);
    // Escala com o nível pra sempre ser um desafio de verdade, mas não impossível.
    const iris: Combatant = {
      name: ctx.session.botName ?? 'Íris', emoji: '🌸',
      vit: 400 + char.level * 70,
      str: 45  + char.level * 8,
      dex: 20,
    };
    const player: Combatant = { name: 'Você', emoji: CLASS_EMOJI[char.class] ?? '⚔️', vit: stats.vit, str: stats.str, dex: stats.dex };

    const battle = simulateBattle(player, iris, 25);
    const won    = battle.winnerIsA;

    const xpGain  = won ? 100 : 20;
    const leveled = addXpAndLevel(char, xpGain);
    await sql.general.execute(
      `UPDATE rpg_characters SET level=?, xp=?, wins=wins+?, losses=losses+? WHERE user_id=? AND server=?`,
      [leveled.level as QueryParam, leveled.xp as QueryParam, (won ? 1 : 0) as QueryParam, (won ? 0 : 1) as QueryParam, userId as QueryParam, SERVER as QueryParam],
    );

    let coinsLine = '';
    if (won) {
      const user = await sql.users.upsert(userId).catch(() => null);
      if (user != null) { await sql.users.addCoins(userId, SERVER, 500); coinsLine = i18n.t('command.rpg.coins_won', { coins: 500 }); }
    }

    await session.reply(message, i18n.t('command.rpg.pviris_result', {
      boss_name: iris.name,
      log: fmtBattleLog(battle.log),
      result: won ? i18n.t('command.rpg.victory') : i18n.t('command.rpg.defeat'),
      xp: xpGain, coins_line: coinsLine,
      levelup: leveled.levelsGained > 0 ? i18n.t('command.rpg.level_up', { level: leveled.level }) : '',
    }));
    return;
  }

  await session.reply(message, i18n.t('command.rpg.help'));
  logger.debug('rpg: unknown subcommand', { sub });
}

export const meta = {
  name:          'rpg',
  aliases:       ['rpg', 'aventura'],
  description:   'RPG de combate por turnos: crie um personagem, lute contra inimigos, outros jogadores, pets e a própria Íris.',
  requiredLevel: 'user' as const,
  usage:         '!rpg | criar <raça> <classe> <gênero> | lutar | pvp @user | pvpet | pviris | loja | comprar <espada>',
  category:      'games',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
