// Comandos dirigidos por JSON: respostas simples sem escrever TypeScript.

import { open } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { BasePlugin }       from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';
import { background } from '../../utils/background.js';

export type DynamicMediaType = 'image' | 'video' | 'audio' | 'document';

/** Definição de um comando dinâmico, já validada. */
export interface DynamicCommandDef {
  readonly command:    string;
  readonly aliases:    readonly string[];
  readonly reply?:     string | undefined;
  readonly media?:     string | undefined;
  readonly mediaType?: DynamicMediaType | undefined;
  readonly adminOnly:  boolean;
  readonly groupOnly:  boolean;
  readonly code?:      string | undefined;
}

export type DynamicOutcome = 'executed' | 'not-found' | 'denied-admin' | 'denied-group';

export interface DynamicMessageData {
  readonly sender:   string;
  readonly pushName: string | undefined;
  readonly groupId:  string | undefined;
  readonly text:     string;
  readonly args:     readonly string[];
  readonly prefix:   string;
  readonly command:  string;
}

export interface DynamicMediaOptions {
  readonly caption?:    string;
  readonly asDocument?: boolean;
  readonly filename?:   string;
}

/** Contexto que o dispatcher entrega na execução. */
export interface DynamicCommandContext {
  readonly message:   DynamicMessageData;
  readonly isAdmin:   boolean;
  readonly isGroup:   boolean;
  readonly reply:     (text: string) => Promise<void>;
  readonly sendMedia: (data: Buffer, mimetype: string, options: DynamicMediaOptions) => Promise<void>;
  readonly logger:    { info(key: string, meta?: Record<string, unknown>): void; warn(key: string, meta?: Record<string, unknown>): void };
}

export interface IDynamicCommands {
  has(name: string): boolean;
  execute(name: string, ctx: DynamicCommandContext): Promise<DynamicOutcome>;
  reload(): Promise<void>;
  list(): readonly DynamicCommandDef[];
}

const NAME_RE     = /^[\p{L}\p{N}_-]{1,32}$/u;
const MEDIA_TYPES = new Set<string>(['image', 'video', 'audio', 'document']);
const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg; codecs=opus', '.opus': 'audio/ogg; codecs=opus', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.zip': 'application/zip',
};
const MAX_MEDIA_BYTES = 64 * 1024 * 1024;
const MAX_CODE_REPLY  = 4_000;

interface Parsed { readonly def?: DynamicCommandDef; readonly error?: string }

/** Valida uma entrada crua do JSON. */
export function parseDefinition(raw: unknown): Parsed {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: 'a entrada precisa ser um objeto' };
  const r = raw as Record<string, unknown>;

  const command = r['command'];
  if (typeof command !== 'string' || !NAME_RE.test(command)) {
    return { error: '"command" deve ter de 1 a 32 letras, números, "_" ou "-"' };
  }
  const aliases = r['aliases'] ?? [];
  if (!Array.isArray(aliases) || aliases.some((a) => typeof a !== 'string' || !NAME_RE.test(a))) {
    return { error: '"aliases" deve ser uma lista de nomes válidos' };
  }
  for (const key of ['reply', 'media', 'code'] as const) {
    if (r[key] !== undefined && typeof r[key] !== 'string') return { error: `"${key}" deve ser texto` };
  }
  for (const key of ['adminOnly', 'groupOnly', 'enabled'] as const) {
    if (r[key] !== undefined && typeof r[key] !== 'boolean') return { error: `"${key}" deve ser true ou false` };
  }
  const mediaType = r['mediaType'];
  if (mediaType !== undefined && (typeof mediaType !== 'string' || !MEDIA_TYPES.has(mediaType))) {
    return { error: '"mediaType" deve ser image, video, audio ou document' };
  }
  const reply = r['reply'] as string | undefined;
  const media = r['media'] as string | undefined;
  const code  = r['code']  as string | undefined;
  if ((reply ?? '') === '' && (media ?? '') === '' && (code ?? '') === '') {
    return { error: 'defina ao menos "reply", "media" ou "code"' };
  }

  return {
    def: {
      command:   command.toLowerCase(),
      aliases:   (aliases as string[]).map((a) => a.toLowerCase()),
      reply, media, code,
      mediaType: mediaType as DynamicMediaType | undefined,
      adminOnly: r['adminOnly'] === true,
      groupOnly: r['groupOnly'] === true,
    },
  };
}

