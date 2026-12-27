import { randomUUID } from 'node:crypto';
// Registro de módulos com resolução de alias e auto-descoberta.

import { readFile, writeFile, rename, readdir, access } from 'node:fs/promises';
import { join, normalize, relative, isAbsolute }        from 'node:path';
import { detectRuntimeMode, commandsPrefix, moduleExtension } from '../../utils/runtime-mode.js';
import type { ILogger } from '../../contracts/logger.js';
import { formatError }  from '../../utils/error-format.js';

/** Entrada de mapeamento de módulo. */
export interface RegistryEntry {
  /** Caminho relativo ao rootDir do projeto. */
  readonly place: string;
  /** Lista de aliases que apontam para este módulo. */
  readonly alias: readonly string[];
}

/** Mapa completo do registro. */
export type RegistryMap = Record<string, RegistryEntry>;

/**
 * Relatório de integridade do registro - usado para observabilidade (diagnósticos, health-check, logs
 * de boot).
 */
export interface RegistryIntegrityReport {
  /** Total de comandos canônicos ativos e resolvíveis. */
  readonly totalCommands: number;
  /** Total de aliases ativos e resolvíveis. */
  readonly totalAliases: number;
  /**
   * Entradas que existiam em `symlinks.json` mas foram colocadas em quarentena por apontar para
   * arquivos inexistentes em disco (drift).
   */
  readonly quarantined: readonly { readonly name: string; readonly place: string }[];
}

/** Descobre pastas de módulo no sistema de arquivos com cache TTL. */
class ModuleDiscovery {
  readonly #dir: string;
  readonly #cacheTtlMs: number;
  readonly #logger: ILogger | undefined;
  #cache: { folders: string[]; expiresAt: number } | null = null;

  constructor(dir: string, cacheTtlMs = 5 * 60 * 1_000, logger?: ILogger) {
    this.#dir        = dir;
    this.#cacheTtlMs = cacheTtlMs;
    this.#logger     = logger;
  }

  async getFolders(): Promise<string[]> {
    if (this.#cache !== null && Date.now() < this.#cache.expiresAt) {
      return this.#cache.folders;
    }
    try {
      const entries = await readdir(this.#dir, { withFileTypes: true });
      const folders = entries
        .filter((e) => e.isDirectory())
        .map((e) => e.name.toLowerCase());
      this.#cache = { folders, expiresAt: Date.now() + this.#cacheTtlMs };
      return folders;
    } catch (err) {
      // Se o diretório de comandos não puder ser lido (path errado, permissão
      // negada, disco não montado), NENHUM comando novo será descoberto e
      // qualquer auto-descoberta lazy (resolve() para alias desconhecido)
      // falhará silenciosamente - o comando pareceria "não existir" mesmo
      // que o arquivo esteja lá. Isso é grave o bastante para 'error', mesmo
      // sem logger disponível aqui (ver nota em ModuleRegistry sobre logger).
      this.#logger?.error('Falha ao ler diretório de comandos — auto-descoberta desabilitada.', {
        dir: this.#dir, ...formatError(err),
      });
      return [];
    }
  }

  invalidate(): void { this.#cache = null; }
}

/** Verifica se um `place` (relativo ao rootDir) aponta para um arquivo que realmente existe em disco. */
async function placeExists(rootDir: string, place: string): Promise<boolean> {
  try {
    await access(join(rootDir, place));
    return true;
  } catch {
    return false;
  }
}

/** Opções de criação do registro. */
export interface ModuleRegistryOptions {
  /** Caminho para o arquivo `symlinks.json`. */
  registryPath: string;
  /** Diretório base onde as pastas de módulos residem (src ou dist). */
  functionsDir: string;
  /** Diretório raiz do projeto (rootPath). */
  rootDir?: string;
  /** TTL do cache de descoberta em disco (ms). */
  discoveryCacheTtlMs?: number;
}

