/** MeuPlugin - template de plugin para a Íris. */

import { BasePlugin }         from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';

// INTERFACE PÚBLICA
// Outros plugins e comandos usam esta interface para chamar seu plugin.
// Defina aqui os métodos que você quer expor.
export interface IMeuPlugin {
  /** Retorna uma saudação personalizada. */
  saudar(nome: string): string;

  /** Retorna estatísticas do plugin. */
  getStats(): { chamadas: number; iniciadoEm: number };
}

// IMPLEMENTAÇÃO DO PLUGIN
export class MeuPlugin extends BasePlugin implements IMeuPlugin {

  // Metadados - identificam e descrevem este plugin para o Kernel
  readonly meta = {
    // ID único. Convenção: 'iris/nome-do-plugin'
    id: 'iris/meu-plugin',

    // Versão semântica: MAJOR.MINOR.PATCH
    version: '2.2.0',

    // Descrição do que este plugin faz
    description: 'Template de plugin - substitua por uma descrição real',

    // IDs dos plugins que devem estar iniciados ANTES deste.
    // Se seu plugin usa o banco de dados, coloque 'iris/sql' aqui.
    dependencies: [] as string[],
  } as const;

  // Estado interno
  // Variáveis privadas que só este plugin acessa.
  // Use '#' na frente para torná-las verdadeiramente privadas (JavaScript nativo).

  /** Contador de chamadas ao método saudar(). */
  #chamadas = 0;

  /** Timestamp de quando o plugin foi iniciado. */
  #iniciadoEm = 0;

  /** Timer de exemplo (para mostrar como cancelar no stop). */
  #timer: NodeJS.Timeout | null = null;

  /** Subscription de evento (para mostrar como cancelar no stop). */
  #sub: { unsubscribe(): void } | null = null;

  // Ciclo de vida
  // Estes 4 métodos são chamados pelo Kernel automaticamente.
  // ORDEM: onInit → onStart → [o plugin fica rodando] → onStop → onDispose

  /** onInit - registrar serviços e validar configuração. */
  protected override async onInit(ctx: PluginContext): Promise<void> {
    // Registrar no ServiceRegistry para que outros possam acessar via:
    // ctx.indexer.service<IMeuPlugin>('iris/meu-plugin')
    ctx.services.register('iris/meu-plugin', this);

    // Ler configuração (opcional)
    // const apiKey = ctx.config.get<string>('meuPlugin.apiKey');
    // if (!apiKey) ctx.logger.warn('meu-plugin.sem-api-key');

    ctx.logger.info('meu-plugin.init');
  }

  /** onStart - iniciar I/O, conexões, timers, subscriptions de eventos. */
  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#iniciadoEm = Date.now();

    // Exemplo: escutar um evento do sistema
    // O Kernel vai cancelar esta subscription automaticamente se você chamar
    // sub.unsubscribe() no onStop.
    this.#sub = ctx.eventBus.on('iris/session.message', (event) => {
      // processar cada mensagem recebida
      ctx.logger.debug('meu-plugin.mensagem-recebida', { event });
    });

    // Exemplo: timer periódico (a cada 5 minutos)
    this.#timer = setInterval(() => {
      ctx.logger.info('meu-plugin.tick', { chamadas: this.#chamadas });
    }, 5 * 60 * 1000);

    ctx.logger.info('meu-plugin.started');
  }

  /** onStop - parar I/O, cancelar timers, fazer flush. */
  protected override async onStop(_ctx: PluginContext): Promise<void> {
    // IMPORTANTE: cancele tudo aqui para evitar vazamento de memória

    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }

    if (this.#sub) {
      this.#sub.unsubscribe();
      this.#sub = null;
    }
  }

  /** onDispose - liberar recursos finais. */
  protected override async onDispose(_ctx: PluginContext): Promise<void> {
    // Ex: fechar conexão com banco externo
    // await this.#db?.close();
  }

  // Métodos públicos (a interface IMeuPlugin)
  // Estes são os métodos que outros comandos e plugins chamam via Indexer.

  /** Retorna uma saudação personalizada. */
  saudar(nome: string): string {
    this.#chamadas++;
    return `Olá, ${nome}! 👋`;
  }

  /** Retorna estatísticas internas do plugin. */
  getStats(): { chamadas: number; iniciadoEm: number } {
    return {
      chamadas:   this.#chamadas,
      iniciadoEm: this.#iniciadoEm,
    };
  }
}

// PRÓXIMOS PASSOS:
//
//  1. Registre em src/bootstrap.ts:
//     import { MeuPlugin } from './plugins/meu-plugin/index.js';
//     kernel.register(new MeuPlugin());
//
//  2. Use em qualquer comando:
//     import type { IMeuPlugin } from '../../plugins/meu-plugin/index.js';
//     const plugin = ctx.indexer.service<IMeuPlugin>('iris/meu-plugin');
//     const saudacao = plugin.saudar(ctx.message.pushName ?? 'Visitante');
//     await ctx.session.reply(ctx.message, saudacao);
//
//  3. Rode: npm run typecheck
