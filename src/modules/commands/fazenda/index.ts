// Fazenda - plante, regue (opcional) e colha.
//
// Subcomandos:
//   !fazenda                        → mostra seus canteiros
//   !fazenda culturas               → lista culturas disponíveis
//   !fazenda plantar <canteiro> <cultura> → planta uma semente
//   !fazenda regar <canteiro>       → acelera o crescimento (1x por ciclo)
//   !fazenda colher [canteiro]      → colhe um canteiro pronto (ou todos)
//   !fazenda --help                  → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';
import {
  CROPS, getCrop, FARM_PLOT_COUNT, WATER_COST, getPlotStatus, rollHarvest, formatDuration,
  type PlotRecord,
} from '../../../utils/modules/farming.js';
import { reportMissionProgress } from '../../../utils/modules/missions.js';
import { getVipRewardMultiplier } from '../../../utils/modules/effects.js';
import { reportSeasonScore } from '../../../utils/modules/season.js';
import { applyGodparentBonus } from '../../../utils/modules/godparent.js';
import { getFertilizer, consumeFertilizer } from '../../../utils/modules/fertilizer.js';
import { unlockAchievement, type AchievementKey } from '../../../utils/modules/achievements.js';
import { shortJid } from '../../../utils/jid.js';

const SERVER = 'default';

/** Tenta desbloquear uma conquista e, se for a primeira vez, credita a recompensa e avisa no chat. */
async function tryUnlockAndAnnounce(ctx: CommandContext, userId: string, key: AchievementKey, chatId: string): Promise<void> {
  const { sql, session, i18n } = ctx;
  const def = await unlockAchievement(userId, SERVER, key, sql.general).catch(() => null);
  if (def == null) return;

  if (def.rewardCoins > 0) {
    const user = await sql.users.upsert(userId).catch(() => null);
    if (user != null) await sql.users.addCoins(userId, SERVER, def.rewardCoins).catch(() => void 0);
  }

  await session.sendText(chatId, i18n.t('command.fazenda.achievement_unlocked', {
    caster: shortJid(userId), emoji: def.emoji, label: def.label, desc: def.desc,
    reward: def.rewardCoins > 0 ? i18n.t('command.fazenda.achievement_reward', { reward: def.rewardCoins.toLocaleString('pt-BR') }) : '',
  }), { mentions: [userId] }).catch(() => void 0);
}

/**
 * `!fazenda adubar <canteiro>` - mesmo efeito de `!fazenda regar` (acelera o crescimento uma vez por
 * ciclo), mas de graça: consome 1 unidade de adubo em vez de coins.
 */
async function handleFertilize(ctx: CommandContext, userId: string, plotArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;

  const plotNum = parseInt(plotArg, 10);
  if (Number.isNaN(plotNum) || plotNum < 1 || plotNum > FARM_PLOT_COUNT) {
    await session.reply(message, i18n.t('command.fazenda.invalid_plot', { max: FARM_PLOT_COUNT }));
    return;
  }
  const plotIndex = plotNum - 1;

  const plots = await getPlots(ctx, userId);
  const plot  = plots[plotIndex]!;
  const now   = Math.floor(Date.now() / 1_000);
  const status = getPlotStatus(plot, now);

  if (status.state === 'empty') { await session.reply(message, i18n.t('command.fazenda.plot_empty_cant_water', { num: plotNum })); return; }
  if (status.state === 'ready') { await session.reply(message, i18n.t('command.fazenda.plot_already_ready', { num: plotNum })); return; }
  if (status.watered)           { await session.reply(message, i18n.t('command.fazenda.already_watered', { num: plotNum })); return; }

  const stock = await getFertilizer(userId, SERVER, sql.extras);
  if (stock < 1) {
    await session.reply(message, i18n.t('command.fazenda.no_fertilizer'));
    return;
  }

  const consumed = await consumeFertilizer(userId, SERVER, sql.extras);
  if (!consumed) {
    // Corrida rara (duas chamadas simultâneas) - mensagem honesta em vez de falhar silenciosamente.
    await session.reply(message, i18n.t('command.fazenda.no_fertilizer'));
    return;
  }

  await sql.extras.execute(
    `UPDATE farm_plots SET watered = 1 WHERE user_id = ? AND server = ? AND plot_index = ?`,
    [userId, SERVER, plotIndex],
  );

  const newStatus = getPlotStatus({ ...plot, watered: 1 }, now);
  const remaining = newStatus.state === 'growing' ? formatDuration(newStatus.remainingSec) : '0s';
  const left      = await getFertilizer(userId, SERVER, sql.extras);
  await session.reply(message, i18n.t('command.fazenda.fertilized', { num: plotNum, remaining, left }));

  await tryUnlockAndAnnounce(ctx, userId, 'first_fertilizer_use', message.chat.id);
}

