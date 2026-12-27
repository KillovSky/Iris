// Plugin de gerenciamento de estado de conexão.

import { createWriteStream } from 'node:fs';
import { BasePlugin }        from '../base-plugin.js';
import { irisDisplay } from '../../core/display.js';
import { formatError } from '../../utils/error-format.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { EventSubscription, BaseEvent } from '../../contracts/event-bus.js';
import type {
  SessionQrEvent, SessionPairingCodeEvent,
  SessionConnectedEvent, SessionDisconnectedEvent,
} from '../session/contracts.js';
import { background } from '../../utils/background.js';

export interface ConnectionReadyEvent extends BaseEvent {
  readonly type:  'connection:ready';
  readonly botId: string;
}

export interface ConnectionLostEvent extends BaseEvent {
  readonly type:   'connection:lost';
  readonly reason: string;
}

// O QR é escrito direto no stdout, antes de o blessed assumir o terminal.

async function renderQrInTerminal(qr: string): Promise<void> {
  // Escreve um separador claro para o QR não ficar perdido entre outros logs
  const border = '═'.repeat(50);
  process.stdout.write(`\n╔${border}╗\n`);
  process.stdout.write(`║${'  ÍRIS — ESCANEIE O QR CODE NO WHATSAPP  '.padEnd(50)}║\n`);
  process.stdout.write(`╚${border}╝\n\n`);

  try {
    interface QrcodeMod { generate(s: string, opts: { small: boolean }): void; default?: QrcodeMod }
    // Usa o módulo como objeto para preservar o contexto de `this` interno.
    // qrcode-terminal depende de `this.error` em generate() - destruturar a
    // função quebra o binding e causa "bad rs block @ errorCorrectLevel:undefined".
    const qrcodeTerminal = await import('qrcode-terminal') as QrcodeMod;
    const mod = (qrcodeTerminal.default ?? qrcodeTerminal) as QrcodeMod | undefined;

    if (mod?.generate != null) {
      mod.generate(qr, { small: true });
      process.stdout.write('\n');
    } else {
      throw new Error('generate not found');
    }
  } catch {
    // Fallback: imprime o raw QR string (menos legível, mas funciona)
    process.stdout.write(`${qr}\n\n`);
    process.stdout.write(
      `⚠️  Instale qrcode-terminal para melhor visualização:\n` +
      `   npm install qrcode-terminal\n\n`,
    );
  }

  process.stdout.write(`${'─'.repeat(50)}\n`);
  process.stdout.write(`  Aguardando escaneamento…\n\n`);
}

function renderPairingCode(code: string): void {
  const border = '═'.repeat(28);
  process.stdout.write(
    `\n╔${border}╗\n` +
    `║  CÓDIGO DE PAREAMENTO ÍRIS     ║\n` +
    `║                                ║\n` +
    `║    ${code.padEnd(24)}║\n` +
    `║                                ║\n` +
    `╚${border}╝\n\n`,
  );
}

interface ConnectionConfig {
  showQr?:       boolean;       // Padrão: true
  qrOutputFile?: string | undefined;  // Opcional — salva QR em arquivo
  useDisplay?:   boolean;       // Padrão: true
  displayMode?:  'immediate' | 'post-qr' | 'classic'; // Padrão: post-qr
}

