// Utilitário de acesso ao banco de diálogos para comandos e módulos.

import type { ISqlPlugin } from '../plugins/sql/index.js';
import type { II18n }      from '../contracts/i18n.js';

/** Busca uma resposta aleatória no banco de diálogos para uso em comandos/plugins. */
export async function getDialogue(
  sql:      ISqlPlugin,
  i18n:     II18n,
  category: string,
  trigger:  string,
  i18nKey:  string,
  vars:     Record<string, string> = {},
  lang    = 'pt-BR',
): Promise<string> {
  const raw  = await sql.dialogues.getPluginDialogue(category, trigger, lang).catch(() => null);
  const text = raw ?? i18n.t(i18nKey, vars);
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, v), text);
}

/** Atalho para resposta de "aguarde/processando". */
export async function waitReply(sql: ISqlPlugin, i18n: II18n): Promise<string> {
  return getDialogue(sql, i18n, 'extras', 'wait', 'extras.wait');
}

/** Atalho para resposta de "apenas grupos". */
export async function groupOnlyReply(sql: ISqlPlugin, i18n: II18n): Promise<string> {
  return getDialogue(sql, i18n, 'extras', 'onlygroups', 'extras.only_groups');
}

/** Atalho para resposta de erro genérico. */
export async function errorReply(sql: ISqlPlugin, i18n: II18n): Promise<string> {
  return getDialogue(sql, i18n, 'errors', 'fail', 'messaging.error');
}

/** Busca todas as respostas de uma categoria+trigger do banco de diálogos. */
export async function getAllDialogues(
  sql:      ISqlPlugin,
  category: string,
  trigger:  string | null = null,
  lang    = 'pt-BR',
): Promise<{ trigger: string; response: string }[]> {
  return sql.dialogues.getAllPluginDialogues(category, trigger, lang).catch(() => []);
}

/** Retorna os triggers distintos de uma categoria (ex: categorias da forca). */
export async function getCategoryTriggers(
  sql:      ISqlPlugin,
  category: string,
  lang    = 'pt-BR',
): Promise<string[]> {
  return sql.dialogues.getCategoryTriggers(category, lang).catch(() => []);
}

/** Pega uma resposta aleatória de um array de itens do banco. */
export function pickRandom<T>(arr: T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[Math.floor(Math.random() * arr.length)];
}
