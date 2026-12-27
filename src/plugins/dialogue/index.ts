// Plugin de diálogo multi-idioma da Íris.

import { parseConfig } from '../../utils/config.js';
import { pluginSettings } from '../../utils/plugin-config.js';

import { BasePlugin }         from '../base-plugin.js';
import type { PluginContext }  from '../../contracts/plugin.js';
import type { EventSubscription } from '../../contracts/event-bus.js';
import type { ISession, MessageReceivedEvent } from '../session/contracts.js';
import type { ISqlPlugin }    from '../sql/index.js';
import {
  DIALOGUE_SCHEMA,
  DIALOGUE_QUERIES,
  DIALOGUE_SEEDS,
  PERSONALITY_SEEDS,
  SHOP_CATALOG_SEEDS,
  type PersonalitySeed,
  type DialogueSeed,
} from './schema.js';
import { GAME_SEEDS } from './game-seeds.js';
import { background } from '../../utils/background.js';

interface PersonalityRow extends PersonalitySeed {
  readonly lang:    string;
  readonly persona: string;
}

const RE_DIACRITICS   = /\p{M}/gu;
const RE_NON_ALPHANUM = /[^a-z0-9\s]/gu;
const RE_MULTI_SPACE  = /\s+/g;
const RE_JID_MENTION  = /@\S+/g;

function normalizeInput(text: string): string {
  return text
    .normalize('NFD')
    .replace(RE_DIACRITICS, '')
    .toLowerCase()
    .replace(RE_NON_ALPHANUM, '')
    .trim()
    .replace(RE_MULTI_SPACE, ' ');
}

function extractSearchText(body: string, prefix?: string): string {
  let text = prefix != null && body.startsWith(prefix) ? body.slice(prefix.length) : body;
  text = text.replace(RE_JID_MENTION, '').trim();
  return normalizeInput(text);
}

interface DialogueConfig {
  defaultLang?:      string;  // Padrão: 'pt-BR'
  persona?:          string;  // Padrão: 'default'
  useFts?:           boolean; // Padrão: true
  minInputLength?:   number;  // Padrão: 2
  /**
   * Conversa sozinha: responde a mensagens que não são comandos (sempre no privado; em grupo, conforme
   * `respondInGroups` e `groupResponseRate`).
   */
  autoRespond?:      boolean; // Padrão: false
  respondInGroups?:  boolean; // Padrão: true (só vale com autoRespond)
  groupResponseRate?: number; // Padrão: 0.3 (só vale com autoRespond)
}

