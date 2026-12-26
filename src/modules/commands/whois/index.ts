// Ferramentas de rede.
//
//   !whois <ip>         → geolocalização e info do IP
//   !whois <domínio>    → DNS lookup + IP do host
//   !whois me           → IP público do bot/servidor
//   !ip <endereço>      → alias para lookup de IP
//   !dns <domínio>      → registros DNS (A, MX, NS, TXT)
//   !ping <host>        → latência HTTP (via fetch)
import { lookup as dnsLookup, resolve as dnsResolve } from 'node:dns/promises';
import type { CommandModule, CommandContext } from '../contracts.js';
import { getDialogue }                        from '../../../utils/dialogue.js';

const IP_RE     = /^(\d{1,3}\.){3}\d{1,3}$/;
const DOMAIN_RE = /^([a-z0-9-]+\.)+[a-z]{2,}$/i;

type RecordType = 'A' | 'MX' | 'NS' | 'TXT' | 'CNAME';

interface IpInfo {
  ip:           string;
  country:      string;
  country_code: string;
  city:         string;
  region:       string;
  lat:          string;
  lon:          string;
  org:          string;
  timezone:     string;
  isp:          string;
}

function ipInfoToVars(info: IpInfo): Record<string, string> {
  return { ...info };
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal:  AbortSignal.timeout(10_000),
      headers: { 'Accept': 'application/json' },
    });
    if (!res.ok) return null;
    return await res.json() as T;
  } catch { return null; }
}

async function ipInfo(ip: string): Promise<IpInfo | null> {
  const data = await fetchJson<Record<string, unknown>>(`https://ipwho.is/${ip}`);
  if (data == null || data['success'] === false) return null;
  return {
    ip:           (data['ip'] as string | undefined)            ?? ip,
    country:      (data['country'] as string | undefined)       ?? 'N/A',
    country_code: (data['country_code'] as string | undefined)  ?? '??',
    city:         (data['city'] as string | undefined)          ?? 'N/A',
    region:       (data['region'] as string | undefined)        ?? 'N/A',
    lat:          (data['latitude'] as number | undefined)?.toFixed(4)  ?? '0',
    lon:          (data['longitude'] as number | undefined)?.toFixed(4) ?? '0',
    org:          (data['connection'] as Record<string,string> | undefined)?.['org'] ?? (data['org'] as string | undefined) ?? 'N/A',
    timezone:     (data['timezone'] as Record<string,string> | undefined)?.['id'] ?? (data['timezone'] as string | undefined) ?? 'N/A',
    isp:          (data['connection'] as Record<string,string> | undefined)?.['isp'] ?? 'N/A',
  };
}

async function myPublicIp(): Promise<string | null> {
  const res = await fetchJson<{ ip?: string }>('https://api.ipify.org?format=json');
  return res?.ip ?? null;
}