/** Substitui as variáveis em uma única passada, sem reinterpretar o valor inserido. */
export function interpolate(template: string, data: DynamicMessageData): string {
  const values: Record<string, string> = {
    user:    data.pushName ?? data.sender.replace(/@.*/, ''),
    sender:  data.sender.replace(/@.*/, ''),
    group:   data.groupId ?? 'privado',
    text:    data.text,
    args:    data.args.join(' '),
    prefix:  data.prefix,
    command: data.command,
  };
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => values[name.toLowerCase()] ?? whole);
}

/** Executa `code` em um contexto isolado. */
export function runSandboxed(code: string, data: object): string | null {
  const sandbox = createContext(Object.create(null) as object, {
    codeGeneration: { strings: false, wasm: false },
  });
  const frozen = runInContext(`Object.freeze(JSON.parse(${JSON.stringify(JSON.stringify(data))}))`, sandbox, { timeout: 200 }) as unknown;
  (sandbox as Record<string, unknown>)['ctx'] = frozen;
  const result = runInContext(`(function (ctx) { 'use strict';\n${code}\n})(ctx)`, sandbox, { timeout: 1_000 }) as unknown;
  if (typeof result === 'string') return result.slice(0, MAX_CODE_REPLY);
  if (typeof result === 'number' && Number.isFinite(result)) return String(result);
  return null;
}

export class DynamicCommandsPlugin extends BasePlugin implements IDynamicCommands {
  readonly meta = {
    id:           'iris/dynamic-commands',
    version:      '2.1.0',
    description:  'Comandos dirigidos por JSON, sem código TypeScript',
    dependencies: [] as string[],
  } as const;

  readonly #commands = new Map<string, DynamicCommandDef>();
  #rootPath   = process.cwd();
  #configPath = '';
  #allowCode  = false;
  #reloadMs   = 30_000;
  #lastMtime  = 0;
  #timer: NodeJS.Timeout | null = null;
  #builtins: () => ReadonlySet<string> = () => new Set<string>();
  #warn: (key: string, meta?: Record<string, unknown>) => void = () => {};

