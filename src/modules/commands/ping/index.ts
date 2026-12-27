// Diagnóstico unificado da Íris - substitui ping, status, health e info.
//
// Modos:
//   !ping                → latência E2E simples (todos)
//   !ping info           → painel público: uptime, grupos, stats (todos)
//   !ping status         → barra de saúde: CPU, RAM, heap (todos)
//   !ping full           → diagnóstico completo de hardware (mod+)
//   !ping db             → status dos bancos de dados (owner)
//   !ping mem            → uso de memória detalhado (owner)
//   !ping secret         → full + ENV filtrado (owner)
//   !ping watch [n]      → atualiza n vezes a cada 5s, editando a mesma mensagem (owner)
//   !ping full --private → inclui hostname/PID/IPs locais - só o owner pode pedir isso

import {
  cpus, freemem, totalmem, uptime as osUptime,
  type as osType, version as osVersion, arch, platform as osPlatform,
  release, hostname, networkInterfaces,
} from 'node:os';
import { performance }                    from 'node:perf_hooks';
import {
  memoryUsage, uptime as procUptime, version as nodeVersion,
} from 'node:process';
import type { CommandModule, CommandContext } from '../contracts.js';
import type { IncomingMessage } from '../../../plugins/session/contracts.js';
import { getDialogue }                    from '../../../utils/dialogue.js';
import { formatTime }                     from '../../../utils/numbers.js';
import { formatBytes }                    from '../../../utils/strings.js';
import { orElse } from '../../../utils/or-else.js';

function latencyEmoji(ms: number): string {
  if (ms < 300)  return '🟢';
  if (ms < 1000) return '🟡';
  return '🔴';
}

function statusBar(pct: number, len = 10): string {
  const filled = Math.round(Math.min(100, pct) / 100 * len);
  return '█'.repeat(filled) + '░'.repeat(len - filled);
}

function healthEmoji(pct: number, warn = 60, danger = 85): string {
  return pct >= danger ? '🔴' : pct >= warn ? '🟡' : '🟢';
}

function cpuUsagePercent(): number {
  const cores = cpus();
  const total = cores.reduce(
    (acc, c) => acc + Object.values(c.times).reduce((s, t) => s + t, 0), 0,
  );
  const idle = cores.reduce((acc, c) => acc + c.times.idle, 0);
  return total === 0 ? 0 : Math.round(((total - idle) / total) * 100);
}

function connectionLabel(state: string): string {
  if (state === 'connected') return '🟢 Online';
  if (state === 'connecting' || state === 'reconnecting') return '🟡 Conectando';
  return '🔴 Offline';
}

/** Dados mínimos para `session.editMessage`. */
function editableRef(chatId: string, msgId: string): IncomingMessage {
  return {
    id:          msgId,
    key:         { remoteJid: chatId, id: msgId, fromMe: true },
    sender:      { id: '', platform: 'unknown' },
    chat:        { id: chatId, isGroup: chatId.endsWith('@g.us') },
    mediaType:   'text',
    timestamp:   Date.now(),
    hasMedia:    false,
    isBot:       true,
    isBotAdmin:  false,
    raw:         null,
  };
}

/** Edita `ref` quando possível; se falhar, envia uma mensagem nova. */
async function sendOrEdit(
  ctx: CommandContext, ref: IncomingMessage | null, text: string,
): Promise<void> {
  const { message, session } = ctx;
  if (ref != null) {
    try { await session.editMessage(ref, text); return; } catch { /* cai pro fallback abaixo */ }
  }
  await session.reply(message, text);
}

/** Total de mensagens recebidas, somado de `user_message_stats`. */
async function getMessageStats(sql: CommandContext['sql']): Promise<{ total: number; groups: number; private: number }> {
  const row = await sql.general.queryOne<{ total: number; groups: number; priv: number }>(
    `SELECT
       COALESCE(SUM(msg_count), 0) AS total,
       COALESCE(SUM(CASE WHEN chat_id LIKE '%@g.us' THEN msg_count ELSE 0 END), 0) AS groups,
       COALESCE(SUM(CASE WHEN chat_id NOT LIKE '%@g.us' THEN msg_count ELSE 0 END), 0) AS priv
     FROM user_message_stats`,
  ).catch(() => null);
  return { total: row?.total ?? 0, groups: row?.groups ?? 0, private: row?.priv ?? 0 };
}

