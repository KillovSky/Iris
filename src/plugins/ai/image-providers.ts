// Provedores de imagem: nuvem (Pollinations, OpenAI, Stability, Replicate, Hugging Face) e locais
// (Stable Diffusion WebUI/Forge e ComfyUI).

import { readFile }  from 'node:fs/promises';
import { join }      from 'node:path';
import { expectOk, http, readBytes, readJson, sleep } from './http.js';
import { ProviderError, type Env, type ImageProvider, type ImageRequest, type ProviderSettings } from './types.js';

interface Context {
  readonly settings: ProviderSettings;
  readonly env:      Env;
  readonly rootPath: string;
  readonly timeoutMs: number;
  /** Quanto esperar por serviços que processam em segundo plano (Replicate, ComfyUI). */
  readonly pollTimeoutMs: number;
}

const str = (value: unknown, fallback = ''): string => (typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback);
const num = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

function key(ctx: Context, ...names: string[]): string {
  const own = str(ctx.settings.apiKey);
  if (own !== '') return own;
  for (const name of names) { const v = str(ctx.env[name]); if (v !== '') return v; }
  return '';
}

/** Escolhe, entre os tamanhos aceitos, o de proporção mais próxima. */
function nearestSize(width: number, height: number, sizes: readonly string[]): string {
  const ratio = width / height;
  return [...sizes].sort((a, b) => {
    const [aw = 1, ah = 1] = a.split('x').map(Number);
    const [bw = 1, bh = 1] = b.split('x').map(Number);
    return Math.abs(aw / ah - ratio) - Math.abs(bw / bh - ratio);
  })[0] ?? sizes[0] ?? '1024x1024';
}

function aspect(width: number, height: number): string {
  const options = ['1:1', '16:9', '9:16', '3:2', '2:3', '4:5', '5:4', '21:9', '9:21'];
  const ratio = width / height;
  return [...options].sort((a, b) => {
    const [aw = 1, ah = 1] = a.split(':').map(Number);
    const [bw = 1, bh = 1] = b.split(':').map(Number);
    return Math.abs(aw / ah - ratio) - Math.abs(bw / bh - ratio);
  })[0] ?? '1:1';
}

function pollinations(ctx: Context): ImageProvider {
  const base = str(ctx.settings.baseUrl, 'https://image.pollinations.ai').replace(/\/+$/, '');
  const model = str(ctx.settings.model, 'flux');
  return {
    id: 'pollinations', local: false,
    async generate(r: ImageRequest): Promise<Buffer> {
      const query = new URLSearchParams({ width: String(r.width), height: String(r.height), model, nologo: 'true', ...(r.seed != null ? { seed: String(r.seed) } : {}) });
      const res = await expectOk('pollinations', await http('pollinations', `${base}/prompt/${encodeURIComponent(r.prompt.slice(0, 800))}?${query.toString()}`, { timeoutMs: ctx.timeoutMs }));
      return readBytes('pollinations', res);
    },
  };
}

