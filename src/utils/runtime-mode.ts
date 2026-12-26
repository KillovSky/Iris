// Detecção confiável do modo de execução: tsx (interpretado) vs Node.js compilado.

/** Resultado da detecção do modo de execução. */
export type RuntimeMode = 'tsx' | 'compiled';

let _mode: RuntimeMode | null = null;

/** Detecta o modo de execução atual. */
export function detectRuntimeMode(): RuntimeMode {
  if (_mode !== null) return _mode;

  // 1. Override explícito via env
  const envMode = process.env['IRIS_RUNTIME'];
  if (envMode === 'tsx') { _mode = 'tsx'; return _mode; }
  if (envMode === 'compiled') { _mode = 'compiled'; return _mode; }

  // 2. process.argv[1] é o arquivo de entrada - .ts = tsx, .js = compiled
  const entryFile = process.argv[1] ?? '';
  if (entryFile.endsWith('.ts')) { _mode = 'tsx'; return _mode; }
  if (entryFile.endsWith('.js') || entryFile.endsWith('.mjs') || entryFile.endsWith('.cjs')) {
    _mode = 'compiled'; return _mode;
  }

  // 3. Verificar se tsx injetou algo em process.versions
  if ('tsx' in process.versions) { _mode = 'tsx'; return _mode; }

  // 4. Fallback conservador: assume compilado
  _mode = 'compiled';
  return _mode;
}

/** Retorna o prefixo de módulo correto para o ambiente atual. */
export function commandsPrefix(): string {
  return detectRuntimeMode() === 'tsx'
    ? 'src/modules/commands'
    : 'dist/modules/commands';
}

/** Retorna a extensão de arquivo correta para o ambiente atual. */
export function moduleExtension(): string {
  return detectRuntimeMode() === 'tsx' ? '.ts' : '.js';
}