/** Ping simples: edita a mensagem de "medindo" com o resultado. */
async function handleSimple(
  ctx: CommandContext, networkMs: number, enterMs: number,
): Promise<void> {
  const { message, session, i18n } = ctx;
  const botName = session.botName ?? 'Íris';

  const placeholderId = await session.reply(message, i18n.t('command.ping.measuring', { bot: botName })).catch(() => '');
  const ref = placeholderId !== '' ? editableRef(message.chat.id, placeholderId) : null;

  const handlerMs = Math.round(performance.now() - enterMs);
  const totalMs   = networkMs + handlerMs;

  const finalText = i18n.t('command.ping.result', {
    emoji: latencyEmoji(totalMs), e2e: (totalMs / 1_000).toFixed(3), total_ms: totalMs,
    network_ms: networkMs, handler_ms: handlerMs, bot: botName,
  });

  await sendOrEdit(ctx, ref, finalText);
}

async function handleInfo(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n } = ctx;

  const mem      = memoryUsage();
  const cpuData  = cpus();
  const cpu0     = cpuData[0];
  const freeRam  = freemem();
  const totalRam = totalmem();
  const usedRam  = totalRam - freeRam;
  const procUp   = formatTime(Math.floor(procUptime() * 1_000));

  const [stats, groupsRow, usersRow] = await Promise.all([
    getMessageStats(sql),
    sql.general.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM groups',
    ).catch(() => null),
    sql.general.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM users',
    ).catch(() => null),
  ]);

  const text = i18n.t('command.info.response', {
    bot:        session.botName ?? 'Íris',
    node:       nodeVersion,
    platform:   osPlatform(),
    arch:       arch(),
    cpu:        `${cpu0?.model ?? 'N/A'} (${cpuData.length}x @ ${cpu0?.speed ?? 0} MHz)`,
    heap:       formatBytes(mem.heapUsed),
    heapMax:    formatBytes(mem.heapTotal),
    rss:        formatBytes(mem.rss),
    ramUsed:    formatBytes(usedRam),
    ramTotal:   formatBytes(totalRam),
    ramFree:    formatBytes(freeRam),
    uptime:     procUp.overall,
    groups:     String(groupsRow?.count ?? '?'),
    users:      String(usersRow?.count  ?? '?'),
    msgTotal:   String(stats.total),
    msgGroups:  String(stats.groups),
    msgPrivate: String(stats.private),
  });

  await session.reply(message, text);
}

