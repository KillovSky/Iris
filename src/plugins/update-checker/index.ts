// Verificação de atualizações.

import { readFile }          from 'node:fs/promises';
import { join }              from 'node:path';
import { BasePlugin }        from '../base-plugin.js';
import { pluginSettings }    from '../../utils/plugin-config.js';
import type { PluginContext } from '../../contracts/plugin.js';

export interface IUpdateChecker {
  /** Força uma verificação imediata e retorna resultado. */
  checkNow(): Promise<UpdateResult>;
  /** Última versão encontrada (null se nunca verificou). */
  getLastResult(): UpdateResult | null;
}

export interface UpdateResult {
  readonly current:   string;
  readonly latest:    string | null;
  readonly hasUpdate: boolean;
  readonly url:       string | null;
  readonly checkedAt: number;
}

/**
 * `true` se `latest` é uma versão MAIOR que `current` (comparação numérica por partes, ignorando
 * sufixos como `-beta`).
 */
export function isNewerVersion(latest: string, current: string): boolean {
  const parts = (v: string): number[] => v.trim().replace(/^v/i, '').split(/[-+]/)[0]!.split('.').map((n) => Number.parseInt(n, 10));
  const a = parts(latest);
  const b = parts(current);
  if (a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

export class UpdateCheckerPlugin extends BasePlugin implements IUpdateChecker {
  readonly meta = {
    id:           'iris/update-checker',
    version:      '2.2.0',
    description:  'Verifica novas versões da Íris no GitHub periodicamente',
    dependencies: [] as string[],
  } as const;

  #lastResult: UpdateResult | null = null;
  #timer:      NodeJS.Timeout | null = null;
  #rootPath    = '';
  #intervalMs  = 3_600_000; // 1 hora padrão
  #repoUrl     = 'https://raw.githubusercontent.com/KillovSky/Iris/main/package.json';
  #enabled     = true;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    ctx.services.register('iris/update-checker', this);
    this.#rootPath   = (ctx as Partial<typeof ctx>).rootPath ?? process.cwd();
    // Config do plugin (`plugins["iris/update-checker"]`), com a chave antiga `updateChecker.*` como reserva.
    const own = pluginSettings(ctx, 'iris/update-checker') as { intervalMs?: unknown; enabled?: unknown; repoUrl?: unknown };
    const old = {
      intervalMs: ctx.rawConfig.get<number>('updateChecker.intervalMs'),
      enabled:    ctx.rawConfig.get<boolean>('updateChecker.enabled'),
      repoUrl:    ctx.rawConfig.get<string>('updateChecker.repoUrl'),
    };
    this.#intervalMs = [own.intervalMs, old.intervalMs].find((v): v is number => typeof v === 'number' && v >= 60_000) ?? this.#intervalMs;
    this.#enabled    = [own.enabled, old.enabled].find((v): v is boolean => typeof v === 'boolean') ?? this.#enabled;
    this.#repoUrl    = [own.repoUrl, old.repoUrl].find((v): v is string => typeof v === 'string' && v.startsWith('http')) ?? this.#repoUrl;
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    if (!this.#enabled) return;

    // Verificação inicial sem bloquear a inicialização: sem internet isso leva até 8 s.
    void this.checkNow().then((result) => {
      if (result.hasUpdate) {
        ctx.logger.warn('update-checker.new-version', {
          current: result.current,
          latest:  result.latest ?? '?',
          url:     result.url ?? '',
        });
      } else {
        ctx.logger.info('update-checker.up-to-date', { version: result.current });
      }
    }).catch(() => undefined);

    // Verificação periódica
    this.#timer = setInterval(() => {
      void this.checkNow().then(r => {
        if (r.hasUpdate) {
          ctx.logger.warn('update-checker.new-version', {
            current: r.current, latest: r.latest ?? '?', url: r.url ?? '',
          });
        }
      }).catch(() => undefined);
    }, this.#intervalMs);
    this.#timer.unref();
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    if (this.#timer != null) { clearInterval(this.#timer); this.#timer = null; }
  }

  // Interface pública

  async checkNow(): Promise<UpdateResult> {
    let current = '0.0.0';

    try {
      const pkgRaw = await readFile(join(this.#rootPath, 'package.json'), 'utf-8');
      current = (JSON.parse(pkgRaw) as { version?: string }).version ?? '0.0.0';
    } catch { /* package.json ilegível - continuar */ }

    try {
      // Usar fetch nativo (Node.js ≥ 18) com timeout via AbortController
      const ac  = new AbortController();
      const tid = setTimeout(() => { ac.abort(); }, 8_000);
      const res = await fetch(this.#repoUrl, { signal: ac.signal });
      clearTimeout(tid);

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const remote = await res.json() as { version?: string; homepage?: string };
      const latest = remote.version ?? null;

      this.#lastResult = {
        current,
        latest,
        hasUpdate: latest != null && isNewerVersion(latest, current),
        url:       remote.homepage ?? null,
        checkedAt: Date.now(),
      };
    } catch {
      // Sem internet ou repositório offline - não derrubar o bot
      this.#lastResult = { current, latest: null, hasUpdate: false, url: null, checkedAt: Date.now() };
    }

    return this.#lastResult;
  }

  getLastResult(): UpdateResult | null {
    return this.#lastResult;
  }
}
