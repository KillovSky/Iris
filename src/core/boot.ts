// Sistema de boot visual profissional da Íris.

import { performance }           from 'node:perf_hooks';
import { memoryUsage, cpuUsage } from 'node:process';

const IS_TTY = process.stdout.isTTY;

const C = {
  reset:   IS_TTY ? '\x1b[0m'  : '',
  bold:    IS_TTY ? '\x1b[1m'  : '',
  dim:     IS_TTY ? '\x1b[2m'  : '',
  // Primeiro plano
  red:     IS_TTY ? '\x1b[31m' : '',
  green:   IS_TTY ? '\x1b[32m' : '',
  yellow:  IS_TTY ? '\x1b[33m' : '',
  blue:    IS_TTY ? '\x1b[34m' : '',
  magenta: IS_TTY ? '\x1b[35m' : '',
  cyan:    IS_TTY ? '\x1b[36m' : '',
  white:   IS_TTY ? '\x1b[37m' : '',
  gray:    IS_TTY ? '\x1b[90m' : '',
  // Fundos
  bgBlue:  IS_TTY ? '\x1b[44m' : '',
  bgGreen: IS_TTY ? '\x1b[42m' : '',
  bgRed:   IS_TTY ? '\x1b[41m' : '',
} as const;

const SPINNERS = {
  dots:  ['⠋', '⠙', '⠹', '⠸', '⼴', '⠦', '⠧', '⠇', '⠏'],
  pulse: ['◐', '◓', '◑', '◒'],
  line:  ['⠂', '–', '-'],
  bar:   ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█', '▇', '▆', '▅', '▄', '▃', '▂'],
} as const;

type SpinnerType = keyof typeof SPINNERS;

class Spinner {
  readonly #frames: readonly string[];
  #idx = 0;

  constructor(type: SpinnerType = 'dots') {
    this.#frames = SPINNERS[type];
  }

  next(): string {
    const frame = this.#frames[this.#idx] ?? '⠋';
    this.#idx = (this.#idx + 1) % this.#frames.length;
    return frame;
  }

  reset(): void { this.#idx = 0; }
}

interface TaskEntry {
  status:    'pending' | 'running' | 'done' | 'failed';
  startTime: number;
  endTime?:  number;
}

export interface BootLoggerOptions {
  spinnerType?: SpinnerType;
  showMetrics?: boolean;
}

/** Logger de boot visual - exibe banner, tasks e summary. */
export type BootLogSink = (level: 'info' | 'warn' | 'error', line: string) => void;

export class BootLogger {
  readonly #tasks   = new Map<string, TaskEntry>();
  readonly #spinner = new Spinner();
  #statusLine       = '';
  #sink: BootLogSink | null = null;

