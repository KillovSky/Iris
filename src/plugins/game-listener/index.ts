// Intercepta mensagens comuns (sem prefixo) em grupos com jogo ativo.

import { BasePlugin }        from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';
import type { EventSubscription } from '../../contracts/event-bus.js';
import type { MessageReceivedEvent, ISession } from '../session/contracts.js';
import type { ISqlPlugin }   from '../sql/index.js';
import { background } from '../../utils/background.js';

export type GameAnswerHandler = (
  chatId:  string,
  userId:  string,
  answer:  string,
  extras:  Record<string, unknown>,
) => Promise<boolean>;

/** chatId → handler de verificação de resposta */
export const ACTIVE_GAME_HANDLERS = new Map<string, GameAnswerHandler>();

export class GameListenerPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/game-listener',
    version:      '2.2.0',
    description:  'Intercepta respostas de jogos em grupos sem necessidade de prefixo',
    dependencies: ['iris/session', 'iris/sql'] as string[],
  } as const;

  readonly #subs: EventSubscription[] = [];

  #session: ISession | null    = null;
  #sql:     ISqlPlugin | null  = null;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    this.#session = ctx.services.get<ISession>('iris/session');
    this.#sql     = ctx.services.get<ISqlPlugin>('iris/sql');
    ctx.logger.info('GameListener inicializado.');
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#subs.push(
      ctx.eventBus.on<MessageReceivedEvent>(
        'message:received',
        (e) => { background(this.#handle(e, ctx)); },
      ),
    );
    ctx.logger.info('GameListener ativo — escutando respostas de jogos.');
  }

  protected override async onStop(): Promise<void> {
    for (const s of this.#subs) s.unsubscribe();
    this.#subs.length = 0;
  }

  protected override async onDispose(): Promise<void> {
    this.#session = null;
    this.#sql     = null;
  }

  async #handle(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    const { message } = event;

    // Apenas grupos
    if (!message.chat.isGroup) return;

    const gameHandler = ACTIVE_GAME_HANDLERS.get(message.chat.id);
    if (gameHandler == null) return;

    const body = message.body?.trim() ?? '';
    if (body === "") return;

    // Ignora mensagens de comando (o dispatcher cuida delas)
    const prefix = message.prefix ?? '!';
    if (body.startsWith(prefix)) return;

    try {
      await gameHandler(
        message.chat.id,
        message.sender.id,
        body.toLowerCase(),
        { message, session: this.#session, sql: this.#sql, i18n: ctx.i18n },
      );
    } catch (err) {
      ctx.logger.warn('GameListener: erro ao processar resposta.', { err: String(err) });
    }
  }
}