  protected override async onInit(ctx: PluginContext): Promise<void> {
    ctx.services.register('iris/dynamic-commands', this);

    this.#rootPath   = ctx.rootPath;
    this.#configPath = resolve(ctx.rawConfig.get<string>('dynamicCommands.path') ?? join(this.#rootPath, 'databases', 'dynamic-commands.json'));
    this.#allowCode  = ctx.rawConfig.get<boolean>('dynamicCommands.allowCode') ?? false;
    this.#reloadMs   = Math.max(1_000, ctx.rawConfig.get<number>('dynamicCommands.reloadMs') ?? 30_000);
    this.#warn       = (key, meta) => { ctx.logger.warn(key, meta); };
    this.#builtins   = () => {
      const registry = ctx.services.getOrNull<{ list(): string[] }>('iris/commands');
      return new Set((registry?.list() ?? []).map((n) => n.toLowerCase()));
    };
    await Promise.resolve();
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    await this.reload();
    ctx.logger.info('dynamic-commands.started', { count: this.list().length, path: this.#configPath });
    this.#timer = setInterval(() => { background(this.reload()); }, this.#reloadMs);
    this.#timer.unref();
  }

  protected override onStop(_ctx: PluginContext): Promise<void> {
    if (this.#timer != null) { clearInterval(this.#timer); this.#timer = null; }
    return Promise.resolve();
  }

  has(name: string): boolean {
    return this.#commands.has(name.toLowerCase().trim());
  }

  list(): readonly DynamicCommandDef[] {
    return [...new Set(this.#commands.values())];
  }

  async execute(name: string, ctx: DynamicCommandContext): Promise<DynamicOutcome> {
    const def = this.#commands.get(name.toLowerCase().trim());
    if (def == null) return 'not-found';
    if (def.groupOnly && !ctx.isGroup) return 'denied-group';
    if (def.adminOnly && !ctx.isAdmin) return 'denied-admin';

    let text = def.reply != null && def.reply !== '' ? interpolate(def.reply, ctx.message) : undefined;

    if (def.code != null && this.#allowCode) {
      try {
        const out = runSandboxed(def.code, { ...ctx.message, args: [...ctx.message.args], isAdmin: ctx.isAdmin, isGroup: ctx.isGroup });
        if (out != null) text = text != null ? `${text}\n${out}` : out;
      } catch (err) {
        ctx.logger.warn('dynamic-commands.code.error', { command: def.command, err: String(err) });
      }
    }

    const sent = def.media != null && def.media !== '' ? await this.#sendMedia(def, text, ctx) : false;
    if (!sent && text != null && text !== '') await ctx.reply(text);

    ctx.logger.info('dynamic-commands.executed', { command: def.command });
    return 'executed';
  }

  async reload(): Promise<void> {
    try {
      // Mesmo descritor para data e conteúdo: o arquivo não pode ser trocado entre os dois.
      const handle = await open(this.#configPath, 'r').catch((err: unknown) => {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      });
      if (handle == null) return;
      let mtimeMs: number;
      let raw: string;
      try {
        ({ mtimeMs } = await handle.stat());
        if (mtimeMs === this.#lastMtime) return;
        raw = await handle.readFile('utf-8');
      } finally {
        await handle.close();
      }

      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('o arquivo deve conter uma lista');

      const builtins = this.#builtins();
      const next     = new Map<string, DynamicCommandDef>();
      parsed.forEach((raw: unknown, index) => {
        if (typeof raw === 'object' && raw !== null && (raw as { enabled?: unknown }).enabled === false) return;
        const { def, error } = parseDefinition(raw);
        if (def == null) { this.#warn('dynamic-commands.invalid', { index, error }); return; }

        for (const name of [def.command, ...def.aliases]) {
          if (builtins.has(name)) { this.#warn('dynamic-commands.shadowed', { name, reason: 'já existe um comando interno' }); continue; }
          if (next.has(name))     { this.#warn('dynamic-commands.duplicate', { name }); continue; }
          next.set(name, def);
        }
      });

      this.#commands.clear();
      for (const [name, def] of next) this.#commands.set(name, def);
      this.#lastMtime = mtimeMs;
    } catch (err) {
      this.#warn('dynamic-commands.reload.failed', { path: this.#configPath, err: String(err) });
    }
  }

  async #sendMedia(def: DynamicCommandDef, caption: string | undefined, ctx: DynamicCommandContext): Promise<boolean> {
    const file = resolve(this.#rootPath, def.media ?? '');
    const rel  = relative(this.#rootPath, file);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      ctx.logger.warn('dynamic-commands.media.outside', { command: def.command, media: def.media });
      return false;
    }
    try {
      const handle = await open(file, 'r');
      let data: Buffer;
      try {
        if ((await handle.stat()).size > MAX_MEDIA_BYTES) throw new Error('arquivo grande demais');
        data = await handle.readFile();
      } finally {
        await handle.close();
      }
      const mime = MIME_BY_EXT[extname(file).toLowerCase()] ?? 'application/octet-stream';
      const asDocument = def.mediaType === 'document' || mime === 'application/octet-stream';
      await ctx.sendMedia(data, mime, {
        ...(caption != null && caption !== '' ? { caption } : {}),
        ...(asDocument ? { asDocument: true, filename: basename(file) } : {}),
      });
      return true;
    } catch (err) {
      ctx.logger.warn('dynamic-commands.media.failed', { command: def.command, err: String(err) });
      return false;
    }
  }
}
