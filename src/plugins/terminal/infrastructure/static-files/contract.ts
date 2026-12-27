// Contrato do provedor de arquivos estáticos do terminal.

export interface IStaticFileProvider {
  /** Carrega um arquivo estático pelo caminho relativo. */
  getFile(filePath: string): Promise<Buffer | null>;

  /** Detecta o tipo MIME baseado na extensão do arquivo. */
  getMimeType(filename: string): string;

  /** Lista os nomes de arquivo disponíveis em um subdiretório. */
  listDirectory(directory: string): Promise<string[]>;

  /** Verifica se um arquivo existe e é acessível. */
  exists(filePath: string): Promise<boolean>;
}

/** Mapeamento de extensões para tipos MIME. */
export const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff':  'font/woff',
  '.woff2': 'font/woff2',
  '.ttf':   'font/ttf',
};

/** Subdiretórios permitidos no public/ do terminal. */
export const ALLOWED_PREFIXES: readonly string[] = [
  'pages/',
  'assets/',
  'legacy/',
];
