// Validador de dependências de sistema - verifica pré-requisitos antes do boot.

import { exec }      from 'node:child_process';
import { promisify } from 'node:util';
import { platform, arch, release, totalmem } from 'node:os';

const execAsync = promisify(exec);

/** Resultado da verificação de um único executável. */
export interface ProgramCheckResult {
  readonly name:     string;
  readonly exists:   boolean;
  readonly required: boolean;
  readonly version?: string | undefined;
}

/** Snapshot do ambiente de execução. */
export interface SystemSnapshot {
  readonly platform:    string;
  readonly arch:        string;
  readonly release:     string;
  readonly nodeVersion: string;
  readonly totalMemMb:  number;
}

/** Resultado completo da verificação de dependências. */
export interface DependencyCheckResult {
  readonly ok:       boolean;
  readonly system:   SystemSnapshot;
  readonly programs: readonly ProgramCheckResult[];
  readonly missing:  readonly string[];
}

/** Lançado quando dependências obrigatórias estão ausentes. */
export class DependencyCheckError extends Error {
  readonly code = 'ERR_MISSING_DEPENDENCIES';
  readonly missing: readonly string[];

  constructor(missing: string[], report: string) {
    super(report);
    this.name    = 'DependencyCheckError';
    this.missing = missing;
  }
}

/** Definição de um programa a verificar. */
export interface ProgramDefinition {
  /** Nome do executável. */
  name: string;
  /** Se `true`, a ausência impede o boot. */
  required: boolean;
  /** Comando para verificar a versão (ex: `'git --version'`). */
  versionCmd?: string;
}

/** Instruções de instalação por plataforma. */
const INSTALL_INSTRUCTIONS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  linux: {
    git:        'sudo apt install git',
    ffmpeg:     'sudo apt install ffmpeg',
    python3:    'sudo apt install python3',
    tesseract:  'sudo apt install tesseract-ocr',
  },
  darwin: {
    git:        'brew install git',
    ffmpeg:     'brew install ffmpeg',
    python3:    'brew install python3',
    tesseract:  'brew install tesseract',
  },
  win32: {
    git:        'https://git-scm.com/download/win',
    ffmpeg:     'https://ffmpeg.org/download.html',
    python3:    'https://www.python.org/downloads/',
    tesseract:  'https://github.com/UB-Mannheim/tesseract/wiki',
  },
};

/** Programas verificados por padrão. */
const DEFAULT_PROGRAMS: readonly ProgramDefinition[] = [
  { name: 'git',       required: true,  versionCmd: 'git --version' },
  { name: 'ffmpeg',    required: false, versionCmd: 'ffmpeg -version' },
  { name: 'python3',   required: false, versionCmd: 'python3 --version' },
  { name: 'tesseract', required: false, versionCmd: 'tesseract --version' },
];

/** Verificador de dependências de sistema. */
export class DependencyChecker {
  readonly #programs: readonly ProgramDefinition[];

  constructor(programs: readonly ProgramDefinition[] = DEFAULT_PROGRAMS) {
    this.#programs = programs;
  }

  /** Executa a verificação completa de dependências. */
  async check(): Promise<DependencyCheckResult> {
    const system = this.#snapshot();

    const programs = await Promise.all(
      this.#programs.map((p) => this.#checkOne(p)),
    );

    const missing = programs
      .filter((p) => p.required && !p.exists)
      .map((p) => p.name);

    return { ok: missing.length === 0, system, programs, missing };
  }

  /** Verifica e lança `DependencyCheckError` se houver faltantes. */
  async checkOrThrow(): Promise<DependencyCheckResult> {
    const result = await this.check();
    if (!result.ok) {
      throw new DependencyCheckError(
        [...result.missing],
        this.formatReport(result),
      );
    }
    return result;
  }

  /** Formata um relatório legível com status de todas as dependências. */
  formatReport(result: DependencyCheckResult): string {
    const sys = result.system;
    const lines: string[] = [
      ``,
      `╔══════════════════════════════════════════════╗`,
      `║         Íris - Verificação de Sistema         ║`,
      `╚══════════════════════════════════════════════╝`,
      ``,
      `  Plataforma : ${sys.platform} ${sys.arch}`,
      `  Kernel     : ${sys.release}`,
      `  Node.js    : ${sys.nodeVersion}`,
      `  Memória    : ${sys.totalMemMb} MB`,
      ``,
      `  Dependências:`,
    ];

    for (const prog of result.programs) {
      const icon    = prog.exists ? '✓' : prog.required ? '✗' : '○';
      const status  = prog.exists ? (prog.version ?? 'ok') : 'não encontrado';
      const req     = prog.required ? ' [obrigatório]' : ' [opcional]';
      lines.push(`    ${icon} ${prog.name.padEnd(12)} ${status}${req}`);

      if (!prog.exists && prog.required) {
        const instruction =
          INSTALL_INSTRUCTIONS[sys.platform]?.[prog.name] ??
          `Instale "${prog.name}" manualmente`;
        lines.push(`        → ${instruction}`);
      }
    }

    if (!result.ok) {
      lines.push(``, `  ✗ Boot abortado - instale as dependências obrigatórias.`);
    } else {
      lines.push(``, `  ✓ Todas as dependências obrigatórias encontradas.`);
    }

    lines.push(``);
    return lines.join('\n');
  }

  // Privado

  async #checkOne(prog: ProgramDefinition): Promise<ProgramCheckResult> {
    try {
      if (prog.versionCmd != null) {
        const { stdout } = await execAsync(prog.versionCmd);
        const version = stdout.trim().split('\n')[0] ?? '';
        return { name: prog.name, exists: true, required: prog.required, version };
      }
      await execAsync(`which ${prog.name} || where ${prog.name}`);
      return { name: prog.name, exists: true, required: prog.required };
    } catch {
      return { name: prog.name, exists: false, required: prog.required };
    }
  }

  #snapshot(): SystemSnapshot {
    return {
      platform:    platform(),
      arch:        arch(),
      release:     release(),
      nodeVersion: process.version,
      totalMemMb:  Math.round(totalmem() / 1_048_576),
    };
  }
}