/** Plugin de diálogo natural da Íris. */
export class DialoguePlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/dialogue',
    version:      '2.0.0',
    description:  'Respostas naturais multi-idioma via SQLite',
    dependencies: ['iris/sql', 'iris/session'] as string[],
  } as const;

  readonly #subs: EventSubscription[] = [];
  readonly #personalityCache = new Map<string, PersonalityRow>();
  #cfg: DialogueConfig = {};
  #sql: ISqlPlugin | null = null;

  // API pública (usada por outros plugins/comandos)

  async findResponse(text: string, lang: string, persona: string): Promise<string | null> {
    if (this.#sql == null) return null;
    const normalized = normalizeInput(text);
    if (normalized.length < (this.#cfg.minInputLength ?? 2)) return null;

    const exact = await this.#sql.dialogues.findResponse(normalized, lang, persona);
    if (exact != null) {
      await this.#sql.dialogues.incrementUses(exact.id);
      return exact.response;
    }

    if (this.#cfg.useFts !== false) {
      const fts = await this.#sql.dialogues.findFts(normalized, lang, persona);
      if (fts != null) {
        await this.#sql.dialogues.incrementUses(fts.id);
        return fts.response;
      }
    }

    return null;
  }

  async getPersonality(lang: string, persona: string): Promise<PersonalityRow | null> {
    const key    = `${lang}:${persona}`;
    const cached = this.#personalityCache.get(key);
    if (cached != null) return cached;

    if (this.#sql == null) return null;
    const row = await this.#sql.dialogues.getPersonality(lang, persona);
    if (row != null) {
      const typed = row as unknown as PersonalityRow;
      this.#personalityCache.set(key, typed);
      return typed;
    }
    return null;
  }

  interpolate(template: string, vars: Record<string, string | number>): string {
    return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const val = vars[key];
      return val !== undefined ? String(val) : `{{${key}}}`;
    });
  }

  // Ciclo de vida

  protected override async onInit(ctx: PluginContext): Promise<void> {
    const { config: dialogCfg } = parseConfig<DialogueConfig>(pluginSettings(ctx, 'iris/dialogue'), { defaultLang: 'pt-BR', persona: 'default', useFts: true, minInputLength: 2, autoRespond: false, respondInGroups: true, groupResponseRate: 0.3 });
    this.#cfg = dialogCfg;
    this.#sql = ctx.services.get<ISqlPlugin>('iris/sql');

    await this.#applySchema(ctx);
    await this.#seedIfEmpty(ctx);
    await this.#seedShopCatalogIfEmpty(ctx);
    await this.#seedNewCategoriesIfEmpty(ctx);

    ctx.logger.info('Plugin de diálogo inicializado.', {
      lang:    this.#cfg.defaultLang ?? 'pt-BR',
      persona: this.#cfg.persona     ?? 'default',
      fts:     this.#cfg.useFts      ?? true,
    });
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    this.#subs.push(
      ctx.eventBus.on<MessageReceivedEvent>(
        'message:received',
        (e) => { background(this.#handleMessage(e, ctx)); },
      ),
    );
    ctx.logger.info('Plugin de diálogo ativo.');
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    for (const s of this.#subs) s.unsubscribe();
    this.#subs.length = 0;
  }

  protected override async onDispose(): Promise<void> {
    this.#sql = null;
    this.#personalityCache.clear();
  }

  // Privado

  /** Busca resposta nos arquivos de locales como último fallback. */
  #findLocalesFallback(text: string, ctx: PluginContext): string | null {
    try {
      // Verifica se existe chave de diálogo no sistema i18n
      const key = `dialogue.responses.${text.slice(0, 30).replace(/\s+/g, '_')}`;
      const val = ctx.i18n.t(key);
      // i18n retorna a chave se não encontrar - verifica se foi encontrada
      return val !== key ? val : null;
    } catch { return null; }
  }

  async #handleMessage(event: MessageReceivedEvent, ctx: PluginContext): Promise<void> {
    if (this.#cfg.autoRespond !== true) return;

    const { message } = event;
    const body = message.body?.trim();
    if (body == null || body === '') return;
    if (message.isBot) return;
    if (message.prefix != null && message.prefix !== '' && body.startsWith(message.prefix)) return;   // é um comando

    const lang    = this.#cfg.defaultLang ?? 'pt-BR';
    const persona = this.#cfg.persona     ?? 'default';

    if (message.chat.isGroup) {
      if (this.#cfg.respondInGroups === false) return;
      if (Math.random() > (this.#cfg.groupResponseRate ?? 0.3)) return;
    }

    const searchText = extractSearchText(body, message.prefix);
    let response = await this.findResponse(searchText, lang, persona);

    // Fallback: se o DB não tem resposta, tenta no arquivo de locales
    response ??= this.#findLocalesFallback(searchText, ctx);

    if (response == null) return;

    const final = response
      .replace('{{name}}', message.sender.displayName ?? message.sender.id.replace(/@.*/, ''))
      .replace('{{lang}}', lang);

    await ctx.eventBus.emit({
      type: 'dialogue:respond', timestamp: Date.now(),
      chatId: message.chat.id, text: final, message,
    } as Parameters<typeof ctx.eventBus.emit>[0]);

    // O evento acima é só informativo: quem entrega a resposta é este plugin.
    try {
      await ctx.services.get<ISession>('iris/session').reply(message, final);
    } catch (err) {
      ctx.logger.warn('Diálogo: não consegui enviar a resposta.', { chatId: message.chat.id, error: String(err) });
    }
  }

  async #applySchema(ctx: PluginContext): Promise<void> {
    const repo = this.#sql!.dialogues;
    for (const sql of Object.values(DIALOGUE_SCHEMA)) {
      try { await repo.execute(sql); }
      catch (err) { ctx.logger.debug('Schema SQL ignorado.', { error: String(err) }); }
    }
  }

  async #seedIfEmpty(ctx: PluginContext): Promise<void> {
    const count = await this.#sql!.dialogues.queryOne<{ n: number }>('SELECT COUNT(*) as n FROM dialogues');
    if ((count?.n ?? 0) > 0) return;

    ctx.logger.info('Populando banco de diálogos...', { entries: DIALOGUE_SEEDS.length });

    await this.#sql!.dialogues.transaction(async (tx) => {
      for (const seed of DIALOGUE_SEEDS) {
        await tx.execute(DIALOGUE_QUERIES.INSERT_DIALOGUE, [
          seed.trigger, seed.response, seed.lang,
          seed.category, seed.personality, seed.weight, seed.source,
        ]);
      }
      for (const p of PERSONALITY_SEEDS) {
        await tx.execute(
          `INSERT OR IGNORE INTO iris_personality
            (lang, persona, bot_name, greeting_am, greeting_pm, greeting_night,
             farewell, unknown_cmd, on_error, on_banned, on_cooldown)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [p.lang, p.persona, p.bot_name,
           p.greeting_am, p.greeting_pm, p.greeting_night,
           p.farewell, p.unknown_cmd, p.on_error, p.on_banned, p.on_cooldown],
        );
      }
    });

    ctx.logger.info('Seeds de diálogo inseridas.');
  }

  /** Semeia uma categoria quando ela está vazia. */
  async #seedCategoryIfEmpty(ctx: PluginContext, category: string, seeds: readonly DialogueSeed[]): Promise<void> {
    if (seeds.length === 0) return;
    const count = await this.#sql!.dialogues.queryOne<{ n: number }>(
      `SELECT COUNT(*) as n FROM dialogues WHERE category = ?`,
      [category],
    );
    if ((count?.n ?? 0) > 0) return;

    ctx.logger.info(`Populando categoria de diálogo "${category}"...`, { entries: seeds.length });

    await this.#sql!.dialogues.transaction(async (tx) => {
      for (const seed of seeds) {
        await tx.execute(DIALOGUE_QUERIES.INSERT_DIALOGUE, [
          seed.trigger, seed.response, seed.lang,
          seed.category, seed.personality, seed.weight, seed.source,
        ]);
      }
    });
  }

  /** Catálogo da loja (`!shop`). */
  async #seedShopCatalogIfEmpty(ctx: PluginContext): Promise<void> {
    await this.#seedCategoryIfEmpty(ctx, 'shopping', SHOP_CATALOG_SEEDS);
  }

  /** Boas-vindas, despedidas, espera, só-grupo e erro genérico. */
  async #seedNewCategoriesIfEmpty(ctx: PluginContext): Promise<void> {
    const greets = DIALOGUE_SEEDS.filter((s) => s.category === 'greets');
    const extras = DIALOGUE_SEEDS.filter((s) => s.category === 'extras');
    const errors = DIALOGUE_SEEDS.filter((s) => s.category === 'errors');
    await this.#seedCategoryIfEmpty(ctx, 'greets', greets);
    await this.#seedCategoryIfEmpty(ctx, 'extras', extras);
    await this.#seedCategoryIfEmpty(ctx, 'errors', errors);
    for (const category of new Set(GAME_SEEDS.map((s) => s.category))) {
      await this.#seedCategoryIfEmpty(ctx, category, GAME_SEEDS.filter((s) => s.category === category));
    }
  }
}
