// Utilitários para exibir JIDs do WhatsApp de forma legível.

/** Extrai apenas a parte numérica de um JID. */
export function jidToNumber(jid: string): string {
  const at      = jid.indexOf('@');
  const raw     = at >= 0 ? jid.slice(0, at) : jid;
  const noAgent = raw.split('_')[0] ?? raw;
  return (noAgent.split(':')[0] ?? noAgent).replace(/\D/g, '');
}

/** Detecta o tipo de JID. */
export function jidType(jid: string): 'user' | 'group' | 'broadcast' | 'lid' | 'unknown' {
  if (jid.endsWith('@s.whatsapp.net')) return 'user';
  if (jid.endsWith('@c.us'))           return 'user';
  if (jid.endsWith('@g.us'))           return 'group';
  if (jid.endsWith('@broadcast'))      return 'broadcast';
  if (jid.endsWith('@lid'))            return 'lid';
  return 'unknown';
}

/** Formata um JID para exibição amigável ao usuário. */
export function formatJid(jid: string, groupName?: string): string {
  const type = jidType(jid);

  switch (type) {
    case 'user':
    case 'lid': {
      const number = jidToNumber(jid);
      return number !== "" ? `wa.me/${number}` : 'usuário';
    }
    case 'group': {
      const id = jidToNumber(jid);
      return groupName ?? `Grupo #${id.slice(0, 6)}`;
    }
    default:
      return jid.split('@')[0] ?? jid;
  }
}

/** Formata para menção no WhatsApp (@número sem domínio). */
export function formatMention(jid: string): string {
  return `@${jidToNumber(jid)}`;
}

/** Formata lista de JIDs para exibição. */
export function formatJidList(jids: string[], groupNames?: Map<string, string>): string {
  return jids
    .map((j) => formatJid(j, groupNames?.get(j)))
    .join(', ');
}

/** Normaliza JID para comparação/persistência consistente. */
export function normalizeJid(jid: string): string {
  const at  = jid.indexOf('@');
  if (at < 0) return jid;
  const raw = jid.slice(0, at);
  const srv = jid.slice(at + 1);
  const num = (raw.split('_')[0] ?? raw).split(':')[0] ?? raw;
  return `${num}@${srv === 'c.us' ? 's.whatsapp.net' : srv}`;
}

/** Retorna apenas a parte numérica de um JID (sem @servidor e sem device). */
export function shortJid(jid: string): string {
  const at  = jid.indexOf('@');
  const raw = at >= 0 ? jid.slice(0, at) : jid;
  return (raw.split(':')[0] ?? raw).replace(/\D/g, '');
}