async function dnsRecords(domain: string): Promise<string> {
  const types: RecordType[] = ['A', 'MX', 'NS', 'TXT', 'CNAME'];
  const lines: string[] = [];

  for (const type of types) {
    try {
      const recs = await dnsResolve(domain, type) as unknown[];
      if (recs.length === 0) continue;
      const formatted = recs.slice(0, 5).map((r) => {
        if (typeof r === 'string')  return `  • ${r}`;
        if (Array.isArray(r))       return `  • ${(r as string[]).join(' ')}`;
        const obj = r as Record<string, unknown>;
        return `  • ${(obj['exchange'] as string | undefined) ?? (obj['value'] as string | undefined) ?? JSON.stringify(obj)}`;
      });
      lines.push(`*${type}*\n${formatted.join('\n')}`);
    } catch { /* tipo sem registro */ }
  }

  return lines.length > 0 ? lines.join('\n\n') : '_Nenhum registro encontrado._';
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, perms } = ctx;
  const isOwner = perms.isOwner(message.sender.id);
  const cmd   = (message.command ?? 'whois').toLowerCase();
  const input = args.join(' ').trim().toLowerCase();

  if (input === "" || input === 'help' || input === '--help') {
    await session.reply(message, await getDialogue(sql, i18n, 'whois', 'help', 'command.whois.help'));
    return;
  }

  await session.reactWork(message, '🔍');

  // Meu IP público - APENAS DONO
  if (input === 'me' || input === 'eu' || input === 'meu') {
    if (!isOwner) {
      await session.reactWork(message, '❌');
      await session.reply(message, i18n.t('extras.owner_only'));
      return;
    }
    const publicIp = await myPublicIp();
    if (publicIp == null) {
      await session.reactWork(message, '❌');
      await session.reply(message, await getDialogue(sql, i18n, 'whois', 'error', 'command.whois.error'));
      return;
    }
    const info = await ipInfo(publicIp);
    const infoText = info != null
      ? i18n.t('command.whois.ip_result', ipInfoToVars(info))
      : `IP: ${publicIp}`;
    await session.reply(message, i18n.t('command.whois.my_ip', { ip: publicIp, info: infoText }));
    await session.reactWork(message, '✅');
    return;
  }

  // DNS lookup
  if (cmd === 'dns' || input.startsWith('dns ')) {
    const domain = input.replace(/^dns\s+/i, '').trim();
    if (!DOMAIN_RE.test(domain)) {
      await session.reactWork(message, '❌');
      await session.reply(message, await getDialogue(sql, i18n, 'whois', 'no_input', 'command.whois.no_input'));
      return;
    }
    try {
      const records = await dnsRecords(domain);
      await session.reply(message, i18n.t('command.whois.dns_result', { domain, records }));
      await session.reactWork(message, '✅');
    } catch (err) {
      logger.warn('whois: dns failed', { err: String(err) });
      await session.reactWork(message, '❌');
      await session.reply(message, await getDialogue(sql, i18n, 'whois', 'error', 'command.whois.error'));
    }
    return;
  }

  // IP direto
  if (IP_RE.test(input)) {
    const info = await ipInfo(input);
    if (info == null) {
      await session.reactWork(message, '❌');
      await session.reply(message, await getDialogue(sql, i18n, 'whois', 'error', 'command.whois.error'));
      return;
    }
    await session.reply(message, i18n.t('command.whois.ip_result', ipInfoToVars(info)));
    await session.reactWork(message, '✅');
    return;
  }

  // Domínio → resolve IP → info
  if (DOMAIN_RE.test(input)) {
    try {
      const addresses = await dnsLookup(input, { all: true });
      const ipAddr    = addresses[0]?.address;
      if (ipAddr == null) throw new Error('no address');

      const info    = await ipInfo(ipAddr);
      const records = await dnsRecords(input).catch(() => '_N/A_');

      const parts: string[] = [
        `🌐 *Domínio: ${input}*\n📡 IP Resolvido: ${ipAddr}`,
        '',
        info != null ? i18n.t('command.whois.ip_result', ipInfoToVars(info)) : '',
        '',
        i18n.t('command.whois.dns_result', { domain: input, records }),
      ];

      await session.reply(message, parts.filter(Boolean).join('\n'));
      await session.reactWork(message, '✅');
    } catch (err) {
      logger.warn('whois: domain lookup failed', { err: String(err) });
      await session.reactWork(message, '❌');
      await session.reply(message, await getDialogue(sql, i18n, 'whois', 'error', 'command.whois.error'));
    }
    return;
  }

  await session.reactWork(message, '❌');
  await session.reply(message, await getDialogue(sql, i18n, 'whois', 'no_input', 'command.whois.no_input'));
}

export const meta = {
  name:          'whois',
  aliases:       ['whois', 'ip', 'dns', 'nslookup', 'ipinfo', 'geoip', 'host'],
  description:   'Ferramentas de rede: geolocalização de IP, DNS lookup e resolução de domínios.',
  requiredLevel: 'owner',
  usage:         '!whois <ip|domínio|me> | !dns <domínio> | !ip <endereço>',
  category:      'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
export { handler };
