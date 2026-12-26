/** MeuComando - template de comando WhatsApp para a Íris. */

// IMPORTAÇÕES
// Na Íris você só precisa importar o tipo CommandContext - todo o resto
// vem através do "ctx" (contexto) que o sistema passa para você.
import type { CommandContext } from '../contracts.js';

// METADADOS DO COMANDO
// Estas informações dizem ao sistema como seu comando deve se comportar.
export const meta = {
  // O nome interno único. Usado pelo Indexer para carregar este comando.
  name: 'meu-comando',

  // Aliases: outras formas de chamar o comando no WhatsApp.
  // Ex: o usuário pode digitar /mc ou /meucomando além de /meu-comando
  aliases: ['mc', 'meucomando'],

  // Descrição curta - aparece no /help
  description: 'Descrição curta do que este comando faz',

  // Categoria - organiza o /help em seções
  // Opções comuns: 'util', 'admin', 'fun', 'info', 'media', 'economy'
  category: 'util',

  // Número mínimo de argumentos para o comando funcionar.
  // Ex: /ban @usuario → minArgs: 1
  // Ex: /ping (sem argumentos) → minArgs: 0
  minArgs: 0,

  // Se true, só admins do grupo podem usar
  adminOnly: false,

  // Se true, só funciona dentro de grupos
  groupOnly: false,

  // Se true, só funciona em conversas privadas
  privateOnly: false,

  // Se true, só o dono do bot pode usar
  ownerOnly: false,
} as const;

// HANDLER - aqui fica a lógica do comando
// Esta função é chamada toda vez que o usuário digitar o comando.
//
// O parâmetro "ctx" (contexto) contém TUDO que você precisa:
//   ctx.message        → informações da mensagem recebida
//   ctx.session.reply  → responder ao usuário
//   ctx.indexer        → acessar outros módulos (banco de dados, utilitários...)
//   ctx.i18n           → obter textos traduzidos
//   ctx.logger         → registrar logs
export async function handler(ctx: CommandContext): Promise<void> {

  // 1. Extrair o que você precisa do contexto

  const {
    message,  // objeto com sender, groupId, text, args, etc.
    session,  // ISession: send, reply, react, download...
    indexer,  // gateway para acessar módulos e plugins
    i18n,     // sistema de textos traduzidos (i18n.t('chave', { var }))
    logger,   // sistema de logs
  } = ctx;

  // 2. Acessar utilitários via Indexer
  // Utilitários são funções puras (sem I/O) carregadas de forma síncrona.
  // Veja a lista completa em src/utils/modules/

  // Exemplo: utilitário de números
  // const nums = indexer.util<{ random: (min: number, max: number) => number }>('numbers');
  // const sorteio = nums.random(1, 100);

  // Exemplo: utilitário de strings
  // const strs = indexer.util<{ capitalize: (s: string) => string }>('strings');

  // 3. Acessar serviços (plugins) via Indexer
  // Serviços são plugins que foram iniciados pelo Kernel.

  // Exemplo: acessar o banco de dados
  // import type { ISql } from '../../plugins/sql/index.js';
  // const sql = indexer.service<ISql>('iris/sql');
  // const userData = sql.leveling.get(message.sender);

  // Exemplo: acessar permissões
  // import type { IPermissions } from '../../plugins/permissions/index.js';
  // const perms = indexer.service<IPermissions>('iris/permissions');
  // const isAdmin = perms.isAdmin(message.sender, message.groupId);

  // 4. Carregar outros comandos via Indexer (async)
  // Ao contrário dos serviços, carregar um comando é assíncrono (usa LRU cache).

  // Exemplo: reusar a lógica do comando "ping"
  // const pingCmd = await indexer.load('ping');
  // await pingCmd.handler(ctx);

  // 5. Implementar a lógica

  // Exemplo simples: responder com texto traduzido
  // O texto real fica em locales/pt-BR.json com a chave 'meu-comando.reply'
  // Isso evita textos hardcoded no código.
  const resposta = i18n.t('meu-comando.reply', {
    // Você pode passar variáveis que aparecem no texto com {{variavel}}
    usuario: message.pushName ?? 'Usuário',
    // numero: message.sender,
  });

  await session.reply(message, resposta);

  // 6. Registrar um log (opcional)
  // Use logger.info() para eventos normais, logger.warn() para avisos,
  // logger.error() para erros. NUNCA use console.log() diretamente.
  logger.info('meu-comando.executed', { sender: message.sender });

}

// PRÓXIMOS PASSOS:
//
//  1. Adicione em locales/pt-BR.json:
//     "meu-comando.reply": "Olá, {{usuario}}! Comando funcionando. ✅"
//
//  2. Adicione em locales/en-US.json:
//     "meu-comando.reply": "Hello, {{usuario}}! Command working. ✅"
//
//  3. Registre em src/modules/commands/registry.ts:
//     import { handler as meuComando, meta as meuComandoMeta } from './meu-comando/index.js';
//     // e adicione { handler: meuComando, meta: meuComandoMeta } no array
//
//  4. Rode: npm run typecheck