/** Registro de módulos com lookup O(1) via índice invertido. */
export class ModuleRegistry {
  readonly #registryPath: string;
  readonly #functionsDir: string;
  readonly #rootDir: string;
  readonly #discovery: ModuleDiscovery;

  #entries: RegistryMap = {};

  /** Índice invertido: alias (lowercase) → nome canônico da pasta. */
  readonly #aliasIndex = new Map<string, string>();

  /**
   * Entradas descartadas por apontar para arquivos que não existem em disco (drift entre
   * `symlinks.json` e o sistema de arquivos real).
   */
  readonly #quarantined = new Map<string, string>();

  constructor(opts: ModuleRegistryOptions) {
    this.#registryPath = opts.registryPath;
    this.#functionsDir = opts.functionsDir;
    this.#rootDir      = opts.rootDir ?? opts.functionsDir;
    this.#discovery    = new ModuleDiscovery(
      opts.functionsDir,
      opts.discoveryCacheTtlMs,
    );
  }

  /** Semeia o registro a partir do COMMAND_REGISTRY TypeScript. */
  async seed(
    registry: Readonly<Record<string, { place: string; alias: readonly string[] }>>,
  ): Promise<void> {
    const ext    = moduleExtension();
    let changed  = false;

    // Prefixo derivado da PRÓPRIA instância (functionsDir relativo a rootDir),
    // não de uma função global (`commandsPrefix()`). Isso elimina uma segunda
    // fonte de verdade para o mesmo dado - evita que as duas formas de
    // calcular o prefixo divirjam silenciosamente entre si - e faz o seed()
    // funcionar corretamente com qualquer configuração de diretórios
    // (produção real ou fixtures de teste isoladas em /tmp).
    const relPrefix = relative(this.#rootDir, this.#functionsDir);
    const prefix    = relPrefix === '' ? '.' : relPrefix;

    // Nomes canônicos definidos em código - usados para saber quais entradas
    // "legadas" do JSON persistido são candidatas a órfãs.
    const canonicalNames = new Set(Object.keys(registry).map((n) => n.toLowerCase()));

    for (const [name, entry] of Object.entries(registry)) {
      const nameLower = name.toLowerCase();

      // A pasta vem do `place`, que nem sempre é o nome da chave em minúsculas.
      const folderMatch  = /^\.\/([^/]+)\/index\.js$/.exec(entry.place);
      const folderName   = folderMatch?.[1] ?? nameLower;
      const correctPlace = prefix === '.' ? `${folderName}/index${ext}` : `${prefix}/${folderName}/index${ext}`;

      const exists = await placeExists(this.#rootDir, correctPlace);
      if (!exists) {
        this.#quarantined.set(nameLower, correctPlace);
        // Libera qualquer entrada/alias antigo remanescente sob este nome —
        // nunca deixa uma entrada quebrada "presa" no índice de resolução.
        const stale = this.#entries[nameLower];
        if (stale != null) {
          Reflect.deleteProperty(this.#entries, nameLower);
          for (const a of stale.alias) {
            if (this.#aliasIndex.get(a.toLowerCase()) === nameLower) this.#aliasIndex.delete(a.toLowerCase());
          }
          changed = true;
        }
        continue; // nunca expõe um comando cujo arquivo não existe
      }
      this.#quarantined.delete(nameLower);

      const existing = this.#entries[nameLower];
      const merged = existing != null
        ? [...new Set([...existing.alias, ...entry.alias])]
        : [...entry.alias];

      const newEntry: RegistryEntry = { place: correctPlace, alias: merged };
      if (existing?.place !== correctPlace || existing.alias.length !== merged.length) {
        changed = true;
      }
      this.#entries[nameLower] = newEntry;

      // O código SEMPRE reivindica seus aliases - sobrescreve qualquer
      // dono anterior (inclusive entradas órfãs vindas do JSON).
      for (const a of merged) {
        const aliasLower = a.toLowerCase();
        const prevOwner  = this.#aliasIndex.get(aliasLower);
        if (prevOwner !== nameLower) changed = true;
        this.#aliasIndex.set(aliasLower, nameLower);
      }
    }

    // Quarentena: qualquer entrada carregada do JSON que não é canônica no
    // código E cujo place não existe mais em disco é removida do registro
    // ativo. Entradas não-canônicas cujo arquivo AINDA existe (módulos
    // customizados adicionados fora do registry.ts) são preservadas.
    for (const [nameLower, oldEntry] of Object.entries(this.#entries)) {
      if (canonicalNames.has(nameLower)) continue;

      const exists = await placeExists(this.#rootDir, oldEntry.place);
      if (exists) continue;

      this.#quarantined.set(nameLower, oldEntry.place);
      Reflect.deleteProperty(this.#entries, nameLower);
      for (const a of oldEntry.alias) {
        if (this.#aliasIndex.get(a.toLowerCase()) === nameLower) {
          this.#aliasIndex.delete(a.toLowerCase());
        }
      }
      changed = true;
    }

    if (changed) await this.#persist();
  }

  /** Auto-descoberta de pastas no disco que ainda não foram registradas. */
  async seedFromDisk(): Promise<void> {
    const prefix  = commandsPrefix();
    const ext     = moduleExtension();
    const folders = await this.#discovery.getFolders();
    let changed   = false;

    for (const folder of folders) {
      if (this.#aliasIndex.has(folder)) continue;

      // Verifica se há index.ts ou index.js na pasta
      const extA = ext;
      const extB = ext === '.ts' ? '.js' : '.ts';
      const hasIndex =
        await access(join(this.#functionsDir, folder, `index${extA}`))
          .then(() => true)
          .catch(() =>
            access(join(this.#functionsDir, folder, `index${extB}`))
              .then(() => true)
              .catch(() => false),
          );

      if (!hasIndex) continue;

      const place    = `${prefix}/${folder}/index${ext}`;
      const newEntry = { place, alias: [folder] };
      this.#entries[folder] = newEntry;
      this.#aliasIndex.set(folder, folder);
      changed = true;
    }

    if (changed) await this.#persist();
  }

  // API Pública

  /** Carrega o registro do disco e constrói o índice invertido. */
  async load(): Promise<void> {
    try {
      const raw    = await readFile(this.#registryPath, 'utf-8');
      const parsed = JSON.parse(raw) as RegistryMap;
      const mode   = detectRuntimeMode();
      const prefix = commandsPrefix();
      const ext    = moduleExtension();

      const normalized: RegistryMap = {};
      for (const [name, entry] of Object.entries(parsed)) {
        let place = entry.place;

        // Normaliza path absoluto → relativo ao rootDir
        if (isAbsolute(place)) place = relative(this.#rootDir, place);

        // Normaliza para o ambiente correto
        if (mode === 'tsx' && place.startsWith('dist/') && place.endsWith('.js')) {
          place = place.replace(/^dist\//, 'src/').replace(/\.js$/, '.ts');
        } else if (mode === 'compiled' && place.startsWith('src/') && place.endsWith('.ts')) {
          place = place.replace(/^src\//, 'dist/').replace(/\.ts$/, '.js');
        }

        // Garante que o prefixo de comandos está correto
        if (place.includes('/modules/commands/') && !place.startsWith(prefix)) {
          const cmdName = name.toLowerCase();
          place = `${prefix}/${cmdName}/index${ext}`;
        }

        normalized[name] = { ...entry, place };
      }
      this.#entries = normalized;
    } catch {
      this.#entries = {};
    }
    this.#buildIndex();
  }

  /** Resolve um alias para a entrada do módulo. */
  async resolve(alias: string): Promise<RegistryEntry | null> {
    // Fast path - índice em memória O(1)
    const folderName = this.#aliasIndex.get(alias.toLowerCase());
    if (folderName !== undefined) {
      return this.#entries[folderName] ?? null;
    }

    // Auto-descoberta - novo módulo em disco não registrado
    const folders = await this.#discovery.getFolders();
    if (folders.includes(alias.toLowerCase())) {
      await this.#registerNew(alias.toLowerCase());
      const name = this.#aliasIndex.get(alias.toLowerCase());
      return name != null ? (this.#entries[name] ?? null) : null;
    }

    return null;
  }

  /** Resolução síncrona - apenas memória, sem I/O. */
  resolveSync(alias: string): RegistryEntry | null {
    const folderName = this.#aliasIndex.get(alias.toLowerCase());
    return folderName !== undefined ? (this.#entries[folderName] ?? null) : null;
  }

  /** Invalida o cache de descoberta de disco. */
  invalidateDiscovery(): void { this.#discovery.invalidate(); }

  /** Retorna uma cópia imutável do registro atual. */
  entries(): Readonly<RegistryMap> {
    return Object.freeze({ ...this.#entries });
  }

  /** Relatório de integridade do registro em memória. */
  integrityReport(): RegistryIntegrityReport {
    const totalAliases = this.#aliasIndex.size;
    const totalCommands = Object.keys(this.#entries).length;
    const quarantined = [...this.#quarantined.entries()].map(([name, place]) => ({ name, place }));
    return Object.freeze({ totalCommands, totalAliases, quarantined });
  }

  // Privado

  #buildIndex(): void {
    this.#aliasIndex.clear();
    for (const [folderName, entry] of Object.entries(this.#entries)) {
      for (const alias of entry.alias) {
        this.#aliasIndex.set(alias.toLowerCase(), folderName);
      }
      // O nome canônico também é um alias válido
      this.#aliasIndex.set(folderName.toLowerCase(), folderName);
    }
  }

  async #registerNew(commandName: string): Promise<void> {
    const dirPath = join(this.#functionsDir, commandName);
    const ext     = moduleExtension();
    const extAlt  = ext === '.ts' ? '.js' : '.ts';

    const candidates = [`index${ext}`, `index${extAlt}`, 'index.mjs', 'index.cjs'];
    let entryFile: string | undefined;
    for (const c of candidates) {
      try { await access(join(dirPath, c)); entryFile = join(dirPath, c); break; } catch { /* next */ }
    }

    // Nunca registra uma pasta sem um arquivo de entrada real - evita criar
    // uma entrada "fantasma" que resolveria com sucesso mas falharia ao
    // importar, reproduzindo exatamente a classe de bug que este registro
    // existe para prevenir.
    if (entryFile === undefined) return;

    const absolutePlace = normalize(entryFile);
    let relativePlace   = relative(this.#rootDir, absolutePlace);

    // Garante extensão e prefixo corretos
    const prefix = commandsPrefix();
    if (relativePlace.includes('/modules/commands/')) {
      relativePlace = `${prefix}/${commandName}/index${ext}`;
    }

    const entry: RegistryEntry = { alias: [commandName], place: relativePlace };
    const newEntries = { ...this.#entries, [commandName]: entry };

    // Escrita atômica
    const tempPath = `${this.#registryPath}.${randomUUID()}.tmp`;
    await writeFile(tempPath, JSON.stringify(newEntries, null, 2), { encoding: 'utf-8', flag: 'wx' });
    await rename(tempPath, this.#registryPath);

    this.#entries = newEntries;
    for (const alias of entry.alias) {
      this.#aliasIndex.set(alias.toLowerCase(), commandName);
    }
    this.#aliasIndex.set(commandName.toLowerCase(), commandName);
  }

  async #persist(): Promise<void> {
    try {
      const tempPath = `${this.#registryPath}.${randomUUID()}.tmp`;
      await writeFile(tempPath, JSON.stringify(this.#entries, null, 2), { encoding: 'utf-8', flag: 'wx' });
      await rename(tempPath, this.#registryPath);
    } catch { /* best-effort — falha silenciosa, runtime usa índice em memória */ }
  }
}