function openai(ctx: Context): ImageProvider {
  const base  = str(ctx.settings.baseUrl, 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = str(ctx.settings.model, 'gpt-image-1');
  const token = key(ctx, 'OPENAI_API_KEY');
  return {
    id: 'openai', local: false,
    async generate(r: ImageRequest): Promise<Buffer> {
      const sizes = model.startsWith('dall-e-3') ? ['1024x1024', '1792x1024', '1024x1792'] : model.startsWith('dall-e-2') ? ['1024x1024'] : ['1024x1024', '1536x1024', '1024x1536'];
      const size  = str(ctx.settings['size'], nearestSize(r.width, r.height, sizes));
      const res = await expectOk('openai', await http('openai', `${base}/images/generations`, {
        method: 'POST', timeoutMs: ctx.timeoutMs,
        headers: { 'content-type': 'application/json', ...(token !== '' ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ model, prompt: r.prompt, n: 1, size }),
      }));
      const data = await readJson<{ data?: { b64_json?: string; url?: string }[] }>('openai', res);
      const first = data.data?.[0];
      if (first?.b64_json != null) return Buffer.from(first.b64_json, 'base64');
      if (first?.url != null) return readBytes('openai', await expectOk('openai', await http('openai', first.url, { timeoutMs: ctx.timeoutMs })));
      throw new ProviderError('openai: resposta sem imagem', false);
    },
  };
}

function stability(ctx: Context): ImageProvider {
  const base  = str(ctx.settings.baseUrl, 'https://api.stability.ai').replace(/\/+$/, '');
  const model = str(ctx.settings.model, 'core');
  const token = key(ctx, 'STABILITY_API_KEY');
  return {
    id: 'stability', local: false,
    async generate(r: ImageRequest): Promise<Buffer> {
      const form = new FormData();
      form.set('prompt', r.prompt);
      form.set('output_format', 'png');
      form.set('aspect_ratio', aspect(r.width, r.height));
      if (r.negative !== '') form.set('negative_prompt', r.negative);
      if (r.seed != null) form.set('seed', String(r.seed));
      const res = await expectOk('stability', await http('stability', `${base}/v2beta/stable-image/generate/${encodeURIComponent(model)}`, {
        method: 'POST', timeoutMs: ctx.timeoutMs, body: form,
        headers: { authorization: `Bearer ${token}`, accept: 'image/*' },
      }));
      return readBytes('stability', res);
    },
  };
}

function replicate(ctx: Context): ImageProvider {
  const base  = str(ctx.settings.baseUrl, 'https://api.replicate.com').replace(/\/+$/, '');
  const model = str(ctx.settings.model, 'black-forest-labs/flux-schnell');
  const token = key(ctx, 'REPLICATE_API_TOKEN');
  const interval = Math.max(200, num(ctx.settings['pollInterval'], 1000));
  return {
    id: 'replicate', local: false,
    async generate(r: ImageRequest): Promise<Buffer> {
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      const input = { prompt: r.prompt, aspect_ratio: aspect(r.width, r.height), output_format: 'png', ...(r.seed != null ? { seed: r.seed } : {}) };
      const created = await readJson<{ status?: string; output?: unknown; urls?: { get?: string }; error?: string }>('replicate', await expectOk('replicate', await http('replicate', `${base}/v1/models/${model}/predictions`, {
        method: 'POST', headers: { ...headers, prefer: 'wait' }, body: JSON.stringify({ input }), timeoutMs: ctx.timeoutMs,
      })));

      let prediction = created;
      const deadline = Date.now() + ctx.pollTimeoutMs;
      while (prediction.status !== 'succeeded') {
        if (prediction.status === 'failed' || prediction.status === 'canceled') throw new ProviderError(`replicate: ${prediction.error ?? prediction.status}`, false);
        const poll = prediction.urls?.get;
        if (poll == null || Date.now() > deadline) throw new ProviderError('replicate: tempo esgotado', true);
        await sleep(interval);
        prediction = await readJson('replicate', await expectOk('replicate', await http('replicate', poll, { headers, timeoutMs: ctx.timeoutMs })));
      }
      const out: unknown = Array.isArray(prediction.output) ? prediction.output[0] : prediction.output;
      if (typeof out !== 'string') throw new ProviderError('replicate: resposta sem imagem', false);
      return readBytes('replicate', await expectOk('replicate', await http('replicate', out, { timeoutMs: ctx.timeoutMs })));
    },
  };
}

function huggingface(ctx: Context): ImageProvider {
  const base  = str(ctx.settings.baseUrl, 'https://router.huggingface.co/hf-inference/models').replace(/\/+$/, '');
  const model = str(ctx.settings.model, 'black-forest-labs/FLUX.1-schnell');
  const token = key(ctx, 'HF_TOKEN', 'HUGGINGFACE_API_KEY');
  return {
    id: 'huggingface', local: false,
    async generate(r: ImageRequest): Promise<Buffer> {
      const res = await expectOk('huggingface', await http('huggingface', `${base}/${model}`, {
        method: 'POST', timeoutMs: ctx.timeoutMs,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'image/*' },
        body: JSON.stringify({ inputs: r.prompt, parameters: { negative_prompt: r.negative, width: r.width, height: r.height, num_inference_steps: r.steps, guidance_scale: r.guidance, ...(r.seed != null ? { seed: r.seed } : {}) } }),
      }));
      return readBytes('huggingface', res);
    },
  };
}