async function handleStatus(ctx: CommandContext, canViewFull: boolean): Promise<void> {
  const { message, session, sql, argl } = ctx;
  const isFull = argl.includes('full') || argl.includes('completo');

  const mem     = memoryUsage();
  const heapPct = mem.heapTotal > 0
    ? Math.round((mem.heapUsed / mem.heapTotal) * 100) : 0;
  const ram     = totalmem();
  const free    = freemem();
  const ramPct  = Math.round(((ram - free) / ram) * 100);
  const cpu     = cpuUsagePercent();
  const procUp  = formatTime(Math.floor(procUptime() * 1_000));
  const sysUp   = formatTime(Math.floor(osUptime() * 1_000));

  const lines: string[] = [
    `🤖 *Status da ${session.botName ?? 'Íris'}*`,
    ``,
    `📶 *Conexão:* ${connectionLabel(session.state)}`,
    `⏱️ *Uptime:*  ${procUp.overall}`,
    ``,
    `💾 *Heap:*  ${healthEmoji(heapPct)} ${statusBar(heapPct)} ${heapPct}%`,
    `🖥️ *CPU:*   ${healthEmoji(cpu)}  ${statusBar(cpu)} ${cpu}%`,
    `📊 *RAM:*   ${healthEmoji(ramPct)} ${statusBar(ramPct)} ${ramPct}%`,
    ``,
  ];

  try {
    const [stats, groupRow, userRow] = await Promise.all([
      getMessageStats(sql),
      sql.general.queryOne<{ count: number }>(
        'SELECT COUNT(*) AS count FROM groups',
      ).catch(() => null),
      sql.general.queryOne<{ count: number }>(
        'SELECT COUNT(*) AS count FROM users',
      ).catch(() => null),
    ]);
    lines.push(
      `👥 *Grupos:*    ${groupRow?.count ?? '?'}`,
      `👤 *Usuários:*  ${userRow?.count  ?? '?'}`,
      `💬 *Mensagens:* ${stats.total.toLocaleString('pt-BR')}`,
      ``,
    );
  } catch { /* DB indisponível */ }

  if (isFull && canViewFull) {
    lines.push(
      `*🔧 Detalhe de Memória*`,
      `  Heap: ${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)}`,
      `  RSS: ${formatBytes(mem.rss)}`,
      `  RAM Total: ${formatBytes(ram)} | Livre: ${formatBytes(free)}`,
      ``,
      `*⏱️ Uptime do Sistema:* ${sysUp.overall}`,
      `*🔢 Node.js:* ${nodeVersion}`,
      `*🆔 PID:* ${process.pid}`,
      ``,
    );
  }

  lines.push(`_Atualizado em ${new Date().toLocaleTimeString('pt-BR')}_`);
  await session.sendText(message.chat.id, lines.join('\n'), { quotedMessage: message });
}

/** Info opcional pra `!ping watch`, exibida como "rodada X/N" no cabeçalho. */
interface RoundInfo { readonly round: number; readonly of: number; }

