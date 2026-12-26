// Plugin de lançamento da Íris - pré-verificação e exibição de banner.

import { parseConfig } from '../../utils/config.js';

import { BasePlugin }        from '../base-plugin.js';
import { DependencyChecker } from './checker.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { ProgramDefinition } from './checker.js';

interface LauncherConfig {
  showBanner?:              boolean;  // Padrão: true
  minNodeVersion?:          string;   // Padrão: '20.0.0'
  extraPrograms?:           ProgramDefinition[];
  tolerateMissingOptional?: boolean;
}

/** Plugin de lançamento - primeiro a executar no boot da Íris. */
export class LauncherPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/launcher',
    version:      '2.0.0',
    description:  'Verificação de pré-requisitos e banner de inicialização',
    dependencies: [] as string[],
  } as const;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: cfg } = parseConfig<LauncherConfig>(ctx.config, { showBanner: true, minNodeVersion: '20.0.0', extraPrograms: [], tolerateMissingOptional: false });

    this.#checkNodeVersion(cfg.minNodeVersion ?? '20.0.0', ctx);

    const checker = new DependencyChecker(cfg.extraPrograms);
    const result  = await checker.check();

    if (!result.ok) {
      process.stderr.write(checker.formatReport(result));
      throw new Error(`Dependências obrigatórias ausentes: ${result.missing.join(', ')}`);
    }

    const missingOptional = result.programs
      .filter((p) => !p.required && !p.exists)
      .map((p) => p.name);

    if (missingOptional.length > 0) {
      ctx.logger.warn('Dependências opcionais não encontradas.', {
        programs: missingOptional.join(', '),
      });
    }

    ctx.logger.info('Ambiente verificado.', {
      node:     result.system.nodeVersion,
      platform: `${result.system.platform}/${result.system.arch}`,
      memMb:    result.system.totalMemMb,
    });
  }

  #checkNodeVersion(minVersion: string, ctx: PluginContext): void {
    const current = process.versions.node;
    const [curMaj = 0, curMin = 0] = current.split('.').map(Number);
    const [reqMaj = 0, reqMin = 0] = minVersion.split('.').map(Number);

    const ok = curMaj > reqMaj || (curMaj === reqMaj && curMin >= reqMin);

    if (!ok) {
      throw new Error(`Node.js ${minVersion}+ é obrigatório. Versão atual: ${current}`);
    }

    ctx.logger.debug('Versão do Node.js validada.', { version: current, required: minVersion });
  }
}