/** Stable Diffusion WebUI (AUTOMATIC1111), Forge, SD.Next e compatíveis. */
function a1111(ctx: Context): ImageProvider {
  const host = str(ctx.settings.baseUrl, str(ctx.settings['host'], 'http://127.0.0.1:7860')).replace(/\/+$/, '');
  return {
    id: 'a1111', local: true,
    async generate(r: ImageRequest): Promise<Buffer> {
      const res = await expectOk('a1111', await http('a1111', `${host}/sdapi/v1/txt2img`, {
        method: 'POST', timeoutMs: ctx.timeoutMs, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: r.prompt, negative_prompt: r.negative, width: r.width, height: r.height, steps: r.steps, cfg_scale: r.guidance, seed: r.seed ?? -1 }),
      }));
      const data = await readJson<{ images?: string[] }>('a1111', res);
      const image = data.images?.[0];
      if (image == null) throw new ProviderError('a1111: resposta sem imagem', false);
      return Buffer.from(image.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    },
  };
}

type WorkflowNode = { class_type?: string; inputs?: Record<string, unknown> };

/** Preenche um workflow do ComfyUI (formato de API). */
export function fillComfyWorkflow(workflow: Record<string, WorkflowNode>, r: ImageRequest): Record<string, WorkflowNode> {
  const seed = r.seed ?? Math.floor(Math.random() * 2 ** 31);
  const marks = { replaced: false };
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') {
      if (value.includes('%prompt%') || value.includes('%negative%')) marks.replaced = true;
      return value.replaceAll('%prompt%', r.prompt).replaceAll('%negative%', r.negative);
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value != null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value;
  };
  const filled = walk(workflow) as Record<string, WorkflowNode>;

  for (const node of Object.values(filled)) {
    const inputs = node.inputs;
    if (inputs == null) continue;
    if (node.class_type?.startsWith('KSampler') === true) {
      inputs['seed'] = seed; inputs['steps'] = r.steps; inputs['cfg'] = r.guidance;
      if (!marks.replaced) {
        const link = (name: string): string | undefined => { const v = inputs[name]; return Array.isArray(v) ? String(v[0]) : undefined; };
        const pos = link('positive'); const neg = link('negative');
        const target = (id: string | undefined): Record<string, unknown> | undefined => (id != null ? filled[id]?.inputs : undefined);
        const p = target(pos); const n = target(neg);
        if (p != null) p['text'] = r.prompt;
        if (n != null) n['text'] = r.negative;
      }
    }
    if (node.class_type === 'EmptyLatentImage') { inputs['width'] = r.width; inputs['height'] = r.height; }
  }
  return filled;
}