function buildFullText(
  ctx: CommandContext,
  networkMs: number, handlerMs: number, totalMs: number,
  includeSecret: boolean, isPrivate: boolean,
  stats: { total: number; groups: number; private: number },
  groupsCount: string, usersCount: string,
  round?: RoundInfo  ,
): string {
  const { session } = ctx;

  const mem     = memoryUsage();
  const cores   = cpus();
  const cpu0    = cores[0];
  const free    = freemem();
  const total   = totalmem();
  const used    = total - free;
  const procUp  = formatTime(Math.floor(procUptime() * 1_000));
  const sysUp   = formatTime(Math.floor(osUptime()   * 1_000));
  const cpuPct  = cpuUsagePercent();
  const heapPct = mem.heapTotal > 0
    ? Math.round((mem.heapUsed / mem.heapTotal) * 100) : 0;

  const lines: string[] = [
    `🏓 *Pong!* ${latencyEmoji(totalMs)}${round != null ? `  _(rodada ${round.round}/${round.of})_` : ''}`,
    ``,
    `*🕐 Latência${round != null ? ' desta rodada' : ' E2E'}:* \`${(totalMs / 1_000).toFixed(3)}s\` (${totalMs}ms)`,
    `*📡 Rede + Fila:* ${networkMs}ms`,
    `*⚙️ Handler + Envio:* ${handlerMs}ms`,
    `*🤖 Bot:* ${session.botName ?? 'Íris'}`,
    `*📶 Conexão:* ${connectionLabel(session.state)}`,
    ``,
    `*📊 Mensagens Recebidas*`,
    `› Total: ${stats.total.toLocaleString('pt-BR')}`,
    `› Grupos: ${stats.groups.toLocaleString('pt-BR')}`,
    `› Privado: ${stats.private.toLocaleString('pt-BR')}`,
    ``,
    `*👥 Grupos Conectados:* ${groupsCount}`,
    `*👤 Usuários Registrados:* ${usersCount}`,
    ``,
    `*🖥️ Hardware*`,
    `› CPU: ${cpu0?.model ?? 'N/A'}`,
    `› Cores: ${cores.length} × ${cpu0?.speed ?? 0} MHz | Uso: ${cpuPct}%`,
    `› SO: ${osType()} ${osVersion()} (${arch()})`,
    ``,
    `*💾 Memória*`,
    `› RAM Total: ${formatBytes(total)} | Usada: ${formatBytes(used)} ` +
      `(${Math.round((used / total) * 100)}%) | Livre: ${formatBytes(free)}`,
    `› Heap: ${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)} (${heapPct}%)`,
    `› RSS: ${formatBytes(mem.rss)}`,
    ``,
    `*⏱️ Uptime*`,
    `› Bot: ${procUp.overall}`,
    `› Sistema: ${sysUp.overall}`,
  ];

  // Dados sensíveis (hostname, PID, kernel, IPs locais), só com `--private` e para o owner.
  if (isPrivate) {
    let hostName = 'N/A';
    try { hostName = hostname(); } catch { /* ignore */ }
    const nets = networkInterfaces();
    const localIPs = orElse(Object.values(nets)
      .flat()
      .filter((n) => n != null && !n.internal && n.family === 'IPv4')
      .map((n) => n!.address)
      .slice(0, 2)
      .join(', '), 'N/A');

    lines.push(
      ``,
      `*🔒 Detalhes privados (--private)*`,
      `› Kernel: ${release()} | ${osPlatform()}`,
      `› Hostname: ${hostName}`,
      `› PID: ${process.pid} | Arch: ${process.arch}`,
      `› IPs Locais: ${localIPs}`,
      `_Visível só pro owner — cuidado ao printar isso._`,
    );
  }

  if (includeSecret) {
    const safeEnv = Object.entries(process.env)
      .filter(([k, v]) =>
        v != null &&
        !['PASSWORD', 'SECRET', 'TOKEN', 'KEY', 'PASS', 'PRIVATE', 'AUTH']
          .some((s) => k.toUpperCase().includes(s)),
      )
      .slice(0, 20)
      .map(([k, v]) => `  \`${k}\`=${v}`)
      .join('\n');
    lines.push(``, `*🌐 ENV (20 seguros, sensíveis omitidos):*`, safeEnv);
  }

  lines.push('', `_Medido às ${new Date().toLocaleString('pt-BR')}_`);
  return lines.join('\n');
}

async function handleDb(ctx: CommandContext): Promise<void> {
  const { message, session, sql, i18n } = ctx;

  const results: Record<string, string> = {};
  for (const [name, db] of [
    ['general',   sql.general]     as const,
    ['dialogues', sql.dialoguesDb] as const,
    ['extras',    sql.extras]      as const,
  ]) {
    try {
      await db.queryOne('SELECT 1 AS ok');
      results[name] = '✅ OK';
    } catch (err) {
      results[name] = `❌ ${String(err).slice(0, 50)}`;
    }
  }

  await session.reply(message, i18n.t('command.health.db', {
    general:   results['general']   ?? '?',
    dialogues: results['dialogues'] ?? '?',
    extras:    results['extras']    ?? '?',
  }));
}

