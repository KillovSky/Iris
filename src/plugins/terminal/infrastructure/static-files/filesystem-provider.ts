// Implementação padrão do provedor de arquivos estáticos via sistema de arquivos.

import { readFile as fsReadFile, readdir } from 'node:fs/promises';
import { extname, normalize, join }        from 'node:path';
import { MIME_TYPES, ALLOWED_PREFIXES }    from './contract.js';
import type { IStaticFileProvider }        from './contract.js';

/** Extensões cujo conteúdo nunca deve ser enviado ao cliente. */
const BLOCKED_EXTENSIONS = new Set(['.ts', '.tsx', '.map']);

export class FilesystemStaticProvider implements IStaticFileProvider {
  readonly #baseDir:     string;
  readonly #cache:       Map<string, Buffer>;
  readonly #enableCache: boolean;

  constructor(baseDir: string, enableCache = false) {
    this.#baseDir     = normalize(baseDir);
    this.#cache       = new Map();
    this.#enableCache = enableCache;
  }

  async getFile(filePath: string): Promise<Buffer | null> {
    const safe = this.#sanitize(filePath);
    if (safe == null) return null;

    if (this.#enableCache) {
      const cached = this.#cache.get(safe);
      if (cached != null) return cached;
    }

    try {
      const fullPath = join(this.#baseDir, safe);
      const content  = await fsReadFile(fullPath);
      if (this.#enableCache) this.#cache.set(safe, content);
      return content;
    } catch {
      // Falha silenciosa: não vazar detalhes da estrutura de diretórios.
      return null;
    }
  }

  getMimeType(filename: string): string {
    const ext = extname(filename).toLowerCase();
    return MIME_TYPES[ext] ?? 'application/octet-stream';
  }

  async listDirectory(directory: string): Promise<string[]> {
    const safe = this.#sanitize(directory.endsWith('/') ? directory : directory + '/');
    if (safe == null) return [];
    try {
      return await readdir(join(this.#baseDir, safe));
    } catch {
      return [];
    }
  }

  async exists(filePath: string): Promise<boolean> {
    const safe = this.#sanitize(filePath);
    if (safe == null) return false;
    try {
      await fsReadFile(join(this.#baseDir, safe));
      return true;
    } catch {
      return false;
    }
  }

  /** Remove o cache em memória (útil em desenvolvimento). */
  clearCache(): void {
    this.#cache.clear();
  }

  /** Normaliza e valida o caminho recebido. */
  #sanitize(raw: string): string | null {
    // Decodificar URL encoding - captura %2e%2e, %2F, etc.
    let decoded: string;
    try { decoded = decodeURIComponent(raw); } catch { return null; }

    // Normalizar separadores e remover leading slashes.
    const p = normalize(decoded).replace(/\\/g, '/').replace(/^\/+/, '');

    // Rejeitar path traversal e null bytes após decode+normalize.
    if (p.includes('..') || p.includes('\0')) return null;

    // Resolver caminho absoluto e garantir confinamento dentro de baseDir.
    const fullPath = join(this.#baseDir, p).replace(/\\/g, '/');
    const base     = (this.#baseDir.replace(/\\/g, '/') + '/').replace(/\/+/g, '/');
    const normalizedBaseDir = this.#baseDir.replace(/\\/g, '/');
    if (!fullPath.startsWith(base) && fullPath !== normalizedBaseDir) return null;

    // Subdiretórios fora da whitelist são bloqueados.
    const hasSubdir = p.includes('/');
    if (hasSubdir) {
      const allowed = ALLOWED_PREFIXES.some((prefix) => p.startsWith(prefix));
      if (!allowed) return null;
    }

    // Extensões proibidas.
    const ext = extname(p).toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) return null;

    return p;
  }
}
