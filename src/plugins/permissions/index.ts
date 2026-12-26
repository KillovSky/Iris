// Plugin de sistema de permissões da Íris.

import { parseConfig } from '../../utils/config.js';

import { BasePlugin }        from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { ISqlPlugin }   from '../sql/index.js';
import type { BaseEvent }    from '../../contracts/event-bus.js';

/** Extrai apenas o user part de um JID, ignorando servidor, device e agente. */
function jidUserPart(jid: string): string {
  const at      = jid.indexOf('@');
  const raw     = at >= 0 ? jid.slice(0, at) : jid;
  const noAgent = raw.split('_')[0] ?? raw;
  return (noAgent.split(':')[0] ?? noAgent);
}

/** Nível de permissão de um usuário no sistema. */
export type PermissionLevel = 'banned' | 'user' | 'vip' | 'moderator' | 'owner';

const LEVEL_PRIORITY: Record<PermissionLevel, number> = {
  banned:   -1,
  user:      0,
  vip:       1,
  moderator: 2,
  owner:     3,
};

export interface PermissionResult {
  readonly userId:      string;
  readonly level:       PermissionLevel;
  readonly isBanned:    boolean;
  readonly isVip:       boolean;
  readonly isModerator: boolean;
  readonly isOwner:     boolean;
}

export interface PermissionChangedEvent extends BaseEvent {
  readonly type:   'permissions:changed';
  readonly userId: string;
  readonly from:   PermissionLevel;
  readonly to:     PermissionLevel;
}

/** Interface exposta pelo PermissionsPlugin. */
export interface IPermissions {
  /** Retorna o nível de permissão de um usuário. */
  getLevel(userId: string, server?: string): Promise<PermissionResult>;

  /** Verifica se o usuário tem no mínimo o nível especificado. */
  hasLevel(userId: string, level: PermissionLevel, server?: string): Promise<boolean>;

  /** Invalida o cache de permissão de um usuário. */
  invalidate(userId: string): void;

  /** Verifica se um ID é owner configurado. */
  isOwner(userId: string): boolean;
}

interface CachedPermission {
  readonly result:    PermissionResult;
  readonly expiresAt: number;
}

/** Apenas configurações locais do plugin - owners vêm do config global (chave 'owner'). */
interface PermissionsConfig {
  /** TTL do cache de permissão em ms. */
  cacheTtlMs?: number;
}

/** Plugin de permissões da Íris. */
export class PermissionsPlugin extends BasePlugin implements IPermissions {
  readonly meta = {
    id:           'iris/permissions',
    version:      '2.0.0',
    description:  'Sistema de permissões por nível de usuário',
    dependencies: ['iris/sql'] as string[],
  } as const;

  readonly #cache = new Map<string, CachedPermission>();
  #owners:     Set<string>   = new Set();
  #cacheTtlMs: number        = 30_000;
  #sql:        ISqlPlugin | null = null;

  // IPermissions

  async getLevel(userId: string, server = 'default'): Promise<PermissionResult> {
    this.#assertReady();

    const cached = this.#cache.get(userId);
    if (cached != null && Date.now() < cached.expiresAt) return cached.result;

    // Owners verificados em memória - nunca dependem do banco.
    // jidOwnerMatch: compara apenas o prefixo numérico/alfanumérico do JID,
    // ignorando servidor (@s.whatsapp.net vs @lid vs @c.us) e device suffix (:N).
    if (this.#isOwnerJid(userId)) {
      return this.#cacheAndReturn(userId, {
        userId, level: 'owner',
        isBanned: false, isVip: true, isModerator: true, isOwner: true,
      });
    }

    const user = await this.#sql!.users.findById(userId, server);

    const isBanned    = (user?.ban       ?? 0) === 1;
    const isVip       = (user?.vip       ?? 0) === 1;
    const isModerator = (user?.moderator ?? 0) === 1;

    let level: PermissionLevel = 'user';
    if (isBanned)         level = 'banned';
    else if (isModerator) level = 'moderator';
    else if (isVip)       level = 'vip';

    return this.#cacheAndReturn(userId, {
      userId, level, isBanned, isVip, isModerator, isOwner: false,
    });
  }

  async hasLevel(userId: string, required: PermissionLevel, server = 'default'): Promise<boolean> {
    const { level } = await this.getLevel(userId, server);
    if (level === 'banned') return false;
    return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[required];
  }

  invalidate(userId: string): void {
    this.#cache.delete(userId);
  }

  isOwner(userId: string): boolean {
    return this.#isOwnerJid(userId);
  }

  /**
   * Comparação JID-safe: ignora servidor (@s.whatsapp.net vs @lid vs @c.us) e sufixos de device (:N) e
   * agente (_N).
   */
  #isOwnerJid(userId: string): boolean {
    const user = jidUserPart(userId);
    for (const owner of this.#owners) {
      if (jidUserPart(owner) === user) return true;
    }
    return false;
  }

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    // cacheTtlMs: configuração local do plugin (não existe no schema global)
    const { config: cfg } = parseConfig<PermissionsConfig>(ctx.config, { cacheTtlMs: 30_000 });
    this.#cacheTtlMs = cfg.cacheTtlMs ?? 30_000;

    // Owners: lê a chave 'owner' (singular, na raiz) do config global via rawConfig.
    const rawOwners = ctx.rawConfig.get('owner');
    this.#owners    = new Set(Array.isArray(rawOwners) ? (rawOwners as string[]) : []);

    // Obtém referência ao SqlPlugin via ServiceRegistry (sem setter injection)
    this.#sql = ctx.services.get<ISqlPlugin>('iris/sql');

    if (this.#owners.size === 0) {
      // Sem nenhum owner configurado, ninguém tem acesso administrativo ao
      // bot - provavelmente um erro de configuração (chave 'owner' ausente
      // ou vazia em config.json), não um estado válido intencional.
      ctx.logger.warn('Nenhum owner configurado — comandos administrativos ficarão inacessíveis.', {
        dica: "Defina a chave 'owner' em config.json com os JIDs dos administradores.",
      });
    } else {
      ctx.logger.info('Permissões inicializadas.', {
        owners:     this.#owners.size,
        cacheTtlMs: this.#cacheTtlMs,
      });
    }
  }

  protected override async onDispose(): Promise<void> {
    this.#cache.clear();
    this.#sql = null;
  }

  // Privado

  #cacheAndReturn(userId: string, result: PermissionResult): PermissionResult {
    this.#cache.set(userId, { result, expiresAt: Date.now() + this.#cacheTtlMs });
    return result;
  }

  #assertReady(): void {
    if (this.#sql == null) {
      throw new Error('PermissionsPlugin: SqlPlugin não disponível.');
    }
  }
}