// Provedores de texto.

import { expectOk, http, readJson } from './http.js';
import type { ChatMessage, Env, ProviderSettings, TextProvider, TextRequest } from './types.js';

interface Preset {
  readonly kind:    'openai' | 'anthropic' | 'gemini';
  readonly baseUrl: string;
  readonly model:   string;
  readonly env:     readonly string[];
  readonly local:   boolean;
  readonly vision:  boolean;
}

export const TEXT_PRESETS: Readonly<Record<string, Preset>> = {
  openai:     { kind: 'openai',    baseUrl: 'https://api.openai.com/v1',       model: 'gpt-4o-mini',                          env: ['OPENAI_API_KEY'],                  local: false, vision: true  },
  anthropic:  { kind: 'anthropic', baseUrl: 'https://api.anthropic.com',       model: 'claude-haiku-5-5',                     env: ['ANTHROPIC_API_KEY'],               local: false, vision: true  },
  gemini:     { kind: 'gemini',    baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.0-flash',           env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], local: false, vision: true  },
  groq:       { kind: 'openai',    baseUrl: 'https://api.groq.com/openai/v1',  model: 'llama-3.3-70b-versatile',              env: ['GROQ_API_KEY'],                    local: false, vision: false },
  openrouter: { kind: 'openai',    baseUrl: 'https://openrouter.ai/api/v1',    model: 'openrouter/auto',                      env: ['OPENROUTER_API_KEY'],              local: false, vision: false },
  together:   { kind: 'openai',    baseUrl: 'https://api.together.xyz/v1',     model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', env: ['TOGETHER_API_KEY'],             local: false, vision: false },
  ollama:     { kind: 'openai',    baseUrl: 'http://127.0.0.1:11434/v1',       model: 'llama3.2',                             env: [],                                  local: true,  vision: false },
  lmstudio:   { kind: 'openai',    baseUrl: 'http://127.0.0.1:1234/v1',        model: 'local-model',                          env: [],                                  local: true,  vision: false },
  llamacpp:   { kind: 'openai',    baseUrl: 'http://127.0.0.1:8080/v1',        model: 'local',                                env: [],                                  local: true,  vision: false },
  custom:     { kind: 'openai',    baseUrl: '',                                model: '',                                     env: ['IRIS_AI_API_KEY'],                 local: true,  vision: false },
};

/** Ordem usada quando o config não define `order`: nuvem com chave primeiro, locais por último. */
export const DEFAULT_TEXT_ORDER = ['openai', 'anthropic', 'gemini', 'groq', 'openrouter', 'together', 'ollama', 'lmstudio', 'llamacpp', 'custom'] as const;

function keyFor(preset: Preset, settings: ProviderSettings | undefined, env: Env): string {
  const fromConfig = settings?.apiKey?.trim() ?? '';
  if (fromConfig !== '') return fromConfig;
  for (const name of preset.env) {
    const value = env[name]?.trim() ?? '';
    if (value !== '') return value;
  }
  return '';
}

/** Tira o raciocínio interno (`<think>...</think>`) de modelos como o DeepSeek-R1. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*<\/think>/i, '').trim();
}

const toDataUrl = (image: Buffer): string => `data:image/jpeg;base64,${image.toString('base64')}`;

function openAiMessages(messages: readonly ChatMessage[]): unknown[] {
  return messages.map((m) => ({
    role: m.role,
    content: m.images != null && m.images.length > 0
      ? [{ type: 'text', text: m.content }, ...m.images.map((image) => ({ type: 'image_url', image_url: { url: toDataUrl(image) } }))]
      : m.content,
  }));
}

function createOpenAi(id: string, baseUrl: string, model: string, apiKey: string, vision: boolean, timeoutMs: number): TextProvider {
  return {
    id, vision,
    async chat(request: TextRequest): Promise<string> {
      const res = await expectOk(id, await http(id, `${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST', timeoutMs,
        headers: { 'content-type': 'application/json', ...(apiKey !== '' ? { authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({ model, messages: openAiMessages(request.messages), temperature: request.temperature, max_tokens: request.maxTokens }),
      }));
      const data = await readJson<{ choices?: { message?: { content?: string | null } }[] }>(id, res);
      return stripThinking(data.choices?.[0]?.message?.content ?? '');
    },
  };
}

function createAnthropic(id: string, baseUrl: string, model: string, apiKey: string, timeoutMs: number): TextProvider {
  return {
    id, vision: true,
    async chat(request: TextRequest): Promise<string> {
      const system = request.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      // A API exige que a conversa comece com o usuário e alterne os papéis.
      const turns: { role: 'user' | 'assistant'; content: unknown }[] = [];
      for (const m of request.messages) {
        if (m.role === 'system') continue;
        const content = m.images != null && m.images.length > 0
          ? [...m.images.map((image) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.toString('base64') } })), { type: 'text', text: m.content }]
          : m.content;
        const last = turns[turns.length - 1];
        if (last?.role === m.role && typeof last.content === 'string' && typeof content === 'string') last.content = `${last.content}\n\n${content}`;
        else turns.push({ role: m.role, content });
      }
      while (turns[0]?.role === 'assistant') turns.shift();

      const res = await expectOk(id, await http(id, `${baseUrl.replace(/\/+$/, '')}/v1/messages`, {
        method: 'POST', timeoutMs,
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: request.maxTokens, temperature: Math.min(1, request.temperature), ...(system !== '' ? { system } : {}), messages: turns }),
      }));
      const data = await readJson<{ content?: { type?: string; text?: string }[] }>(id, res);
      return (data.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim();
    },
  };
}

function createGemini(id: string, baseUrl: string, model: string, apiKey: string, timeoutMs: number): TextProvider {
  return {
    id, vision: true,
    async chat(request: TextRequest): Promise<string> {
      const system = request.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const contents = request.messages.filter((m) => m.role !== 'system').map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [
          { text: m.content },
          ...(m.images ?? []).map((image) => ({ inline_data: { mime_type: 'image/jpeg', data: image.toString('base64') } })),
        ],
      }));
      // A chave vai no cabeçalho, não na URL, para não aparecer em logs de proxy.
      const res = await expectOk(id, await http(id, `${baseUrl.replace(/\/+$/, '')}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', timeoutMs,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          ...(system !== '' ? { systemInstruction: { parts: [{ text: system }] } } : {}),
          contents,
          generationConfig: { temperature: request.temperature, maxOutputTokens: request.maxTokens },
        }),
      }));
      const data = await readJson<{ candidates?: { content?: { parts?: { text?: string }[] } }[] }>(id, res);
      return (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
    },
  };
}

/** Monta os provedores de texto configurados, na ordem pedida. */
export function buildTextProviders(
  settings: Readonly<Record<string, ProviderSettings | undefined>>,
  order: readonly string[] | undefined,
  env: Env,
  warn: (message: string) => void = () => undefined,
): TextProvider[] {
  const providers: TextProvider[] = [];
  for (const id of order ?? DEFAULT_TEXT_ORDER) {
    const preset = TEXT_PRESETS[id];
    const own    = settings[id];
    if (preset == null || own?.enabled === false) continue;

    const apiKey  = keyFor(preset, own, env);
    const baseUrl = (own?.baseUrl ?? preset.baseUrl).trim();
    const model   = (own?.model ?? preset.model).trim();
    const timeout = own?.timeoutMs ?? 60_000;
    const configured = preset.local ? own != null && baseUrl !== '' : apiKey !== '';
    if (!configured) continue;
    if (model === '') { warn(`${id}: defina "model" no config; provedor ignorado`); continue; }

    if (preset.kind === 'anthropic') providers.push(createAnthropic(id, baseUrl, model, apiKey, timeout));
    else if (preset.kind === 'gemini') providers.push(createGemini(id, baseUrl, model, apiKey, timeout));
    else providers.push(createOpenAi(id, baseUrl, model, apiKey, own?.vision ?? preset.vision, timeout));
  }
  return providers;
}
