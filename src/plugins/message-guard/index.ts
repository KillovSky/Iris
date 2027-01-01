import type { PluginMeta } from '../../contracts/plugin.js';
// Guarda de segurança - bloqueia todo envio automático não requisitado por comando.
import type { PluginContext } from '../../contracts/plugin.js';
import { BasePlugin }        from '../base-plugin.js';

export type AutoMessageType =
  | 'level_up' | 'join_farewell' | 'antilink' | 'reminder'
  | 'mining' | 'giveaway' | 'poll' | 'afk_return' | 'quiz_timeout'
  // Autopilot (ver src/plugins/autopilot) - todas exigem opt-in explícito do
  // grupo (`groups.meta.autopilot.*`) além do masterEnable global.
  | 'auto_translate' | 'auto_transcribe' | 'auto_lottery' | 'alert' | 'auto_events';

const activeContexts = new Map<string, number>();

export class MessageGuard extends BasePlugin {
  override readonly meta: PluginMeta = {
    id:          'iris/message-guard',
    version:     '2.2.0',
    description: 'Bloqueia envios automáticos não solicitados.',
  };
  static readonly id = 'iris/message-guard';

  protected override async onInit(_ctx: PluginContext): Promise<void> {}
  protected override async onStop(_ctx: PluginContext): Promise<void> {
    activeContexts.clear();
  }

  static enterCommand(chatId: string): void {
    activeContexts.set(chatId, (activeContexts.get(chatId) ?? 0) + 1);
  }

  static exitCommand(chatId: string): void {
    const n = (activeContexts.get(chatId) ?? 1) - 1;
    if (n <= 0) activeContexts.delete(chatId);
    else        activeContexts.set(chatId, n);
  }

  static check(chatId: string, source: string): void {
    if (activeContexts.has(chatId)) return;
    throw new GuardBlockedError(chatId, source);
  }

  /**
   * `groups.meta.autopilot` é um objeto aninhado (`{ autoTranslate, ... }`), mas
   * `requestAllowedSend()` espera um mapa raso com as chaves usadas em `flagMap`.
   */
  static flattenAutopilotMeta(
    autopilotMeta: { autoTranslate?: boolean; autoTranscribe?: boolean; autoLottery?: boolean; alerts?: boolean; autoEvents?: boolean } | undefined,
  ): Record<string, unknown> {
    return {
      autopilot_autoTranslate:  autopilotMeta?.autoTranslate  ?? false,
      autopilot_autoTranscribe: autopilotMeta?.autoTranscribe ?? false,
      autopilot_autoLottery:    autopilotMeta?.autoLottery    ?? false,
      autopilot_alerts:         autopilotMeta?.alerts         ?? false,
      autopilot_autoEvents:     autopilotMeta?.autoEvents     ?? false,
    };
  }

  static isBlocked(chatId: string): boolean {
    return !activeContexts.has(chatId);
  }

  /**
   * Usado por automações: retorna true APENAS se o tipo de notificação estiver explicitamente
   * habilitado nas config do grupo.
   */
  static requestAllowedSend(
    chatId:   string,
    type:     AutoMessageType,
    groupCfg: Record<string, unknown> | null,
  ): boolean {
    if (activeContexts.has(chatId)) return true;
    if (groupCfg == null) return false;

    if (MessageGuard.#isWithinQuietHours(groupCfg['quietHours'])) return false;

    const flagMap: Record<AutoMessageType, string> = {
      level_up:     'announce_level_up',
      join_farewell: 'announce_join_leave',
      antilink:     'antilink',
      reminder:     'reminders_enabled',
      mining:       'mining_auto',
      giveaway:     'giveaway_auto_end',
      poll:         'poll_auto_end',
      afk_return:   'afk_announce',
      quiz_timeout: 'quiz_auto_timeout',
      auto_translate:  'autopilot_autoTranslate',
      auto_transcribe: 'autopilot_autoTranscribe',
      auto_lottery:    'autopilot_autoLottery',
      alert:           'autopilot_alerts',
      auto_events:     'autopilot_autoEvents',
    };

    const col = flagMap[type];
    return col !== "" ? Boolean(groupCfg[col]) : false;
  }

  /** Checa `groups.meta.quietHours` (setado via `!naoperturbe`). */
  static #isWithinQuietHours(raw: unknown): boolean {
    if (raw == null || typeof raw !== 'object') return false;
    const q = raw as { enabled?: boolean; startHour?: number; endHour?: number };
    if (q.enabled !== true || typeof q.startHour !== 'number' || typeof q.endHour !== 'number') return false;

    const hour = new Date().getHours();
    return q.startHour <= q.endHour
      ? hour >= q.startHour && hour < q.endHour
      : hour >= q.startHour || hour < q.endHour;
  }
}

export class GuardBlockedError extends Error {
  constructor(
    public readonly chatId:  string,
    public readonly source:  string,
  ) {
    super(
      `[MessageGuard] Bloqueado: ${chatId} | origem: ${source} | fora de contexto de comando`,
    );
    this.name = 'GuardBlockedError';
  }
}
