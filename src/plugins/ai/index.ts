// Plugin `iris/ai`: conversa com modelos de linguagem e geração de imagem, com vários provedores
// (nuvem e locais) e fallback entre eles.

import { BasePlugin }        from '../base-plugin.js';
import { pluginSettings }    from '../../utils/plugin-config.js';
import type { PluginContext } from '../../contracts/plugin.js';
import { buildImageProviders, IMAGE_PROVIDER_IDS } from './image-providers.js';
import { AiService, type AiSettings, type IAi } from './service.js';
import { buildTextProviders } from './text-providers.js';
import type { Env, ProviderSettings } from './types.js';

export type { IAi, AiStatus, AskResult, ImagineResult } from './service.js';

type Rec = Readonly<Record<string, unknown>>;

const rec = (value: unknown): Rec => (value != null && typeof value === 'object' && !Array.isArray(value) ? value as Rec : {});
const text = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);
const num = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
const listOrNone = (ids: readonly string[]): string => (ids.length > 0 ? ids.join(', ') : 'nenhum provedor');
const list = (value: unknown): string[] | undefined => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined);

function providerMap(value: unknown): Record<string, ProviderSettings | undefined> {
  const out: Record<string, ProviderSettings | undefined> = {};
  for (const [id, own] of Object.entries(rec(value))) if (!id.startsWith('_') && own != null && typeof own === 'object') out[id] = own as ProviderSettings;
  return out;
}