async function handleMem(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const mem = memoryUsage();

  await session.reply(message, i18n.t('command.health.memory', {
    heap:     formatBytes(mem.heapUsed),
    heapMax:  formatBytes(mem.heapTotal),
    rss:      formatBytes(mem.rss),
    external: formatBytes(mem.external),
    arrayBuf: formatBytes(mem.arrayBuffers),
  }));
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, argl, session, perms, logger, sql, i18n } = ctx;

  const enterMs        = performance.now();
  const msgTimestampMs = message.timestamp > 0 ? message.timestamp : Date.now();
  const networkMs      = Math.max(0, Date.now() - msgTimestampMs);
  const isOwner        = perms.isOwner(message.sender.id);
  const permLevel      = await perms.getLevel(message.sender.id).catch(() => ({ isModerator: false }));
  const isMod          = permLevel.isModerator;

  // Flags são aceitas em qualquer posição.
  const flags = argl.map((a) => a.replace(/^-+/, ''));
  const has = (name: string): boolean => flags.includes(name);

  if (has('help') || has('ajuda')) {
    const helpText = await getDialogue(sql, i18n, 'ping', 'help', 'command.ping.help');
    await session.reply(message, helpText);
    return;
  }

  if (has('status') || has('saude') || has('saúde') || has('uptime')) {
    await handleStatus(ctx, isOwner || isMod);
    return;
  }

  if (has('info') || has('sistema') || has('bot') || has('botinfo')) {
    await handleInfo(ctx);
    return;
  }

  if ((has('db') || has('database') || has('banco')) && isOwner) {
    await handleDb(ctx);
    return;
  }

  if ((has('mem') || has('memory') || has('memoria')) && isOwner) {
    await handleMem(ctx);
    return;
  }

  // `--private` é ignorado para quem não é owner.
  const wantsPrivate = has('private') && isOwner;

  if (has('watch') && isOwner) {
    const nArg       = args.find((a) => /^\d+$/.test(a));
    const watchTimes = Math.min(10, Math.max(1, orElse(parseInt(nArg ?? '3', 10), 3)));
    const includeSecret = has('secret');

    const [groupsRow, usersRow] = await Promise.all([
      sql.general.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM groups').catch(() => null),
      sql.general.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM users').catch(() => null),
    ]);
    const groupsCount = String(groupsRow?.count ?? '?');
    const usersCount  = String(usersRow?.count  ?? '?');

    const placeholderId = await session.reply(message, i18n.t('command.ping.watch_starting', {
      bot: session.botName ?? 'Íris', n: String(watchTimes),
    })).catch(() => '');
    const ref = placeholderId !== '' ? editableRef(message.chat.id, placeholderId) : null;

    for (let i = 0; i < watchTimes; i++) {
      if (i > 0) await new Promise<void>((r) => setTimeout(r, 5_000));

      // Cada rodada mede a própria latência (tempo para editar a mensagem),
      // sem somar os 5s de espera das rodadas anteriores.
      const roundStart   = performance.now();
      const stats        = await getMessageStats(sql);
      const roundNet      = i === 0 ? networkMs : 0; // só a 1ª rodada tem uma mensagem real recebida como referência
      const roundHandler  = Math.max(1, Math.round(performance.now() - roundStart));
      const text = buildFullText(
        ctx, roundNet, roundHandler, roundNet + roundHandler,
        includeSecret, wantsPrivate, stats, groupsCount, usersCount,
        { round: i + 1, of: watchTimes },
      );
      await sendOrEdit(ctx, ref, text);
    }
    logger.info('Ping watch finalizado', { watchTimes, private: wantsPrivate });
    return;
  }

  if ((has('full') || has('completo') || has('secret') || has('show')) && (isOwner || isMod)) {
    const includeSecret = has('secret') && isOwner; // ENV dump continua estritamente owner-only
    const t0  = performance.now();
    const [stats, groupsRow, usersRow] = await Promise.all([
      getMessageStats(sql),
      sql.general.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM groups').catch(() => null),
      sql.general.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM users').catch(() => null),
    ]);
    const hMs = Math.round(performance.now() - t0);
    const text = buildFullText(
      ctx, networkMs, hMs, networkMs + hMs,
      includeSecret, wantsPrivate, stats,
      String(groupsRow?.count ?? '?'), String(usersRow?.count ?? '?'),
    );
    await session.reply(message, text);
    return;
  }

  logger.debug('Ping simples', { networkMs });
  await handleSimple(ctx, networkMs, enterMs);
}

export const meta = {
  name:          'ping',
  aliases:       [
    'ping', 'latency', 'pong', 'latencia',
    'status', 'saude', 'uptime',
    'info', 'sistema', 'bot', 'botinfo',
    'health', 'diagnostico', 'sysinfo',
  ],
  description:   'Diagnóstico unificado: latência, status, info, saúde e hardware.',
  requiredLevel: 'user' as const,
  usage:         '!ping | info | status | full | db | mem | secret | watch [n] | full --private',
  category:      'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
