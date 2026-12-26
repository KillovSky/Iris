// Comandos de economia virtual (loja, mineração, sorteios, recompensas diárias).
import type { CommandRegistry } from './types.js';

export const ECONOMY_COMMANDS: CommandRegistry = {
  Shopping: {
    place:    './shopping/index.js',
    alias:    ['shop', 'shopping', 'loja', 'store', 'buy', 'comprar', 'sell', 'vender', 'inventory', 'inv'],
    category: 'economy',
  },
  Emprestimo: {
    place:    './emprestimo/index.js',
    alias:    ['emprestimo', 'loan', 'emprestar'],
    category: 'economy',
  },
  Giveaway: {
    place:    './giveaway/index.js',
    alias:    ['giveaway', 'sorteio', 'raffle', 'giveway'],
    category: 'economy',
  },
  Mine: {
    place:    './mine/index.js',
    alias:    ['mine', 'minerar', 'mining'],
    category: 'economy',
  },
  Economia: {
    place:    './economia/index.js',
    alias:    ['eco', 'economia', 'wallet', 'carteira', 'saldo', 'balance', 'pagar', 'pay', 'transfer', 'transferir', 'doar', 'dar'],
    category: 'economy',
  },
  Banco: {
    place:    './banco/index.js',
    alias:    ['banco', 'bank', 'cofre', 'vault', 'depositar', 'deposit', 'sacar', 'withdraw'],
    category: 'economy',
  },
  Guild: {
    place:    './guild/index.js',
    alias:    ['guild', 'guilda', 'guildas', 'clan'],
    category: 'economy',
  },
  Daily: {
    place:    './daily/index.js',
    alias:    ['daily', 'diario', 'dailyreward', 'diário', 'reward', 'recompensa', 'login', 'check-in', 'checkin'],
    category: 'economy',
  },
  Titulo: {
    place:    './titulo/index.js',
    alias:    ['titulo', 'título', 'settitle'],
    category: 'economy',
  },
  Moldura: {
    place:    './moldura/index.js',
    alias:    ['moldura', 'setframe'],
    category: 'economy',
  },
  Bolao: {
    place:    './bolao/index.js',
    alias:    ['bolao', 'bolão', 'pool'],
    category: 'economy',
  },
  Leilao: {
    place:    './leilao/index.js',
    alias:    ['leilao', 'leilão', 'auction'],
    category: 'economy',
  },
} as const;