function comfyui(ctx: Context): ImageProvider {
  const host = str(ctx.settings.baseUrl, str(ctx.settings['host'], 'http://127.0.0.1:8000')).replace(/\/+$/, '');
  const dir  = str(ctx.settings['workflowDir'], 'comfyui-workflows');
  const file = str(ctx.settings['workflowFile']);
  const outputNode = str(ctx.settings['outputNode']);
  const interval = Math.max(200, num(ctx.settings['pollInterval'], 1000));
  return {
    id: 'comfyui', local: true,
    async generate(r: ImageRequest): Promise<Buffer> {
      if (file === '') throw new ProviderError('comfyui: defina "workflowFile" (workflow em formato de API)', false);
      let workflow: Record<string, WorkflowNode>;
      try { workflow = JSON.parse(await readFile(join(ctx.rootPath, dir, file), 'utf-8')) as Record<string, WorkflowNode>; }
      catch { throw new ProviderError(`comfyui: workflow não encontrado ou inválido em ${dir}/${file}`, false); }

      const queued = await readJson<{ prompt_id?: string }>('comfyui', await expectOk('comfyui', await http('comfyui', `${host}/prompt`, {
        method: 'POST', timeoutMs: ctx.timeoutMs, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: fillComfyWorkflow(workflow, r) }),
      })));
      if (queued.prompt_id == null) throw new ProviderError('comfyui: fila recusou o workflow', false);

      const deadline = Date.now() + ctx.pollTimeoutMs;
      for (;;) {
        const history = await readJson<Record<string, { outputs?: Record<string, { images?: { filename: string; subfolder?: string; type?: string }[] }> }>>(
          'comfyui', await expectOk('comfyui', await http('comfyui', `${host}/history/${queued.prompt_id}`, { timeoutMs: ctx.timeoutMs })));
        const outputs = history[queued.prompt_id]?.outputs;
        if (outputs != null) {
          const node = (outputNode !== '' ? outputs[outputNode] : undefined) ?? Object.values(outputs).find((o) => (o.images?.length ?? 0) > 0);
          const image = node?.images?.[0];
          if (image == null) throw new ProviderError('comfyui: o workflow não gerou imagem', false);
          const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder ?? '', type: image.type ?? 'output' });
          return readBytes('comfyui', await expectOk('comfyui', await http('comfyui', `${host}/view?${query.toString()}`, { timeoutMs: ctx.timeoutMs })));
        }
        if (Date.now() > deadline) throw new ProviderError('comfyui: tempo esgotado', true);
        await sleep(interval);
      }
    },
  };
}

type Factory = (ctx: Context) => ImageProvider;
const FACTORIES: Readonly<Record<string, { make: Factory; local: boolean; needsKey: readonly string[] }>> = {
  pollinations: { make: pollinations, local: false, needsKey: [] },
  openai:       { make: openai,       local: false, needsKey: ['OPENAI_API_KEY'] },
  stability:    { make: stability,    local: false, needsKey: ['STABILITY_API_KEY'] },
  replicate:    { make: replicate,    local: false, needsKey: ['REPLICATE_API_TOKEN'] },
  huggingface:  { make: huggingface,  local: false, needsKey: ['HF_TOKEN', 'HUGGINGFACE_API_KEY'] },
  a1111:        { make: a1111,        local: true,  needsKey: [] },
  comfyui:      { make: comfyui,      local: true,  needsKey: [] },
};

export const DEFAULT_IMAGE_ORDER = ['a1111', 'comfyui', 'openai', 'stability', 'replicate', 'huggingface', 'pollinations'] as const;
export const IMAGE_PROVIDER_IDS = Object.keys(FACTORIES);

export interface ImageBuildOptions {
  readonly settings:      Readonly<Record<string, ProviderSettings | undefined>>;
  readonly order?:        readonly string[];
  readonly env:           Env;
  readonly rootPath:      string;
  readonly timeoutMs:     number;
  readonly pollTimeoutMs: number;
  readonly warn?:         (message: string) => void;
}

/** Provedores de imagem configurados, na ordem pedida. */
export function buildImageProviders(options: ImageBuildOptions): ImageProvider[] {
  const out: ImageProvider[] = [];
  for (const id of options.order ?? DEFAULT_IMAGE_ORDER) {
    const entry = FACTORIES[id];
    const own   = options.settings[id];
    if (entry == null) { options.warn?.(`imagem: provedor desconhecido "${id}"`); continue; }
    if (own?.enabled === false) continue;

    const ctx: Context = { settings: own ?? {}, env: options.env, rootPath: options.rootPath, timeoutMs: options.timeoutMs, pollTimeoutMs: options.pollTimeoutMs };
    const hasKey = entry.needsKey.length > 0 && key(ctx, ...entry.needsKey) !== '';
    const configured = entry.needsKey.length > 0 ? hasKey : own != null;
    if (configured) out.push(entry.make(ctx));
  }
  return out;
}
