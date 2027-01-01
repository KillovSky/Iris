// Ponto de entrada principal da Íris.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bootstrap } from './bootstrap.js';
import type { Kernel } from './core/kernel.js';
import { formatLogLine } from './core/boot.js';
import { errorMessage } from './utils/error-format.js';

/** Lê variáveis de ambiente com fallback seguro. */
function env(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

// Sem este handler, uma Promise rejeitada derruba o processo sem registrar log.
process.on('unhandledRejection', (reason: unknown) => {
  console.error(formatLogLine('error', 'process', 'Promise rejeitada sem tratamento (unhandledRejection).', {
    motivo: errorMessage(reason),
  }));
  // Não encerra o processo - muitas rejeições não tratadas são recuperáveis
  // (ex: uma chamada de API opcional que falhou). Encerrar aqui trocaria
  // "log claro do problema" por "crash sem contexto", o oposto do objetivo.
});

process.on('uncaughtException', (err: Error, origin: string) => {
  console.error(formatLogLine('fatal', 'process', 'Exceção não capturada (uncaughtException) — encerrando processo.', {
    origem: origin,
    erro:   errorMessage(err),
  }));
  // Após uma uncaughtException o estado pode estar inconsistente: encerra de forma controlada.
  process.exit(1);
});

async function main(): Promise<void> {
  // Iniciada fora da pasta do projeto (systemd, cron, PM2), os caminhos relativos não existiriam.
  if (process.env['IRIS_LOCALES_DIR'] === undefined && !existsSync('./locales')) {
    process.chdir(fileURLToPath(new URL('..', import.meta.url)));
  }

  const kernel: Kernel = await bootstrap({
    configPath:  env('IRIS_CONFIG_PATH',  './databases/config.json',),
    localesDir:  env('IRIS_LOCALES_DIR',  './locales'),
    defaultLocale: env('IRIS_LOCALE',     'pt-BR'),
    logLevel:    (env('IRIS_LOG_LEVEL',   'info')) as 'debug' | 'info' | 'warn' | 'error',
    toleratePluginErrors: env('IRIS_TOLERATE_ERRORS', 'false') === 'true',
    bridge: process.argv.includes('--bridge'),
  });

  await kernel.start();
}

// Erros de inicialização saem no mesmo formato do restante do boot.
main().catch((err: unknown) => {
  console.error(formatLogLine('fatal', 'boot', 'Falha ao iniciar a Íris.', {
    erro: errorMessage(err),
  }));
  process.exit(1);
});