export class AiPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/ai',
    version:      '2.2.0',
    description:  'IA de texto e imagem com vários provedores e fallback',
    dependencies: [] as string[],
  } as const;

  #service: AiService | null = null;

  /** Serviço pronto para uso (`null` antes de `init`). */
  get service(): IAi | null { return this.#service; }

  /** Cria o plugin com um serviço já montado (testes e usos avançados). */
  static withService(service: AiService): AiPlugin {
    const plugin = new AiPlugin();
    plugin.#service = service;
    return plugin;
  }

  protected override onInit(ctx: PluginContext): Promise<void> {
    if (this.#service != null) return Promise.resolve();
    const config  = pluginSettings(ctx, this.meta.id);
    const rawText = rec(config['text']);
    const rawImg  = rec(config['image']);
    const legacy  = rec(ctx.rawConfig.get('mediaSettings'));
    const env: Env = process.env;
    const warn = (message: string): void => { ctx.logger.warn(`ai: ${message}`); };

    const textProviders = buildTextProviders(providerMap(rawText['providers']), list(rawText['order']), env, warn);

    // `mediaSettings` define tamanho, passos e provedor preferido.
    const imageSettings = providerMap(rawImg['providers']);
    const legacyBlocks: Record<string, string> = { comfyui: 'ComfyUIConfig', replicate: 'ReplicateConfig', stability: 'StabilityConfig' };
    for (const [id, blockName] of Object.entries(legacyBlocks)) {
      const own = imageSettings[id];
      if (own != null) imageSettings[id] = { ...rec(legacy[blockName]), ...own };
    }
    const preferred = text(legacy['API'], '');
    if (preferred !== '' && !IMAGE_PROVIDER_IDS.includes(preferred)) {
      warn(`mediaSettings.API="${preferred}" não é suportado pelo plugin de IA (use ${IMAGE_PROVIDER_IDS.join(', ')})`);
    }
    const order = list(rawImg['order']) ?? (IMAGE_PROVIDER_IDS.includes(preferred)
      ? [preferred, ...IMAGE_PROVIDER_IDS.filter((id) => id !== preferred)]
      : undefined);
    const imageProviders = buildImageProviders({
      settings: imageSettings, ...(order != null ? { order } : {}), env, rootPath: ctx.rootPath, warn,
      timeoutMs:     num(legacy['timeoutMS'], 120_000),
      pollTimeoutMs: num(legacy['cloudPollTimeout'], 180_000),
    });

    const botName = ctx.rawConfig.get<string>('botName') ?? 'Íris';
    const persona = ctx.rawConfig.get<string>('botPersonality') ?? '';
    const defaultPrompt = `Você é ${botName}, uma assistente que conversa pelo WhatsApp.`
      + (persona !== '' ? ` Personalidade: ${persona}.` : '')
      + ' Responda no idioma de quem escreveu, de forma direta e curta o bastante para caber numa mensagem.'
      + ' Use apenas a formatação do WhatsApp (*negrito*, _itálico_, listas simples), sem títulos nem tabelas.';

    const settings: AiSettings = {
      textEnabled:  typeof rawText['enabled'] === 'boolean' ? rawText['enabled'] : ctx.rawConfig.get<boolean>('allowGPT') === true,
      imageEnabled: typeof rawImg['enabled'] === 'boolean' ? rawImg['enabled'] : true,
      systemPrompt: text(config['systemPrompt'], '').trim() !== '' ? text(config['systemPrompt'], '') : defaultPrompt,
      temperature:  num(rawText['temperature'], num(ctx.rawConfig.get('gptTemperature'), 0.7)),
      maxTokens:    num(rawText['maxTokens'], (num(ctx.rawConfig.get('gptTokens'), 0) > 0 ? num(ctx.rawConfig.get('gptTokens'), 0) : 600)),
      historyMessages: num(rawText['historyMessages'], 12),
      historyTtlMs:    num(rawText['historyTtlMs'], 30 * 60_000),
      userCooldownMs:  num(config['userCooldownMs'], 4_000),
      imageCooldownMs: num(config['imageCooldownMs'], 15_000),
      maxPromptChars:  num(config['maxPromptChars'], 1_500),
      imagesPerHour:   num(config['imagesPerHour'], 10),
      providerCooldownMs: num(config['providerCooldownMs'], 60_000),
      maxConcurrentText:  num(config['maxConcurrentText'], 3),
      maxConcurrentImage: num(config['maxConcurrentImage'], 1),
      blockedTerms: list(config['blockedTerms']) ?? [],
      image: {
        width:    num(rawImg['width'], num(legacy['width'], 512)),
        height:   num(rawImg['height'], num(legacy['height'], 512)),
        steps:    num(rawImg['steps'], num(legacy['steps'], 30)),
        guidance: num(rawImg['guidance'], num(legacy['guidance'], 5)),
        negative: text(rawImg['negativePrompt'], text(legacy['negativePrompt'], '')),
        maxSide:  num(rawImg['maxSide'], 1024),
        retries:  num(rawImg['maxRetries'], num(legacy['maxRetries'], 1)),
        backOffMs: num(rawImg['backOffMs'], num(legacy['backOffMS'], 1_000)),
      },
    };

    this.#service = new AiService(textProviders, imageProviders, settings);
    ctx.logger.info(`ai: texto ${settings.textEnabled ? 'ligado' : 'desligado'} (${listOrNone(textProviders.map((p) => p.id))}); `
      + `imagem (${listOrNone(imageProviders.map((p) => p.id))})`);
    return Promise.resolve();
  }

  // Delegação do contrato `IAi`, para que `ctx.indexer.serviceOrNull('iris/ai')` funcione
  // diretamente sobre o plugin.

  private get svc(): AiService {
    if (this.#service == null) throw new Error('iris/ai: usado antes de init()');
    return this.#service;
  }
  ask(...args: Parameters<IAi['ask']>): ReturnType<IAi['ask']> { return this.svc.ask(...args); }
  imagine(...args: Parameters<IAi['imagine']>): ReturnType<IAi['imagine']> { return this.svc.imagine(...args); }
  clearHistory(userId: string): void { this.svc.clearHistory(userId); }
  status(): ReturnType<IAi['status']> { return this.svc.status(); }
  complete(...args: Parameters<IAi['complete']>): ReturnType<IAi['complete']> { return this.svc.complete(...args); }
  generateImage(...args: Parameters<IAi['generateImage']>): ReturnType<IAi['generateImage']> { return this.svc.generateImage(...args); }
}
