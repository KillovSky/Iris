// IrisDisplay - painel de terminal profissional da Íris.

import blessed from 'blessed';
import { cpuUsage, memoryUsage } from 'node:process';
import { orElse } from '../utils/or-else.js';

export type EventFilter = 'all' | 'msgs' | 'cmds';
export type LogLevel    = 'info' | 'warn' | 'error' | 'debug' | 'fatal';

export interface SystemLogEntry {
  level:   LogLevel;
  scope:   string;
  message: string;
  fields?: Record<string, unknown>;
}

export interface MessageLogEntry {
  isCmd:        boolean;
  type:         string;
  prefix?:      string;
  command?:     string;
  body?:        string;
  pushname:     string;
  chatId:       string;
  senderNum:    string;
  platform:     string;
  procTime:     string | number;
  time:         string;
  isGroup:      boolean;
  isOwner:      boolean;
  isBotMsg?:    boolean;
  /* Campos extras para enriquecer o painel de eventos */
  patente?:     string;
  xp?:          number;
  requiredXp?:  number;
  msgCount?:    number;
  level?:       number;
  region?:      string;
  groupName?:   string;
  flags?:       string[];   // ex: ['isMedia','isVIP','isBlocked']
}

export interface CommandLogEntry {
  command:    string;
  userId:     string;
  chatId:     string;
  durationMs: number;
  success:    boolean;
  reason?:    string | undefined;
  /* Campos extras */
  pushname?:  string | undefined;
  prefix?:    string | undefined;
  isGroup?:   boolean | undefined;
  groupName?: string | undefined;
  patente?:   string | undefined;
  flags?:     string[] | undefined;
}

const IS_TTY = process.stdout.isTTY;
const A = {
  r: '\x1b[0m', b: '\x1b[1m', d: '\x1b[2m',
  cy: '\x1b[96m', gr: '\x1b[92m', ye: '\x1b[93m',
  re: '\x1b[91m', mg: '\x1b[95m', gy: '\x1b[90m',
  wh: '\x1b[97m', bl: '\x1b[94m',
} as const;

/** Serializa os campos extras do log sem lançar e com tamanho limitado. */
const MAX_FIELDS_LENGTH = 400;

function safeStringifyFields(fields: Record<string, unknown> | undefined): string {
  if (fields == null) return '';
  if (Object.keys(fields).length === 0) return '';

  let json: string;
  try {
    json = JSON.stringify(fields, (_key, value: unknown) => {
      // Trunca strings individuais muito longas ANTES de serializar o objeto
      // inteiro - evita que um único campo (ex: `body` de uma mensagem gigante)
      // domine toda a linha de log mesmo quando o limite final é aplicado depois.
      if (typeof value === 'string' && value.length > MAX_FIELDS_LENGTH) {
        return `${value.slice(0, MAX_FIELDS_LENGTH)}…(+${value.length - MAX_FIELDS_LENGTH})`;
      }
      return value;
    });
  } catch {
    // Referência circular ou outro erro de serialização (ex: BigInt sem
    // replacer). Nunca deixamos isso propagar - um log malformado não pode
    // derrubar quem está apenas tentando reportar outra coisa.
    json = '[campos não serializáveis - possível referência circular]';
  }

  return json.length > MAX_FIELDS_LENGTH
    ? `${json.slice(0, MAX_FIELDS_LENGTH)}…(+${json.length - MAX_FIELDS_LENGTH} chars)`
    : json;
}

function ts(): string {
  const n = new Date();
  return `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}:${String(n.getSeconds()).padStart(2,'0')}`;
}

function fmtUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s/3600), Math.floor((s%3600)/60), s%60]
    .map(v => String(v).padStart(2,'0')).join(':');
}