export class ConnectionPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/connection',
    version:      '1.1.0',
    description:  'Gerenciamento de estado de conexão e ciclo de vida da sessão',
    dependencies: ['iris/session'] as string[],
  } as const;

  readonly #subs: EventSubscription[] = [];

  /** true se o display já foi ativado nesta sessão */
  #displayActivated = false;

  protected override async onStart(ctx: PluginContext): Promise<void> {
    const cfg        = this.#readConfig(ctx);
    const showQr     = cfg.showQr     ?? true;
    const useDisplay = cfg.useDisplay ?? true;
    const displayMode = cfg.displayMode ?? 'post-qr';

    this.#subs.push(

      // QR Code
      ctx.eventBus.on<SessionQrEvent>('session:qr', async (event) => {
        ctx.logger.info('QR Code gerado — aguardando escaneamento.', { action: 'scan-whatsapp' });

        // No modo post-qr o display fica inativo durante o QR.
        if (showQr) {
          await renderQrInTerminal(event.qr);
        }

        if (cfg.qrOutputFile != null) {
          const ws = createWriteStream(cfg.qrOutputFile);
          ws.write(event.qr);
          ws.end();
          ctx.logger.info('QR salvo em arquivo.', { file: cfg.qrOutputFile });
        }
      }),

      // Pairing Code
      ctx.eventBus.on<SessionPairingCodeEvent>('session:pairing-code', (event) => {
        ctx.logger.info('Código de pareamento gerado.', { code: event.code });
        renderPairingCode(event.code);
      }),

      // Conectado
      ctx.eventBus.on<SessionConnectedEvent>('session:connected', async (event) => {
        ctx.logger.info('Conexão estabelecida.', { botId: event.botId, name: event.displayName });

        // Ativa o IrisDisplay agora, pós-QR
        // Só ativa uma vez por sessão. Em reconexão (#displayActivated=true),
        // o display já está rodando - apenas atualiza o status.
        if (useDisplay && displayMode !== 'classic' && displayMode === 'post-qr' && !this.#displayActivated) {
          this.#displayActivated = true;

          // Pequena pausa para o terminal limpar o QR antes de o blessed
          // tomar conta do stdout (evita artefatos visuais)
          await new Promise<void>((r) => setTimeout(r, 300));

          irisDisplay.init({ version: '2.1.0' });
          ctx.logger.info('IrisDisplay iniciado (pós-QR).', { displayMode });
        }

        irisDisplay.setStatus(`Conectado  ${event.displayName}`, event.botId);

        await ctx.eventBus.emit<ConnectionReadyEvent>({
          type: 'connection:ready', timestamp: Date.now(), botId: event.botId,
        });
      }),

      // Desconectado
      ctx.eventBus.on<SessionDisconnectedEvent>('session:disconnected', async (event) => {
        ctx.logger.warn('Sessão desconectada.', {
          reason: event.reason,
          willReconnect: event.willReconnect,
        });
        irisDisplay.setStatus(
          event.willReconnect
            ? `Reconectando…  ${event.reason}`
            : `Desconectado  ${event.reason}`,
        );
        if (!event.willReconnect) {
          await ctx.eventBus.emit<ConnectionLostEvent>({
            type: 'connection:lost', timestamp: Date.now(), reason: event.reason,
          });
        }
      }),
    );

    this.#registerShutdownHandlers(ctx);
    ctx.logger.info('Plugin de conexão ativo.', { displayMode, useDisplay });
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    this.#cleanup();
  }

  protected override async onDispose(): Promise<void> {
    this.#cleanup();
  }

  #cleanup(): void {
    for (const sub of this.#subs) sub.unsubscribe();
    this.#subs.length = 0;
  }

  #readConfig(ctx: PluginContext): ConnectionConfig {
    try {
      // Chaves globais: `ctx.config` é escopado ao plugin e não as contém.
      const raw = ctx.rawConfig;
      return {
        showQr:       raw.get<boolean>('showQr')      !== false,
        qrOutputFile: raw.get<string>('qrOutputFile'),
        useDisplay:   raw.get<boolean>('useDisplay')  !== false,
        displayMode:  raw.get<'immediate' | 'post-qr' | 'classic'>('displayMode') ?? 'post-qr',
      };
    } catch (e) {
      // Não deve acontecer em uso normal (rawConfig sempre disponível), mas se
      // acontecer os defaults aplicados mudam o comportamento de display do bot
      // silenciosamente - vale registrar para investigação.
      ctx.logger.warn('Não foi possível ler a configuração global de conexão — usando padrões.', { ...formatError(e) });
      return { showQr: true, useDisplay: true, displayMode: 'post-qr' };
    }
  }

  #registerShutdownHandlers(ctx: PluginContext): void {
    const shutdown = async (signal: string): Promise<void> => {
      ctx.logger.info('Sinal recebido — encerrando graciosamente.', { signal });
      try {
        irisDisplay.destroy();
        await ctx.eventBus.emit<ConnectionLostEvent>({
          type: 'connection:lost', timestamp: Date.now(), reason: signal,
        });
      } catch (e) {
        // Mesmo se o shutdown gracioso falhar, o processo precisa encerrar -
        // mas registramos o motivo para não mascarar bugs no ciclo de parada.
        ctx.logger.error('Erro durante o encerramento gracioso — finalizando mesmo assim.', {
          signal,
          ...formatError(e),
        });
      } finally {
        setTimeout(() => process.exit(0), 500);
      }
    };

    process.once('SIGTERM', () => { background(shutdown('SIGTERM')); });
    process.once('SIGINT',  () => { background(shutdown('SIGINT')); });
  }
}
