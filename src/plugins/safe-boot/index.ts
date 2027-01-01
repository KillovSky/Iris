// Plugin de boot seguro - detecta se a Íris foi encerrada de forma abrupta (Ctrl+C, kill -9, queda
// de energia, crash) na sessão anterior e emite aviso.

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync }          from 'node:fs';
import { join }                from 'node:path';
import { BasePlugin }          from '../base-plugin.js';
import type { PluginContext }  from '../../contracts/plugin.js';

export interface ISafeBoot {
  /** true se o boot anterior foi gracioso (false = crash detectado). */
  wasCleanShutdown(): boolean;
  /** Timestamp do último boot. */
  lastBootAt(): number;
}

interface BootState {
  running:    boolean;
  startedAt:  number;
  stoppedAt:  number | null;
  pid:        number;
  version:    string;
}

export class SafeBootPlugin extends BasePlugin implements ISafeBoot {
  readonly meta = {
    id:           'iris/safe-boot',
    version:      '2.2.0',
    description:  'Detecta desligamentos abruptos e emite aviso no próximo boot',
    dependencies: [] as string[],
  } as const;

  #statePath   = '';
  #cleanShutdown = true;
  #lastBootAt    = 0;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    ctx.services.register('iris/safe-boot', this);
    this.#statePath = join(ctx.rootPath, 'databases', '.boot-state.json');
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    // Ler estado anterior
    if (existsSync(this.#statePath)) {
      try {
        const raw   = await readFile(this.#statePath, 'utf-8');
        const state = JSON.parse(raw) as BootState;
        this.#lastBootAt = state.startedAt;

        if (state.running) {
          // Flag ainda setada = encerramento abrupto
          this.#cleanShutdown = false;
          ctx.logger.warn('safe-boot.unclean-shutdown', {
            lastPid:     state.pid,
            lastStarted: new Date(state.startedAt).toISOString(),
          });
        } else {
          this.#cleanShutdown = true;
          ctx.logger.info('safe-boot.clean-shutdown');
        }
      } catch {
        // Arquivo corrompido - tratar como boot limpo
        this.#cleanShutdown = true;
      }
    }

    // Escrever estado atual: rodando = true
    const now = Date.now();
    this.#lastBootAt = now;
    await this.#write({ running: true, startedAt: now, stoppedAt: null, pid: process.pid, version: process.version });
    ctx.logger.info('safe-boot.started', { pid: process.pid });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    // Shutdown gracioso - limpar flag
    await this.#write({
      running:   false,
      startedAt: this.#lastBootAt,
      stoppedAt: Date.now(),
      pid:       process.pid,
      version:   process.version,
    });
  }

  // Interface pública

  wasCleanShutdown(): boolean { return this.#cleanShutdown; }
  lastBootAt(): number        { return this.#lastBootAt; }

  // Interno

  async #write(state: BootState): Promise<void> {
    try {
      await writeFile(this.#statePath, JSON.stringify(state, null, 2), 'utf-8');
    } catch { /* não-crítico - log em produção */ }
  }
}