async function getPlots(ctx: CommandContext, userId: string): Promise<PlotRecord[]> {
  const rows = await ctx.sql.extras.query<PlotRecord>(
    `SELECT plot_index, crop, planted_at, watered FROM farm_plots WHERE user_id = ? AND server = ? ORDER BY plot_index`,
    [userId, SERVER],
  );
  const byIndex = new Map(rows.map((r) => [r.plot_index, r]));
  const plots: PlotRecord[] = [];
  for (let i = 0; i < FARM_PLOT_COUNT; i++) {
    plots.push(byIndex.get(i) ?? { plot_index: i, crop: null, planted_at: 0, watered: 0 });
  }
  return plots;
}

function renderPlots(plots: PlotRecord[], now: number, i18n: CommandContext['i18n']): string {
  return plots.map((plot) => {
    const status = getPlotStatus(plot, now);
    const num = plot.plot_index + 1;
    if (status.state === 'empty')   return i18n.t('command.fazenda.plot_empty', { num });
    if (status.state === 'ready')   return i18n.t('command.fazenda.plot_ready', { num, emoji: status.crop.emoji, name: status.crop.name });
    return i18n.t('command.fazenda.plot_growing', {
      num, emoji: status.crop.emoji, name: status.crop.name,
      remaining: formatDuration(status.remainingSec), watered: status.watered ? '💧' : '',
    });
  }).join('\n');
}

async function handleStatus(ctx: CommandContext, userId: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const plots = await getPlots(ctx, userId);
  const now   = Math.floor(Date.now() / 1_000);
  const fertilizer = await getFertilizer(userId, SERVER, sql.extras);
  await session.reply(message, i18n.t('command.fazenda.status', {
    plots: renderPlots(plots, now, i18n), fertilizer,
  }));
}

async function handleCropsList(ctx: CommandContext): Promise<void> {
  const { session, message, i18n } = ctx;
  const lines = CROPS.map((c) =>
    `${c.emoji} *${c.name}* (\`${c.id}\`) — semente 💰${c.seedPrice.toLocaleString('pt-BR')} — cresce em ${formatDuration(c.growTimeSec)} — vale ${c.minValue}-${c.maxValue}/un`
  );
  await session.reply(message, i18n.t('command.fazenda.crops_list', { list: lines.join('\n') }));
}