  /** Conecta um sink - logs vão para o callback ao invés do console. */
  setSink(sink: BootLogSink): void { this.#sink = sink; }

  /** Remove o sink - volta a escrever no console. */
  clearSink(): void { this.#sink = null; }

  /** Escreve uma linha: usa o sink se disponível, senão console. */
  #write(level: 'info' | 'warn' | 'error', line: string): void {
    if (this.#sink != null) { this.#sink(level, line); return; }
    if (level === 'error') console.error(line);
    else console.log(line);
  }

  // Banner

  /** Exibe o banner ASCII art da Íris. */
  banner(version: string): void {
    if (IS_TTY) process.stdout.write('\x1Bc'); // clear screen (ANSI)

    const lines = [
      `  ${C.bold}${C.white}Projeto Íris${C.reset}  ${C.dim}v${version}${C.reset}`,
      `  ${C.dim}TypeScript • Node.js • WhatsApp${C.reset}`,
      `  ${C.dim}${'─'.repeat(34)}${C.reset}`,
      '',
    ];

    console.log(lines.join('\n'));
  }

  // Tasks

  /** Inicia uma task de boot. */
  start(name: string): void {
    this.#tasks.set(name, { status: 'running', startTime: performance.now() });
    const icon = `${C.cyan}${this.#spinner.next()}${C.reset}`;
    this.#write('info', `  ${icon} ${C.dim}${name}${C.reset}`);
  }

  /** Marca uma task como concluída com sucesso. */
  success(name: string, detail?: string): void {
    const task = this.#tasks.get(name);
    if (task != null) { task.status = 'done'; task.endTime = performance.now(); }
    const elapsed = task != null ? this.#ms(task.startTime, task.endTime!) : '';
    const msg     = detail != null ? `  ${C.gray}${detail}${C.reset}` : '';
    this.#write('info', `  ${C.green}✓${C.reset} ${name}${elapsed}${msg}`);
  }

  /** Marca uma task como falha. */
  fail(name: string, err?: string | Error): void {
    const task = this.#tasks.get(name);
    if (task != null) { task.status = 'failed'; task.endTime = performance.now(); }
    const elapsed   = task != null ? this.#ms(task.startTime, task.endTime!) : '';
    const rawErrMsg = typeof err === 'string' ? err : (err?.message ?? '');
    const errMsg    = rawErrMsg.replace(/[\r\n\t\x00-\x1f]+/g, ' ').trim().slice(0, 300);
    const errSuffix = errMsg !== "" ? `  ${C.red}${C.dim}${errMsg}${C.reset}` : '';
    this.#write('error', `  ${C.red}✕${C.reset} ${C.red}${name}${C.reset}${elapsed}${errSuffix}`);
  }

  // Logs simples

  info(message: string, data?: Record<string, unknown>): void {
    const fieldsStr = safeStringifyBootFields(data);
    const extra = fieldsStr !== '' ? `  ${C.dim}${fieldsStr}${C.reset}` : '';
    this.#write('info', `  ${C.cyan}ℹ${C.reset} ${message}${extra}`);
  }

  warn(message: string, data?: Record<string, unknown>): void {
    const fieldsStr = safeStringifyBootFields(data);
    const extra = fieldsStr !== '' ? `  ${C.dim}${fieldsStr}${C.reset}` : '';
    this.#write('warn', `  ${C.yellow}⚠${C.reset} ${message}${extra}`);
  }

  error(message: string, data?: Record<string, unknown>): void {
    const fieldsStr = safeStringifyBootFields(data);
    const extra = fieldsStr !== '' ? `  ${C.dim}${fieldsStr}${C.reset}` : '';
    this.#write('error', `  ${C.red}✕${C.reset} ${message}${extra}`);
  }

  /** Linha em branco. */
  separator(char = '─', width = 36): void {
    this.#write('info', `  ${C.dim}${char.repeat(width)}${C.reset}`);
  }

  // QR Code

  /** Exibe aviso de QR Code (o QR em si é renderizado externamente). */
  qrReady(label = 'Escaneie o QR Code no WhatsApp'): void {
    this.#write('info', '');
    this.#write('info', `  ${C.yellow}▣${C.reset} ${C.bold}${label}${C.reset}`);
    this.#write('info', `  ${C.dim}Aguardando conexão…${C.reset}`);
    this.#write('info', '');
  }

  /** Exibe status de conexão. */
  connectionStatus(state: 'connecting' | 'open' | 'close', detail?: string): void {
    const icons: Record<string, string> = {
      connecting: `${C.yellow}◌${C.reset}`,
      open:       `${C.green}●${C.reset}`,
      close:      `${C.red}○${C.reset}`,
    };
    const labels: Record<string, string> = {
      connecting: 'Conectando…',
      open:       'Conectado',
      close:      'Desconectado',
    };
    const d = detail != null ? `  ${C.dim}${detail}${C.reset}` : '';
    this.#write('info', `  ${icons[state] ?? '?'} ${labels[state] ?? state}${d}`);
  }

  // Status animado (TTY)

  /** Atualiza a linha de status animado (apenas em TTY, apenas sem sink). */
  status(message: string): void {
    // Com sink ativo (display blessed), status animado não faz sentido
    if (this.#sink != null) return;
    if (!IS_TTY) return;
    const spin = this.#spinner.next();
    this.#statusLine = `  ${C.cyan}${spin}${C.reset} ${message}`;
    process.stdout.write(`\r${this.#statusLine}   `);
  }

  /** Limpa a linha de status animado. */
  clearStatus(): void {
    if (this.#sink != null) return;
    if (!IS_TTY || this.#statusLine === "") return;
    process.stdout.write(`\r${' '.repeat(this.#statusLine.length + 4)}\r`);
    this.#statusLine = '';
  }

  // Summary

  /** Exibe resumo final de boot. */
  summary(stats: {
    pluginsLoaded: number;
    totalTime:     number;
    memoryMb:      number;
    botName?:      string;
    version?:      string;
  }): void {
    this.#write('info', '');
    this.separator();
    this.#write('info', '');
    this.#write('info', `  ${C.green}${C.bold}✓ Íris pronta${C.reset}${stats.botName != null ? `  ${C.dim}(${stats.botName})${C.reset}` : ''}`);
    this.#write('info', '');
    this.#write('info', `  ${C.cyan}Plugins carregados${C.reset}  ${C.bold}${stats.pluginsLoaded}${C.reset}`);
    this.#write('info', `  ${C.cyan}Tempo de boot${C.reset}       ${C.bold}${(stats.totalTime / 1000).toFixed(2)}s${C.reset}`);
    this.#write('info', `  ${C.cyan}Memória (heap)${C.reset}      ${C.bold}${stats.memoryMb} MB${C.reset}`);
    if (stats.version != null) {
      this.#write('info', `  ${C.cyan}Versão${C.reset}             ${C.bold}v${stats.version}${C.reset}`);
    }
    this.#write('info', '');
    this.separator();
    this.#write('info', '');
  }
  // Privado

  #ms(start: number, end: number): string {
    const ms = end - start;
    const s  = ms < 1000 ? `${ms.toFixed(0)}ms` : `${(ms / 1000).toFixed(2)}s`;
    return `  ${C.dim}${s}${C.reset}`;
  }
}

/** 0 = nada, 1 = todas as mensagens, 2 = só não-comandos, 3 = só comandos. */
export interface MessageLoggerOptions {
  consoleType:  0 | 1 | 2 | 3;
  colorSet?:    readonly string[];
}

/** Dados da mensagem a exibir no log. */
export interface MessageLogData {
  isCmd:          boolean;
  typeFormatted:  string;
  prefix?:        string;
  command?:       string;
  body?:          string;
  time:           string;
  platform:       string;
  procTime:       string | number;
  pushname?:      string;
  originalName?:  string;
  chatId?:        string;
  senderNum?:     string;
  patente?:       string;
  xp?:            number;
  requiredXP?:    number;
  messages?:      number;
  level?:         number;
  region?:        string;
  /** Flags booleanos extras (is*). */
  flags?:         readonly string[];
}

/** Logger visual de mensagens recebidas. */
export class MessageLogger {
  readonly #opts: Required<MessageLoggerOptions>;

  /** Paleta de cores rotativas - usada para dar vida ao terminal. */
  static readonly DEFAULT_COLOR_SET: readonly string[] = Object.freeze([
    C.cyan, C.green, C.yellow, C.magenta, C.blue,
  ]);

  constructor(opts: MessageLoggerOptions) {
    this.#opts = {
      consoleType: opts.consoleType,
      colorSet: opts.colorSet ?? MessageLogger.DEFAULT_COLOR_SET,
    };
  }

  /** Exibe o log da mensagem conforme `consoleType`. */
  log(data: MessageLogData): string {
    const { consoleType } = this.#opts;

    if (consoleType === 0) return '';
    if (consoleType === 2 && data.isCmd)  return '';
    if (consoleType === 3 && !data.isCmd) return '';

    const palette  = this.#opts.colorSet;
    const randColor = (): string => palette[Math.floor(Math.random() * palette.length)] ?? C.cyan;

    const typeLabel   = data.isCmd
      ? `CMD ~ ${data.typeFormatted.toUpperCase()}`
      : data.typeFormatted.toUpperCase();

    const preview     = data.isCmd
      ? `${data.prefix ?? ''}${(data.command ?? '').toUpperCase()}`
      : `${(data.body ?? '').slice(0, 30)}${(data.body?.length ?? 0) > 30 ? '…' : ''}`;

    const msgColor    = data.isCmd ? palette[4] ?? C.magenta : palette[1] ?? C.green;
    const labelColor  = data.isCmd ? palette[1] ?? C.green : palette[0] ?? C.cyan;
    const border      = randColor();

    const line = (key: string, value: string | number | undefined): string => {
      if (value === undefined || value === '') return '';
      return `  ${border}│>${C.reset} ${C.dim}${key.padEnd(11)}${C.reset} ${randColor()}${value}${C.reset}\n`;
    };

    const sep = (c: string): string =>
      `  ${border}│${C.reset}${c.repeat(39)}`;

    const output = [
      `\n${sep('─')}┘`,
      `  ${border}│>${C.reset} ${labelColor}${typeLabel}${C.reset}: ${msgColor}${preview}${C.reset}`,
      line('DATA',     data.time),
      line('PLATAFORMA', data.platform),
      line('LATÊNCIA',  `${data.procTime}s`),
      line('USUÁRIO',   data.pushname ?? data.originalName),
      line('CHAT ID',   data.chatId),
      line('NÚMERO',    data.senderNum),
      line('PATENTE',   data.patente),
      line('XP',        data.xp !== undefined ? `${data.xp}/${data.requiredXP ?? '?'}` : undefined),
      line('MENSAGENS', data.messages),
      line('LEVEL',     data.level),
      line('LOCAL',     data.originalName ?? 'PRIVADO'),
      line('IDIOMA',    data.region),
      data.flags?.length != null
        ? line('FLAGS', data.flags.join(', '))
        : '',
      sep('─') + '┐\n',
    ].filter(Boolean).join('\n');

    process.stdout.write(output);
    return output;
  }
}

/** Formata uma linha de log estruturado. */
const LEVEL_COLORS: Record<string, string> = {
  DEBUG: C.gray, INFO: C.green, WARN: C.yellow, ERROR: C.red, FATAL: C.magenta,
};

/** Serializa `fields` protegendo contra referência circular e payloads muito grandes. */
const MAX_BOOT_FIELDS_LENGTH = 400;

function safeStringifyBootFields(fields: Record<string, unknown> | undefined): string {
  if (fields == null || Object.keys(fields).length === 0) return '';

  let json: string;
  try {
    json = JSON.stringify(fields, (_key, value: unknown) => {
      if (typeof value === 'string' && value.length > MAX_BOOT_FIELDS_LENGTH) {
        return `${value.slice(0, MAX_BOOT_FIELDS_LENGTH)}…(+${value.length - MAX_BOOT_FIELDS_LENGTH})`;
      }
      return value;
    });
  } catch {
    json = '[campos não serializáveis - possível referência circular]';
  }

  return json.length > MAX_BOOT_FIELDS_LENGTH
    ? `${json.slice(0, MAX_BOOT_FIELDS_LENGTH)}…(+${json.length - MAX_BOOT_FIELDS_LENGTH} chars)`
    : json;
}

export function formatLogLine(
  level: string,
  scope: string,
  message: string,
  fields?: Record<string, unknown>,
): string {
  const now    = new Date();
  const hms    = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
  const lvlPad = level.toUpperCase().padEnd(5);

  const lc        = LEVEL_COLORS[lvlPad.trim()] ?? C.white;
  const fieldsStr = safeStringifyBootFields(fields);
  const extra     = fieldsStr !== '' ? `  ${C.dim}${fieldsStr}${C.reset}` : '';
  // Erros externos podem ter quebras de linha e tamanho imprevisível.
  const safeMessage = message.replace(/[\r\n\t\x00-\x1f]+/g, ' ').trim().slice(0, 500);

  return IS_TTY
    ? `  ${C.dim}${hms}${C.reset} ${lc}${lvlPad}${C.reset} ${C.dim}[${scope}]${C.reset} ${safeMessage}${extra}`
    : `  ${hms} ${lvlPad} [${scope}] ${safeMessage}${fieldsStr !== '' ? ' ' + fieldsStr : ''}`;
}

export interface SystemMetrics {
  memoryMb:    number;
  heapTotalMb: number;
  cpuUserMs:   number;
  cpuSysMs:    number;
  uptimeSec:   number;
}

export function getSystemMetrics(): SystemMetrics {
  const mem = memoryUsage();
  const cpu = cpuUsage();
  return {
    memoryMb:    Math.round(mem.heapUsed / 1024 / 1024),
    heapTotalMb: Math.round(mem.heapTotal / 1024 / 1024),
    cpuUserMs:   cpu.user / 1_000,
    cpuSysMs:    cpu.system / 1_000,
    uptimeSec:   process.uptime(),
  };
}

/** Retorna uma string de tempo decorrido desde `startTime` (performance.now()). */
export function elapsed(startTime: number): string {
  const ms = performance.now() - startTime;
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}