/** Trunca `str` para `max` caracteres, adicionando reticências se cortada. */
function trunc(str: string, max: number): string {
  const flat = str.replace(/[\r\n\t\x00-\x1f]+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '\u2026' : flat;
}

// Mini sparkline usando block chars
const SPARK_CHARS = ['\u2581','\u2582','\u2583','\u2584','\u2585','\u2586','\u2587','\u2588'];
function sparkline(vals: number[], max: number): string {
  if (max <= 0) return '\u2581'.repeat(vals.length);
  return vals.map(v => {
    const idx = Math.min(SPARK_CHARS.length - 1, Math.floor((v / max) * SPARK_CHARS.length));
    return SPARK_CHARS[idx] ?? '\u2581';
  }).join('');
}

class CpuSampler {
  #prev = cpuUsage();
  #prevTime = Date.now();
  readonly #history: number[] = [];
  readonly #maxHistory = 12;

  sample(): number {
    const now  = Date.now();
    const curr = cpuUsage(this.#prev);
    const elapsed = (now - this.#prevTime) * 1000;
    const pct = elapsed > 0
      ? Math.min(100, Math.round(((curr.user + curr.system) / elapsed) * 100))
      : 0;
    this.#prev     = cpuUsage();
    this.#prevTime = now;
    this.#history.push(pct);
    if (this.#history.length > this.#maxHistory) this.#history.shift();
    return pct;
  }

  get history(): number[] { return this.#history; }
  get latest(): number    { return this.#history[this.#history.length - 1] ?? 0; }
}

// Substitui o blessed.Log, que lança TypeError quando o widget ainda não tem parent.

/** Minimal interface for the blessed box widget used by ScrollBox. */
interface BlessedWidget {
  on(event: string, handler: () => void): void;
  setContent(text: string): void;
  setScrollPerc(pct: number): void;
  getScrollPerc?(): number;
  scroll?(delta: number): void;
  render?(): void;
  // Screen methods
  append?(widget: BlessedWidget): void;
  remove?(widget: BlessedWidget): void;
  destroy?(): void;
  key?(keys: string | string[], handler: () => void): void;
  unkey?(keys: string | string[]): void;
  // Widget dimensions
  width:  number | string;
  height: number | string;
  // Focus
  focus?(): void;
}

/** Converte width/height do blessed (pode vir como número ou string tipo "100%") para número seguro. */
function toDim(v: number | string | undefined, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

class ScrollBox {
  readonly widget: BlessedWidget;
  readonly #lines: string[] = [];
  readonly #maxLines: number;
  #autoScroll          = true;
  #attached            = false;
  // Impede que o `scroll` disparado por `setScrollPerc` desligue o auto-scroll.
  #suppressScrollEvent = false;

  constructor(opts: Record<string, unknown>, maxLines = 500) {
    this.#maxLines = maxLines;
    this.widget = blessed.box({
      ...opts,
      scrollable:   true,
      alwaysScroll: false,
      mouse:        true,
      keys:         true,
      scrollbar: { style: { fg: 'blue' } },
    }) as unknown as BlessedWidget;

    // Detecta scroll manual do usuário - pausa auto-scroll.
    // Ignora eventos gerados programaticamente via setScrollPerc.
    this.widget.on('scroll', () => {
      if (this.#suppressScrollEvent) return;
      const pct = this.widget.getScrollPerc?.() ?? 100;
      this.#autoScroll = pct >= 95;
    });
  }

  /** Deve ser chamado após screen.append(widget). */
  markAttached(): void {
    this.#attached = true;
  }

  addLine(line: string): void {
    this.#lines.push(line);
    if (this.#lines.length > this.#maxLines) this.#lines.shift();
    this.#flush();
  }

  scroll(delta: number): void {
    if (!this.#attached) return;
    this.#autoScroll = false;
    this.widget.scroll?.(delta);
  }

  #flush(): void {
    if (!this.#attached) return;
    this.widget.setContent(this.#lines.join('\n'));
    if (this.#autoScroll) {
      this.#suppressScrollEvent = true;
      try {
        this.widget.setScrollPerc(100);
      } catch {
        // Ignora - pode ocorrer quando a altura do widget ainda é zero
      } finally {
        this.#suppressScrollEvent = false;
      }
    }
  }
}

// Filtra os dumps de sessão que Baileys e libsignal escrevem no console.

type WriteInterceptor = (chunk: string) => void;

// Padrões de ruído genérico do Node.js (warnings, stack traces)
const NOISE_RE: RegExp[] = [
  /^\(node:/,
  /ExperimentalWarning/,
  /DeprecationWarning/,
  /Use `node --trace/,
  /^\s{2,}at /,
  /^\s*\^/,
  /^TypeError:/,
  /^Error:/,
  /^RangeError:/,
  /^SyntaxError:/,
];

function isNoise(s: string): boolean {
  return NOISE_RE.some(r => r.test(s));
}

// Tokens que identificam linhas internas do protocolo Signal / Baileys.
// Qualquer linha que contenha qualquer destes tokens será suprimida.
const SIGNAL_LINE_TOKENS: RegExp[] = [
  /\b_chains\b/,
  /\bcurrentRatchet\b/,
  /\bephemeralKeyPair\b/,
  /\bregistrationId\b/,
  /\bpendingPreKey\b/,
  /\blastRemoteEphemeralKey\b/,
  /\bpreviousCounter\b/,
  /\brootKey\b/,
  /\bbaseKey\b/,
  /\bchainKey\b/,
  /\bmessageKeys\b/,
  /\bsignedKeyId\b/,
  /\bpreKeyId\b/,
  /\bstratId\b/,
  /\bindexInfo\b/,
  /\bbaseKeyType\b/,
  /\bclosedAt\b.*\bcreated\b/,
  /\bremoteIdentityKey\b/,
  /\bsignedPreKey\b/,
];

// Padrões de cabeçalho que iniciam um dump de sessão do Baileys
const SIGNAL_HEADER_RE: RegExp[] = [
  /(?:Closing|Opening|Saving|Loading|Decrypting|Encrypting)\s+session/i,
  /SessionEntry\s*\{/i,
  /METRICAS\s*\{/i,
];

function isSignalLine(line: string): boolean {
  return SIGNAL_LINE_TOKENS.some(r => r.test(line));
}

function isSignalHeader(line: string): boolean {
  return SIGNAL_HEADER_RE.some(r => r.test(line));
}

// Absorve os dumps de várias linhas, do cabeçalho até o fechamento do objeto.

class BaileysAbsorber {
  #depth       = 0;  // profundidade de chaves { } - 0 = fora de um dump
  #linesEaten  = 0;  // linhas suprimidas no dump atual (para debug)

  /** Processa uma string (possivelmente multi-linha) vinda do stdout/console. */
  process(raw: string): string | null {
    // Processa linha a linha para rastrear { } corretamente
    const lines = raw.split('\n');
    const output: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === "") continue;

      const result = this.#processLine(trimmed);
      if (result !== null) output.push(result);
    }

    return output.length > 0 ? output.join('\n') : null;
  }

  #processLine(line: string): string | null {
    // Dentro de um dump ativo
    if (this.#depth > 0) {
      // Conta chaves para detectar o fim do dump
      for (const ch of line) {
        if (ch === '{') this.#depth++;
        if (ch === '}') this.#depth--;
      }
      this.#linesEaten++;
      // Quando depth volta a 0, o dump terminou - silenciamos a linha final
      if (this.#depth <= 0) {
        this.#depth = 0;
        this.#linesEaten = 0;
      }
      return null; // suprime linha interna do dump
    }

    // Fora de dump - verifica se é cabeçalho ou token isolado
    if (isSignalHeader(line)) {
      // Início de um dump: conta chaves na própria linha de cabeçalho
      this.#linesEaten = 0;
      for (const ch of line) {
        if (ch === '{') this.#depth++;
        if (ch === '}') this.#depth--;
      }
      // Extrai resumo: remove prefixo [INFO]/[WARN] e trunca
      const cleaned = line
        .replace(/^\s*\[(?:INFO|WARN|DEBUG|ERROR|TRACE)\]\s*/i, '')
        .replace(/\{[\s\S]*$/, '{…}')   // substitui payload inline por {…}
        .trim();
      const maxLen = 100;
      const summary = cleaned.length > maxLen
        ? cleaned.slice(0, maxLen - 1) + '\u2026'
        : cleaned;
      // Se o dump era de apenas uma linha (depth já voltou a 0), reseta
      if (this.#depth <= 0) {
        this.#depth = 0;
      }
      return `{baileys} ${summary}`;
    }

    // Linha isolada com tokens do Signal (sem header precedente)
    if (isSignalLine(line)) return null;

    return line; // linha normal - passa
  }

  /** Reseta o estado (útil ao reinstalar o interceptor). */
  reset(): void {
    this.#depth      = 0;
    this.#linesEaten = 0;
  }
}

// Instância singleton do absorvedor - compartilhada entre console e stdout
const baileysAbsorber = new BaileysAbsorber();

// Captura chamadas a console antes do interceptor de stdout.

const _origConsoleLog  = console.log.bind(console)  as (...a: unknown[]) => void;
const _origConsoleInfo = console.info.bind(console) as (...a: unknown[]) => void;
const _origConsoleWarn = console.warn.bind(console) as (...a: unknown[]) => void;

function patchConsole(onFiltered: (line: string) => void): () => void {
  const filter = (...args: unknown[]): string | null => {
    const raw = args
      .map((a) => (typeof a === 'string' ? a : String(a)))
      .join(' ')
      .replace(/\x1b\[[0-9;]*[mGKHFJA-Za-z]/g, '') // strip ANSI
      .trim();
    if (raw === "") return null;
    return baileysAbsorber.process(raw);
  };

  console.log  = (...args: unknown[]) => { const r = filter(...args); if (r !== null) { _origConsoleLog(r);  onFiltered(r); } };
  console.info = (...args: unknown[]) => { const r = filter(...args); if (r !== null) { _origConsoleInfo(r); onFiltered(r); } };
  console.warn = (...args: unknown[]) => { const r = filter(...args); if (r !== null) { _origConsoleWarn(r); onFiltered(r); } };

  return () => {
    console.log  = _origConsoleLog;
    console.info = _origConsoleInfo;
    console.warn = _origConsoleWarn;
    baileysAbsorber.reset();
  };
}

// Captura escritas diretas em stdout/stderr.

function installInterceptors(
  onStdout: WriteInterceptor,
  onStderr: WriteInterceptor,
): () => void {
  type WriteFn = (chunk: unknown, ...args: unknown[]) => boolean;
  const origOut = process.stdout.write.bind(process.stdout) as WriteFn;
  const origErr = process.stderr.write.bind(process.stderr) as WriteFn;

  (process.stdout as unknown as { write: WriteFn }).write = function(chunk: unknown, ...args: unknown[]) {
    const str   = typeof chunk === 'string' ? chunk : String(chunk);
    const clean = str.replace(/\x1b\[[0-9;]*[mGKHFJA-Za-z]/g, '').trim();
    if (clean !== "" && !isNoise(clean)) {
      // Passa pelo absorvedor de Baileys linha a linha
      const result = baileysAbsorber.process(clean);
      if (result !== null) onStdout(result);
    }
    return origOut(chunk, ...args);
  };

  (process.stderr as unknown as { write: WriteFn }).write = function(chunk: unknown, ...args: unknown[]) {
    const str   = typeof chunk === 'string' ? chunk : String(chunk);
    const clean = str.replace(/\x1b\[[0-9;]*[mGKHFJA-Za-z]/g, '').trim();
    if (clean !== "" && !isNoise(clean)) {
      const result = baileysAbsorber.process(clean);
      if (result !== null) onStderr(result);
    }
    return origErr(chunk, ...args);
  };

  return () => {
    (process.stdout as unknown as { write: WriteFn }).write = origOut;
    (process.stderr as unknown as { write: WriteFn }).write = origErr;
    baileysAbsorber.reset();
  };
}

export class IrisDisplay {
  static #instance: IrisDisplay | null = null;
  static getInstance(): IrisDisplay {
    IrisDisplay.#instance ??= new IrisDisplay();
    return IrisDisplay.#instance;
  }
  private constructor() {}

  // Estado
  #initialized  = false;
  #forceDisabled = false;
  #useFallback  = false;
  readonly #startTime    = Date.now();
  #version      = '2.1.0';
  #botStatus    = 'Inicializando\u2026';
  #filter: EventFilter = 'all';
  readonly #stats        = { msgs: 0, cmds: 0, errors: 0 };
  readonly #cpuSampler   = new CpuSampler();
  readonly #ramHistory:  number[] = [];
  #latencyMs    = 0;
  #pluginCount  = 0;
  #dbStatus     = 'OK';

  #screen:  BlessedWidget | null = null;
  #header:  BlessedWidget | null = null;
  #logBox:  ScrollBox | null = null;
  #evtBox:  ScrollBox | null = null;
  #metBox:  BlessedWidget | null = null;
  #errBox:  ScrollBox | null = null;
  #stsBar:  BlessedWidget | null = null;

  #uptimeTimer:  ReturnType<typeof setInterval> | null = null;
  #metricsTimer: ReturnType<typeof setInterval> | null = null;
  #uninstall:    (() => void) | null = null;

  readonly #preInitBuffer: Array<() => void> = [];

  // Init

  /** Habilita ou desabilita o display. */
  setEnabled(enabled: boolean): void {
    if (this.#initialized) return; // tarde demais — já iniciado
    this.#forceDisabled = !enabled;
  }

  /** Retorna se o display está habilitado e em uso (não fallback). */
  get isActive(): boolean {
    return this.#initialized && !this.#useFallback && !this.#forceDisabled;
  }

  init(opts: { version?: string; pluginCount?: number } = {}): void {
    if (this.#initialized) return;
    if (opts.version != null)     this.#version    = opts.version;
    if (opts.pluginCount != null) this.#pluginCount = opts.pluginCount;

    // Desabilitado pelo operador via setEnabled(false)
    if (this.#forceDisabled) {
      this.#useFallback = true;
      this.#initialized = true;
      this.#flushBuffer();
      return;
    }

    if (!IS_TTY) {
      this.#useFallback = true;
      this.#initialized = true;
      this.#flushBuffer();
      return;
    }

    try {
      this.#buildLayout();
      this.#installInterceptors();
      this.#startTimers();
      this.#initialized = true;
      this.#flushBuffer();
    } catch (e) {
      this.#useFallback = true;
      this.#initialized = true;
      this.#flushBuffer();
      process.stderr.write(`[display] fallback: ${String(e)}\n`);
    }
  }

  // API pública

  logSystem(entry: SystemLogEntry): void {
    if (!this.#initialized) { this.#preInitBuffer.push(() => { this.logSystem(entry); }); return; }
    if (entry.level === 'error' || entry.level === 'fatal') this.#stats.errors++;
    if (this.#useFallback) { this.#fbSystem(entry); return; }

    const isError = entry.level === 'error' || entry.level === 'fatal' || entry.level === 'warn';
    const icon    = { info: '\u2713', warn: '\u26a0', error: '\u2715', fatal: '\u2620', debug: '\u00b7' }[entry.level];
    const fieldsStr = safeStringifyFields(entry.fields);
    const ext     = fieldsStr !== '' ? `  ${fieldsStr}` : '';
    const line    = `${ts()} ${icon} [${entry.scope}] ${trunc(entry.message, 300)}${ext}`;

    if (isError) this.#errBox?.addLine(line);
    else         this.#logBox?.addLine(line);
    this.#render();
  }

  logMessage(entry: MessageLogEntry): void {
    if (!this.#initialized) { this.#preInitBuffer.push(() => { this.logMessage(entry); }); return; }
    this.#stats.msgs++;
    if (this.#useFallback) { this.#fbMessage(entry); return; }

    if (this.#filter === 'cmds' && !entry.isCmd) { this.#updateHeader(); this.#render(); return; }
    if (this.#filter === 'msgs' && entry.isCmd)  { this.#updateHeader(); this.#render(); return; }

    this.#latencyMs = Number(entry.procTime) * 1000;
    for (const l of this.#buildMsgLines(entry)) this.#evtBox?.addLine(l);
    this.#updateHeader();
    this.#render();
  }

  logCommand(entry: CommandLogEntry): void {
    if (!this.#initialized) { this.#preInitBuffer.push(() => { this.logCommand(entry); }); return; }
    this.#stats.cmds++;
    if (this.#useFallback) { this.#fbCommand(entry); return; }

    if (this.#filter === 'msgs') { this.#updateHeader(); this.#render(); return; }

    this.#latencyMs = entry.durationMs;
    for (const l of this.#buildCmdLines(entry)) this.#evtBox?.addLine(l);
    this.#updateHeader();
    this.#render();
  }

  setStatus(status: string, _botId?: string): void {
    this.#botStatus = status;
    if (this.#initialized && !this.#useFallback) { this.#updateHeader(); this.#render(); }
  }

  setPluginCount(n: number): void {
    this.#pluginCount = n;
    if (this.#initialized && !this.#useFallback) { this.#updateMetrics(); this.#render(); }
  }

  setDbStatus(status: string): void {
    this.#dbStatus = status;
    if (this.#initialized && !this.#useFallback) { this.#updateMetrics(); this.#render(); }
  }

  destroy(): void {
    if (this.#uptimeTimer != null)  clearInterval(this.#uptimeTimer);
    if (this.#metricsTimer != null) clearInterval(this.#metricsTimer);
    this.#uninstall?.();
    try { this.#screen?.destroy?.(); } catch { /* ignore */ }
  }

  // Layout

  #buildLayout(): void {
    this.#screen = blessed.screen({
      smartCSR:     true,
      title:        `Iris v${this.#version}`,
      fullUnicode:  true,
      forceUnicode: true,
    }) as unknown as BlessedWidget;

    this.#screen.on('resize', () => {
      setTimeout(() => { this.#rebuildWidgets(); this.#render(); }, 120);
    });

    this.#rebuildWidgets();
  }

  #rebuildWidgets(): void {
    const screen = this.#screen;
    if (screen == null) return;

    for (const w of [
      this.#header,
      this.#logBox?.widget,
      this.#evtBox?.widget,
      this.#metBox,
      this.#errBox?.widget,
      this.#stsBar,
    ]) {
      if (w != null) try { screen.remove?.(w); } catch { /* ignore */ }
    }

    // Dimensões mínimas para não gerar NaN/negativo
    const W = Math.max(80, toDim(screen.width, 120));
    const H = Math.max(24, toDim(screen.height, 40));

    const leftW  = Math.floor(W * 0.42);
    const rightW = W - leftW;
    const bodyH  = Math.max(12, H - 5);   // 5 = header(2) + stsBar(1) + margens(2)
    const topH   = Math.max(6, Math.floor(bodyH * 0.62));
    const botH   = Math.max(4, bodyH - topH);

    const bdr = { type: 'line' as const };

    // Header
    this.#header = blessed.box({
      top: 0, left: 0, width: W, height: 2,
      content: this.#mkHeader(),
      style: { fg: 'white', bg: 'black' },
    }) as unknown as BlessedWidget;

    // LOGS INFO
    this.#logBox = new ScrollBox({
      top: 2, left: 0, width: leftW, height: topH,
      label: ' \ud83d\udccb LOGS (INFO) ',
      border: bdr,
      style: {
        fg: 'white', bg: 'black',
        border: { fg: 'blue' },
        label: { fg: 'cyan', bold: true },
      },
    }, 500);

    // EVENTOS
    this.#evtBox = new ScrollBox({
      top: 2, left: leftW, width: rightW, height: topH,
      label: ' \ud83d\udcac EVENTOS ',
      tags: true,
      border: bdr,
      style: {
        fg: 'white', bg: 'black',
        border: { fg: 'blue' },
        label: { fg: 'cyan', bold: true },
      },
    }, 500);

    // METRICAS
    this.#metBox = blessed.box({
      top: 2 + topH, left: 0, width: leftW, height: botH,
      label: ' \ud83d\udcca M\u00c9TRICAS ',
      border: bdr,
      content: this.#mkMetrics(),
      style: {
        fg: 'white', bg: 'black',
        border: { fg: 'blue' },
        label: { fg: 'yellow', bold: true },
      },
    }) as unknown as BlessedWidget;

    // ERROS / ALERTAS
    this.#errBox = new ScrollBox({
      top: 2 + topH, left: leftW, width: rightW, height: botH,
      label: ' \u26a0 ERROS / ALERTAS ',
      border: bdr,
      style: {
        fg: 'white', bg: 'black',
        border: { fg: 'red' },
        label: { fg: 'red', bold: true },
      },
    }, 300);

    // Status bar
    this.#stsBar = blessed.box({
      bottom: 0, left: 0, width: W, height: 1,
      content: this.#mkStatusBar(),
      style: { fg: 'gray', bg: 'black' },
    }) as unknown as BlessedWidget;

    screen.append?.(this.#header);
    screen.append?.(this.#logBox.widget);
    screen.append?.(this.#evtBox.widget);
    screen.append?.(this.#metBox);
    screen.append?.(this.#errBox.widget);
    screen.append?.(this.#stsBar);

    // Marca como attached APÓS o append para ScrollBox liberar o flush
    this.#logBox.markAttached();
    this.#evtBox.markAttached();
    this.#errBox.markAttached();

    this.#bindKeys();
  }

  #bindKeys(): void {
    const screen = this.#screen;
    if (screen == null) return;

    screen.unkey?.(['q','C-c','f1','f2','f3','tab','up','down','pageup','pagedown']);

    screen.key?.(['q','C-c'], () => { this.destroy(); process.exit(0); });

    screen.key?.('f1', () => { this.#filter = 'all';  this.#updateStatusBar(); });
    screen.key?.('f2', () => { this.#filter = 'msgs'; this.#updateStatusBar(); });
    screen.key?.('f3', () => { this.#filter = 'cmds'; this.#updateStatusBar(); });

    screen.key?.('up',       () => { this.#evtBox?.scroll(-1);  this.#render(); });
    screen.key?.('down',     () => { this.#evtBox?.scroll(1);   this.#render(); });
    screen.key?.('pageup',   () => { this.#evtBox?.scroll(-10); this.#render(); });
    screen.key?.('pagedown', () => { this.#evtBox?.scroll(10);  this.#render(); });

    let _focusIdx = 0;
    screen.key?.('tab', () => {
      _focusIdx = (_focusIdx + 1) % 2;
      const targets = [this.#logBox?.widget, this.#evtBox?.widget];
      targets[_focusIdx]?.focus?.();
      this.#render();
    });
  }

  // Interceptores

  #installInterceptors(): void {
    let _intercepting = false;

    // Callback compartilhado para linhas que passaram por todos os filtros
    const onStdoutLine = (chunk: string): void => {
      if (_intercepting) return;
      _intercepting = true;
      try {
        this.#logBox?.addLine(`${ts()} ${chunk}`);
        this.#render();
      } finally { _intercepting = false; }
    };

    // Camada 1: patch de console.log/info/warn - captura chamadas diretas do Baileys
    const uninstallConsole = patchConsole(onStdoutLine);

    // Camada 2: interceptor de process.stdout.write - captura qualquer escrita direta
    const uninstallStdout = installInterceptors(
      onStdoutLine,
      (chunk) => {
        if (_intercepting) return;
        _intercepting = true;
        try {
          this.#errBox?.addLine(`${ts()} \u2715 ${chunk}`);
          this.#stats.errors++;
          this.#updateHeader();
          this.#render();
        } finally { _intercepting = false; }
      },
    );

    this.#uninstall = () => { uninstallConsole(); uninstallStdout(); };
  }

  // Conteúdo

  #mkHeader(): string {
    const uptime = fmtUptime(Date.now() - this.#startTime);
    const cpu    = this.#cpuSampler.latest;
    const rssMb  = Math.round(memoryUsage().rss / 1024 / 1024);
    const isOnline = this.#botStatus.toLowerCase().includes('conectado') ||
                     this.#botStatus.toLowerCase().includes('online');
    const statusDot = isOnline ? '\u25cf' : '\u25cc';
    const errsTag   = this.#stats.errors > 0 ? `  \u26a0 Erros: ${this.#stats.errors}` : '';
    const cpuBar    = cpu  >= 80 ? '\u2588\u2588\u2588' : cpu >= 50 ? '\u2588\u2588\u2591' : '\u2588\u2591\u2591';
    const ramBar    = rssMb >= 512 ? '\u2588\u2588\u2588' : rssMb >= 256 ? '\u2588\u2588\u2591' : '\u2588\u2591\u2591';

    return [
      `  \u2584\u2584 IRIS v${this.#version}  \u2502  ${statusDot} ${this.#botStatus}  \u2502  Uptime: ${uptime}${errsTag}`,
      `  CPU ${cpuBar} ${cpu}%  \u2502  RAM ${ramBar} ${rssMb}MB  \u2502  Msgs: ${this.#stats.msgs}  \u2502  Cmds: ${this.#stats.cmds}  \u2502  Plugins: ${this.#pluginCount}`,
    ].join('\n');
  }

  #mkMetrics(): string {
    const cpu    = this.#cpuSampler.latest;
    const mem    = memoryUsage();
    const rssMb  = Math.round(mem.rss / 1024 / 1024);
    const maxRam = this.#ramHistory.length !== 0 && !Number.isNaN(this.#ramHistory.length) ? Math.max(1, ...this.#ramHistory) : 1;
    const cpuSpark = this.#cpuSampler.history.length > 1
      ? sparkline(this.#cpuSampler.history, 100)
      : '\u2500'.repeat(12);
    const ramSpark = this.#ramHistory.length > 1
      ? sparkline(this.#ramHistory, maxRam)
      : '\u2500'.repeat(12);
    const latStr  = this.#latencyMs > 0 ? `${this.#latencyMs.toFixed(0)}ms` : '--';
    const heapMb  = Math.round(mem.heapTotal / 1024 / 1024);
    const extMb   = Math.round((mem.external > 0 && !Number.isNaN(mem.external) ? mem.external : 0) / 1024 / 1024);

    return [
      '',
      `  CPU  ${cpuSpark}  ${cpu}%`,
      `  RAM  ${ramSpark}  ${rssMb}MB`,
      '',
      `  \u23f1 Lat\u00eancia : ${latStr}`,
      `  \ud83d\uddc2 Heap    : ${heapMb}MB`,
      `  \ud83d\udce6 Externo : ${extMb}MB`,
      '',
      `  \ud83e\udde9 Plugins : ${this.#pluginCount}`,
      `  \ud83d\uddc4 DB      : ${this.#dbStatus}`,
    ].join('\n');
  }

  #mkStatusBar(): string {
    const f    = this.#filter;
    const tudo = f === 'all'  ? '[F1:Tudo]' : 'F1:Tudo';
    const msgs = f === 'msgs' ? '[F2:Msgs]' : 'F2:Msgs';
    const cmds = f === 'cmds' ? '[F3:Cmds]' : 'F3:Cmds';
    const filt = `${tudo}  ${msgs}  ${cmds}`;
    return `  ${filt}   \u2191\u2193 PgUp PgDn: scroll eventos   Tab: alternar foco   q/Ctrl+C: sair`;
  }

  #buildMsgLines(e: MessageLogEntry): string[] {
    const widgetW = this.#evtBox?.widget.width as number | undefined;
    const W      = Math.max(30, ((widgetW != null && widgetW > 0 && !Number.isNaN(widgetW)) ? widgetW : 60) - 4);
    const BAR    = '\u2500'.repeat(Math.min(W - 2, 50));
    const typeTag = e.isCmd
      ? `COMANDO ~ ${(e.type !== '' ? e.type : 'text').toUpperCase()}`
      : (e.type !== '' ? e.type : 'text').toUpperCase();
    const preview = e.isCmd
      ? `${e.prefix ?? '!'}${(e.command ?? '?').toUpperCase()}`
      : trunc(e.body ?? '?', Math.min(W - 16, 40)) + '\u2026';
    const ownerBadge = e.isOwner  ? ' {yellow-fg}[DONO]{/}'  : '';
    const botBadge   = e.isBotMsg != null ? ' {gray-fg}[BOT]{/}'     : '';
    const grpBadge   = e.isGroup  ? ' {cyan-fg}[GRUPO]{/}'   : ' {blue-fg}[PV]{/}';
    const scope      = e.isGroup  ? trunc(e.groupName ?? e.chatId, 22) : 'Privado';
    const flagLine   = e.flags != null && e.flags.length > 0
      ? `{gray-fg}  \u25e6 ${e.flags.join(' \u00b7 ')}{/}` : '';
    const typeColor  = e.isCmd ? '{magenta-fg}{bold}' : '{cyan-fg}{bold}';
    const keyColor   = '{blue-fg}';
    const valColor   = '{white-fg}';
    const sepColor   = e.isCmd ? '{magenta-fg}' : '{cyan-fg}';

    return [
      `${sepColor}|\u2500${BAR}\u2518{/}`,
      `${typeColor}|\u25b6 ${typeTag}{/}: ${valColor}${preview}{/}${ownerBadge}${botBadge}${grpBadge}`,
      `${keyColor}|  DATA     {/}${valColor}${e.time}{/}`,
      `${keyColor}|  SISTEMA  {/}${valColor}${e.platform}{/}`,
      `${keyColor}|  PING     {/}${valColor}${e.procTime}s{/}`,
      `${keyColor}|  USU\u00c1RIO  {/}${valColor}${trunc(e.pushname, 22)}{/}  ${keyColor}NUM {/}${valColor}${e.senderNum}{/}`,
      `${keyColor}|  CHAT     {/}${valColor}${trunc(e.chatId, 30)}{/}`,
      `${keyColor}|  LOCAL    {/}${valColor}${scope}{/}`,
      ...(e.patente !== undefined ? [
        `${keyColor}|  PATENTE  {/}{yellow-fg}${e.patente}{/}` +
        (e.level     !== undefined ? `  ${keyColor}LVL {/}{yellow-fg}${e.level}{/}` : '') +
        (e.xp !== undefined && e.requiredXp !== undefined
          ? `  ${keyColor}XP {/}{yellow-fg}${e.xp}/${e.requiredXp}{/}` : ''),
      ] : []),
      ...(e.msgCount !== undefined ? [
        `${keyColor}|  MSGS     {/}${valColor}${e.msgCount}{/}` +
        (e.region !== undefined ? `   ${keyColor}LANG {/}${valColor}${e.region}{/}` : ''),
      ] : []),
      ...(flagLine !== "" ? [flagLine] : []),
      `${sepColor}|\u2500${BAR}\u2510{/}`,
    ];
  }

  #buildCmdLines(e: CommandLogEntry): string[] {
    const _wCmdW = this.#evtBox?.widget.width;
    const W     = Math.max(30, (typeof _wCmdW === 'number' && _wCmdW > 0 && !Number.isNaN(_wCmdW) ? _wCmdW : 60) - 4);
    const BAR   = '\u2500'.repeat(Math.min(W - 2, 50));
    const icon  = e.success ? '{green-fg}\u2714{/}' : '{red-fg}\u2718{/}';
    const dur   = `${e.durationMs.toFixed(1)}ms`;
    const user  = (e.pushname ?? e.userId.replace(/@.*/, '')).slice(0, 22);
    const num   = e.userId.replace(/@.*/, '').slice(0, 20);
    const scope = e.isGroup != null ? trunc(e.groupName ?? e.chatId, 22) : 'Privado';
    const keyColor = '{blue-fg}';
    const valColor = '{white-fg}';

    return [
      `{magenta-fg}|\u2500${BAR}\u2518{/}`,
      `{magenta-fg}{bold}|\u25b6 COMANDO ~ ${e.command.toUpperCase()}{/}  ${icon}  {gray-fg}${dur}{/}`,
      `${keyColor}|  PREFIX   {/}${valColor}${e.prefix ?? '!'}{/}`,
      `${keyColor}|  USU\u00c1RIO  {/}${valColor}${user}{/}  ${keyColor}NUM {/}${valColor}${num}{/}`,
      `${keyColor}|  CHAT     {/}${valColor}${trunc(e.chatId, 30)}{/}`,
      `${keyColor}|  LOCAL    {/}${valColor}${scope}{/}`,
      ...(e.patente !== undefined ? [`${keyColor}|  PATENTE  {/}{yellow-fg}${e.patente}{/}`] : []),
      ...(e.reason != null  ? [`{red-fg}|  MOTIVO   {/}{yellow-fg}${trunc(e.reason, 40)}{/}`] : []),
      ...(e.flags != null && e.flags.length > 0
        ? [`{gray-fg}|  \u25e6 ${e.flags.join(' \u00b7 ')}{/}`] : []),
      `{magenta-fg}|\u2500${BAR}\u2510{/}`,
    ];
  }

  // Atualização

  #updateHeader(): void   { this.#header?.setContent(this.#mkHeader()); }
  #updateMetrics(): void  { this.#metBox?.setContent(this.#mkMetrics()); }

  #updateStatusBar(): void {
    this.#stsBar?.setContent(this.#mkStatusBar());
    this.#render();
  }

  #render(): void {
    try { this.#screen?.render?.(); } catch { /* ignora erros de render transitórios */ }
  }

  // Timers

  #startTimers(): void {
    this.#uptimeTimer = setInterval(() => {
      this.#updateHeader();
      this.#render();
    }, 1_000).unref();

    this.#metricsTimer = setInterval(() => {
      const rssMb = Math.round(memoryUsage().rss / 1024 / 1024);
      this.#cpuSampler.sample();
      this.#ramHistory.push(rssMb);
      if (this.#ramHistory.length > 12) this.#ramHistory.shift();
      this.#updateMetrics();
      this.#render();
    }, 3_000).unref();
  }

  // Buffer pre-init

  #flushBuffer(): void {
    const buf = this.#preInitBuffer.splice(0);
    for (const fn of buf) fn();
  }

  // Fallbacks ANSI

  #fbSystem(e: SystemLogEntry): void {
    const LVL = e.level.toUpperCase().padEnd(5);
    const lc  = e.level==='error'||e.level==='fatal' ? A.re
              : e.level==='warn' ? A.ye
              : e.level==='debug' ? A.gy : A.gr;
    const ext = Object.keys(e.fields ?? {}).length > 0 ? `  ${A.gy}${JSON.stringify(e.fields)}${A.r}` : '';
    const line = IS_TTY
      ? `  ${A.gy}${ts()}${A.r} ${lc}${LVL}${A.r} ${A.gy}[${e.scope}]${A.r} ${e.message}${ext}`
      : `  ${ts()} ${LVL} [${e.scope}] ${e.message}`;
    if (e.level==='error'||e.level==='fatal') process.stderr.write(line+'\n');
    else process.stdout.write(line+'\n');
  }

  #fbMessage(e: MessageLogEntry): void {
    const typeLabel = e.isCmd
      ? `COMANDO ~ ${(e.type !== '' ? e.type : 'text').toUpperCase()}`
      : (e.type !== '' ? e.type : 'text').toUpperCase();
    const preview = e.isCmd
      ? `${e.prefix ?? '!'}${(e.command ?? '?').toUpperCase()}`
      : trunc(e.body ?? '?', 60) + '\u2026';
    const scope = e.isGroup ? trunc(e.groupName ?? e.chatId, 24) : 'Privado';
    const mc    = e.isCmd ? A.mg : A.cy;
    const BAR   = '\u2500'.repeat(46);

    if (IS_TTY) {
      process.stdout.write(
        `\n${A.gy}|\u2500${BAR}\u2518${A.r}\n` +
        `${mc}${A.b}|\u25b6 ${typeLabel}${A.r}: ${A.wh}${preview}${A.r}` +
        (e.isOwner  ? ` ${A.ye}[DONO]${A.r}` : '') +
        (e.isBotMsg != null ? ` ${A.gy}[BOT]${A.r}`  : '') +
        (e.isGroup  ? ` ${A.cy}[GRUPO]${A.r}` : ` ${A.bl}[PV]${A.r}`) + '\n' +
        `${A.bl}|  DATA     ${A.r}${A.wh}${e.time}${A.r}\n` +
        `${A.bl}|  SISTEMA  ${A.r}${A.wh}${e.platform}${A.r}\n` +
        `${A.bl}|  PING     ${A.r}${A.wh}${e.procTime}s${A.r}\n` +
        `${A.bl}|  USU\u00c1RIO  ${A.r}${A.wh}${trunc(e.pushname, 22)}${A.r}  ${A.bl}NUM ${A.r}${A.wh}${e.senderNum}${A.r}\n` +
        `${A.bl}|  CHAT     ${A.r}${A.wh}${trunc(e.chatId, 30)}${A.r}\n` +
        `${A.bl}|  LOCAL    ${A.r}${A.wh}${scope}${A.r}\n` +
        (e.patente !== undefined
          ? `${A.bl}|  PATENTE  ${A.r}${A.ye}${e.patente}${A.r}` +
            (e.level !== undefined ? `  ${A.bl}LVL ${A.r}${A.ye}${e.level}${A.r}` : '') +
            (e.xp !== undefined && e.requiredXp !== undefined
              ? `  ${A.bl}XP ${A.r}${A.ye}${e.xp}/${e.requiredXp}${A.r}` : '') + '\n'
          : '') +
        (e.msgCount !== undefined
          ? `${A.bl}|  MSGS     ${A.r}${A.wh}${e.msgCount}${A.r}` +
            (e.region !== undefined ? `   ${A.bl}LANG ${A.r}${A.wh}${e.region}${A.r}` : '') + '\n'
          : '') +
        (e.flags != null && e.flags.length > 0
          ? `${A.gy}|  \u25e6 ${e.flags.join(' \u00b7 ')}${A.r}\n` : '') +
        `${A.gy}|\u2500${BAR}\u2510${A.r}\n`,
      );
    } else {
      process.stdout.write(
        `[${typeLabel}] ${e.pushname} | ${preview} | ${scope} | ${e.procTime}s\n`,
      );
    }
  }

  #fbCommand(e: CommandLogEntry): void {
    const icon  = e.success ? `${A.gr}\u2714${A.r}` : `${A.re}\u2718${A.r}`;
    const user  = (e.pushname ?? e.userId.replace(/@.*/, '')).slice(0, 22);
    const num   = e.userId.replace(/@.*/, '').slice(0, 20);
    const scope = e.isGroup != null ? trunc(e.groupName ?? e.chatId, 22) : 'Privado';
    const BAR   = '\u2500'.repeat(46);

    if (IS_TTY) {
      process.stdout.write(
        `\n${A.mg}|\u2500${BAR}\u2518${A.r}\n` +
        `${A.mg}${A.b}|\u25b6 COMANDO ~ ${e.command.toUpperCase()}${A.r}  ${icon}  ${A.gy}${e.durationMs.toFixed(1)}ms${A.r}\n` +
        `${A.bl}|  PREFIX   ${A.r}${A.wh}${e.prefix ?? '!'}${A.r}\n` +
        `${A.bl}|  USU\u00c1RIO  ${A.r}${A.wh}${user}${A.r}  ${A.bl}NUM ${A.r}${A.wh}${num}${A.r}\n` +
        `${A.bl}|  CHAT     ${A.r}${A.wh}${trunc(e.chatId, 30)}${A.r}\n` +
        `${A.bl}|  LOCAL    ${A.r}${A.wh}${scope}${A.r}\n` +
        (e.patente !== undefined ? `${A.bl}|  PATENTE  ${A.r}${A.ye}${e.patente}${A.r}\n` : '') +
        (e.reason != null               ? `${A.re}|  MOTIVO   ${A.r}${A.ye}${trunc(e.reason, 40)}${A.r}\n` : '') +
        (e.flags != null && e.flags.length > 0 ? `${A.gy}|  \u25e6 ${e.flags.join(' \u00b7 ')}${A.r}\n` : '') +
        `${A.mg}|\u2500${BAR}\u2510${A.r}\n`,
      );
    } else {
      const ok = e.success ? 'OK' : 'ERRO';
      process.stdout.write(
        `[CMD:${ok}] /${e.command} | ${user} | ${e.durationMs.toFixed(1)}ms` +
        (e.reason != null ? ` | ${e.reason}` : '') + '\n',
      );
    }
  }
}

/** Logger clássico de console - linha por linha, sem UI blessed, sem buffers. */
export class ClassicLogger {
  static #instance: ClassicLogger | null = null;
  static getInstance(): ClassicLogger {
    ClassicLogger.#instance ??= new ClassicLogger();
    return ClassicLogger.#instance;
  }

  readonly #tty = process.stdout.isTTY;

  readonly #A = {
    r: '\x1b[0m', b: '\x1b[1m',
    cy: '\x1b[96m', gr: '\x1b[92m', ye: '\x1b[93m',
    re: '\x1b[91m', mg: '\x1b[95m', gy: '\x1b[90m',
    wh: '\x1b[97m', bl: '\x1b[94m',
  } as const;

  #ts(): string {
    const d = new Date();
    const p = (n: number, w = 2): string => String(n).padStart(w, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  /** Ícone e cor ANSI por level. */
  #levelStyle(level: string): { icon: string; color: string } {
    const map: Record<string, { icon: string; color: string }> = {
      debug: { icon: '·', color: this.#A.gy },
      info:  { icon: '✦', color: this.#A.gr },
      warn:  { icon: '⚠', color: this.#A.ye },
      error: { icon: '✖', color: this.#A.re },
      fatal: { icon: '☠', color: this.#A.re },
    };
    return map[level] ?? { icon: '?', color: this.#A.wh };
  }

  logSystem(entry: SystemLogEntry): void {
    const { icon, color } = this.#levelStyle(entry.level);
    const lvl   = entry.level.toUpperCase().padEnd(5);
    const fieldsStr = safeStringifyFields(entry.fields);
    const extra = fieldsStr !== ''
      ? `  ${this.#tty ? this.#A.gy : ''}${fieldsStr}${this.#tty ? this.#A.r : ''}`
      : '';
    const message = trunc(entry.message, 300);

    const line = this.#tty
      ? `${this.#A.gy}${this.#ts()}${this.#A.r} ${color}${icon} ${lvl}${this.#A.r} ${this.#A.gy}[${entry.scope}]${this.#A.r} ${message}${extra}`
      : `${this.#ts()} ${icon} ${lvl} [${entry.scope}] ${message}${extra}`;

    const stream = entry.level === 'error' || entry.level === 'fatal'
      ? process.stderr : process.stdout;
    stream.write(line + '\n');
  }

  logMessage(entry: MessageLogEntry): void {
    if (!this.#tty) {
      const tag  = entry.isCmd ? `CMD:${entry.command ?? '?'}` : `MSG:${entry.type}`;
      const who  = trunc(entry.pushname, 22);
      const body = entry.isCmd
        ? `${entry.prefix ?? ''}${entry.command ?? '?'}`
        : trunc(entry.body ?? '', 60);
      process.stdout.write(
        `${this.#ts()} [${tag}] ${who} | ${body} | ${entry.isGroup ? trunc(entry.groupName ?? entry.chatId, 24) : 'PV'} | ${entry.procTime}s\n`
      );
      return;
    }

    const mc   = entry.isCmd ? this.#A.mg : this.#A.cy;
    const tag  = entry.isCmd
      ? `${this.#A.b}▶ CMD ${this.#A.r}${mc}${(entry.command ?? '?').toUpperCase()}${this.#A.r}`
      : `${mc}▶ MSG ${(orElse(entry.type, 'text')).toUpperCase()}${this.#A.r}`;
    const who  = `${this.#A.wh}${trunc(entry.pushname, 22)}${this.#A.r}`;
    const chat = entry.isGroup
      ? `${this.#A.cy}[G]${this.#A.r} ${this.#A.gy}${trunc(entry.groupName ?? entry.chatId, 24)}${this.#A.r}`
      : `${this.#A.bl}[PV]${this.#A.r}`;
    const ping = `${this.#A.gy}${entry.procTime}s${this.#A.r}`;
    const own  = entry.isOwner ? ` ${this.#A.ye}[DONO]${this.#A.r}` : '';

    process.stdout.write(
      `${this.#A.gy}${this.#ts()}${this.#A.r} ${tag} ${who}${own} ${chat} ${ping}\n`
    );
  }

  logCommand(entry: CommandLogEntry): void {
    const icon = entry.success
      ? `${this.#tty ? this.#A.gr : ''}✔${this.#tty ? this.#A.r : ''}`
      : `${this.#tty ? this.#A.re : ''}✘${this.#tty ? this.#A.r : ''}`;
    const dur  = `${entry.durationMs.toFixed(1)}ms`;
    const user = trunc(entry.pushname ?? entry.userId.replace(/@.*/, ''), 22);
    const chat = entry.isGroup === true
      ? trunc(entry.groupName ?? entry.chatId, 24)
      : 'PV';
    const reason = entry.reason != null ? ` | ${trunc(entry.reason, 40)}` : '';

    const line = this.#tty
      ? `${this.#A.gy}${this.#ts()}${this.#A.r} ${icon} ${this.#A.mg}${this.#A.b}/${entry.command}${this.#A.r} ${this.#A.wh}${user}${this.#A.r} ${this.#A.gy}${chat}${this.#A.r} ${this.#A.bl}${dur}${this.#A.r}${reason}`
      : `${this.#ts()} ${entry.success ? 'OK' : 'ERR'} /${entry.command} ${user} ${chat} ${dur}${reason}`;

    process.stdout.write(line + '\n');
  }

  // Métodos no-op para manter compatibilidade de API com IrisDisplay
  setEnabled(_v: boolean): void { /* no-op no modo clássico */ }
  setStatus(_s: string, _id?: string): void { /* no-op */ }
  setPluginCount(_n: number): void { /* no-op */ }
  setDbStatus(_s: string): void { /* no-op */ }
  setLatency(_ms: number): void { /* no-op */ }
  init(_opts?: { version?: string; pluginCount?: number }): void { /* no-op */ }
  destroy(): void { /* no-op */ }
  get isActive(): boolean { return false; }
}

/** Tipo de display configurável. */
export type DisplayMode = 'blessed' | 'classic' | 'fallback';

/** Interface comum entre IrisDisplay e ClassicLogger. */
export interface IDisplay {
  logSystem(entry: SystemLogEntry): void;
  logMessage(entry: MessageLogEntry): void;
  logCommand(entry: CommandLogEntry): void;
  setEnabled(v: boolean): void;
  setStatus(status: string, botId?: string): void;
  setPluginCount(n: number): void;
  init(opts?: { version?: string; pluginCount?: number }): void;
  destroy(): void;
  readonly isActive: boolean;
}

// Singleton exportado
export const irisDisplay = IrisDisplay.getInstance();