async function handlePlant(ctx: CommandContext, userId: string, plotArg: string, cropArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;

  const plotNum = parseInt(plotArg, 10);
  if (Number.isNaN(plotNum) || plotNum < 1 || plotNum > FARM_PLOT_COUNT) {
    await session.reply(message, i18n.t('command.fazenda.invalid_plot', { max: FARM_PLOT_COUNT }));
    return;
  }
  const plotIndex = plotNum - 1;

  const crop = getCrop(cropArg);
  if (crop == null) {
    await session.reply(message, i18n.t('command.fazenda.invalid_crop', { list: CROPS.map((c) => c.id).join(', ') }));
    return;
  }

  const plots = await getPlots(ctx, userId);
  const plot  = plots[plotIndex]!;
  const now   = Math.floor(Date.now() / 1_000);
  const status = getPlotStatus(plot, now);
  if (status.state !== 'empty') {
    await session.reply(message, i18n.t('command.fazenda.plot_occupied', { num: plotNum }));
    return;
  }

  const user = await sql.users.upsert(userId);
  if (user.coins < crop.seedPrice) {
    await session.reply(message, i18n.t('command.fazenda.not_enough_coins', {
      cost: crop.seedPrice.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, SERVER, -(crop.seedPrice));
  await sql.extras.execute(
    `INSERT INTO farm_plots (user_id, server, plot_index, crop, planted_at, watered) VALUES (?, ?, ?, ?, ?, 0)
     ON CONFLICT(user_id, server, plot_index) DO UPDATE SET crop = ?, planted_at = ?, watered = 0`,
    [userId, SERVER, plotIndex, crop.id, now, crop.id, now],
  );

  await session.reply(message, i18n.t('command.fazenda.planted', {
    num: plotNum, emoji: crop.emoji, name: crop.name, time: formatDuration(crop.growTimeSec), cost: crop.seedPrice.toLocaleString('pt-BR'),
  }));
}

async function handleWater(ctx: CommandContext, userId: string, plotArg: string): Promise<void> {
  const { session, message, sql, i18n } = ctx;

  const plotNum = parseInt(plotArg, 10);
  if (Number.isNaN(plotNum) || plotNum < 1 || plotNum > FARM_PLOT_COUNT) {
    await session.reply(message, i18n.t('command.fazenda.invalid_plot', { max: FARM_PLOT_COUNT }));
    return;
  }
  const plotIndex = plotNum - 1;

  const plots = await getPlots(ctx, userId);
  const plot  = plots[plotIndex]!;
  const now   = Math.floor(Date.now() / 1_000);
  const status = getPlotStatus(plot, now);

  if (status.state === 'empty') { await session.reply(message, i18n.t('command.fazenda.plot_empty_cant_water', { num: plotNum })); return; }
  if (status.state === 'ready') { await session.reply(message, i18n.t('command.fazenda.plot_already_ready', { num: plotNum })); return; }
  if (status.watered)           { await session.reply(message, i18n.t('command.fazenda.already_watered', { num: plotNum })); return; }

  const user = await sql.users.upsert(userId);
  if (user.coins < WATER_COST) {
    await session.reply(message, i18n.t('command.fazenda.not_enough_coins', {
      cost: WATER_COST.toLocaleString('pt-BR'), balance: user.coins.toLocaleString('pt-BR'),
    }));
    return;
  }

  await sql.users.addCoins(userId, SERVER, -(WATER_COST));
  await sql.extras.execute(
    `UPDATE farm_plots SET watered = 1 WHERE user_id = ? AND server = ? AND plot_index = ?`,
    [userId, SERVER, plotIndex],
  );

  const newStatus = getPlotStatus({ ...plot, watered: 1 }, now);
  const remaining = newStatus.state === 'growing' ? formatDuration(newStatus.remainingSec) : '0s';
  await session.reply(message, i18n.t('command.fazenda.watered', { num: plotNum, remaining }));
}

async function handleHarvest(ctx: CommandContext, userId: string, plotArg: string | undefined): Promise<void> {
  const { session, message, sql, i18n } = ctx;
  const plots = await getPlots(ctx, userId);
  const now   = Math.floor(Date.now() / 1_000);

  const targets = plotArg != null
    ? [parseInt(plotArg, 10) - 1].filter((i) => i >= 0 && i < FARM_PLOT_COUNT)
    : plots.map((p) => p.plot_index);

  if (plotArg != null && targets.length === 0) {
    await session.reply(message, i18n.t('command.fazenda.invalid_plot', { max: FARM_PLOT_COUNT }));
    return;
  }

  let totalValue = 0;
  const harvested: string[] = [];
  const vipMult = await getVipRewardMultiplier(userId, SERVER, sql.general);

  for (const idx of targets) {
    const plot   = plots[idx]!;
    const status = getPlotStatus(plot, now);
    if (status.state !== 'ready') continue;

    const { qty, totalValue: rawValue } = rollHarvest(status.crop);
    const value = Math.round(rawValue * vipMult);
    totalValue += value;
    harvested.push(i18n.t('command.fazenda.harvest_line', {
      emoji: status.crop.emoji, name: status.crop.name, qty, value: value.toLocaleString('pt-BR'),
    }));

    await sql.extras.execute(
      `UPDATE farm_plots SET crop = NULL, planted_at = 0, watered = 0 WHERE user_id = ? AND server = ? AND plot_index = ?`,
      [userId, SERVER, idx],
    );
  }

  if (harvested.length === 0) {
    await session.reply(message, i18n.t('command.fazenda.nothing_ready'));
    return;
  }

  await sql.users.upsert(userId);
  await sql.users.addCoins(userId, SERVER, totalValue);
  await reportMissionProgress(userId, SERVER, 'farm_harvest', harvested.length, sql.general);
  await reportSeasonScore(userId, SERVER, totalValue, sql.general);
  await applyGodparentBonus(userId, SERVER, totalValue, sql.general, async (pid, amt) => {
    await sql.users.upsert(pid);
    await sql.users.addCoins(pid, SERVER, amt);
  });

  await session.reply(message, i18n.t('command.fazenda.harvested', {
    list: harvested.join('\n'), total: totalValue.toLocaleString('pt-BR'),
  }));

  const chatId = message.chat.id;
  await tryUnlockAndAnnounce(ctx, userId, 'first_harvest', chatId);
  // "Todos de uma vez" = colheu o mesmo número de canteiros prontos que o total de canteiros existentes
  if (plotArg == null && harvested.length === FARM_PLOT_COUNT) {
    await tryUnlockAndAnnounce(ctx, userId, 'full_farm_harvest', chatId);
  }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const userId = message.sender.id;
  const sub    = (args[0] ?? '').toLowerCase();

  if (['culturas', 'crops', 'sementes'].includes(sub)) { await handleCropsList(ctx); return; }
  if (['plantar', 'plant'].includes(sub))              { await handlePlant(ctx, userId, args[1] ?? '', args[2] ?? ''); return; }
  if (['regar', 'water'].includes(sub))                { await handleWater(ctx, userId, args[1] ?? ''); return; }
  if (['adubar', 'fertilizar', 'fertilize'].includes(sub)) { await handleFertilize(ctx, userId, args[1] ?? ''); return; }
  if (['colher', 'harvest'].includes(sub))              { await handleHarvest(ctx, userId, args[1]); return; }
  if (sub === '--help' || sub === 'help' || sub === 'ajuda') {
    await session.reply(message, i18n.t('command.fazenda.help'));
    return;
  }

  await handleStatus(ctx, userId);
}

export const meta = {
  name:          'fazenda',
  aliases:       ['fazenda', 'farm', 'plantar'],
  description:   'Plante, regue (ou adube) e colha em seus canteiros de fazenda.',
  category:      'games',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!fazenda | culturas | plantar <canteiro> <cultura> | regar <canteiro> | adubar <canteiro> | colher [canteiro]',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
