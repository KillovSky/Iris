// Proteção contra directory traversal e symlink escape.

import { realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

/** Lançado quando uma tentativa de directory traversal é detectada. */
export class PathTraversalError extends Error {
  readonly code = 'ERR_PATH_TRAVERSAL';

  constructor(label: string, resolved: string, baseDir: string) {
    super(
      `Caminho "${label}" (→ "${resolved}") está fora de "${baseDir}"`,
    );
    this.name = 'PathTraversalError';
  }
}

/** Guardião de sistema de arquivos. */
export class PathGuard {
  readonly #baseDir: string;

  /** `baseDir` é a raiz absoluta; qualquer path fora dela é bloqueado. */
  constructor(baseDir: string) {
    this.#baseDir = resolve(baseDir);
  }

  /** Diretório base configurado (somente-leitura). */
  get base(): string {
    return this.#baseDir;
  }

  /** Une segmentos e valida se o resultado está dentro do `baseDir`. */
  join(...segments: string[]): string {
    const resolved = resolve(this.#baseDir, ...segments);
    this.#assert(resolved, segments.join(sep));
    return resolved;
  }

  /** Resolve symlinks via `fs.realpath()` e valida contra `baseDir`. */
  async joinResolved(...segments: string[]): Promise<string> {
    const joined = resolve(this.#baseDir, ...segments);
    try {
      const real = await realpath(joined);
      this.#assert(real, segments.join(sep));
      return real;
    } catch (err) {
      // Arquivo ainda não existe - valida o canônico sem symlinks
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this.#assert(joined, segments.join(sep));
        return joined;
      }
      if (err instanceof PathTraversalError) throw err;
      throw new PathTraversalError(segments.join(sep), joined, this.#baseDir);
    }
  }

  // Privado

  #assert(resolved: string, label: string): void {
    const inside =
      resolved === this.#baseDir ||
      resolved.startsWith(this.#baseDir + sep);

    if (!inside) {
      throw new PathTraversalError(label, resolved, this.#baseDir);
    }
  }
}
