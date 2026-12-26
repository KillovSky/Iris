// Jogos e diversão interativa.
import type { CommandRegistry } from './types.js';

export const GAMES_COMMANDS: CommandRegistry = {
  Games: {
    place:    './games/index.js',
    alias:    ['games', 'jogos', 'casino', 'flip', 'roleta', 'slot', 'cassino', 'spin', 'cara', 'coroa', 'steal', 'roubar', 'duelo', 'preso'],
    category: 'fun',
  },
  Pets: {
    place:    './pets/index.js',
    alias:    ['pet', 'pets', 'bichinho', 'bicho'],
    category: 'games',
  },
  Rpg: {
    place:    './rpg/index.js',
    alias:    ['rpg', 'aventura'],
    category: 'games',
  },
  MixQuiz: {
    place:    './mixquiz/index.js',
    alias:    ['mixquiz', 'quizmix', 'qualmix', 'adivinhamix'],
    category: 'games',
  },
  Tesouro: {
    place:    './tesouro/index.js',
    alias:    ['tesouro', 'treasure', 'cacaotesouro', 'cavar'],
    category: 'games',
  },
  Pescar: {
    place:    './pescar/index.js',
    alias:    ['pescar', 'fish', 'pesca', 'fishing'],
    category: 'games',
  },
  Fazenda: {
    place:    './fazenda/index.js',
    alias:    ['fazenda', 'farm', 'plantar'],
    category: 'games',
  },
  Missoes: {
    place:    './missoes/index.js',
    alias:    ['missoes', 'missao', 'missions', 'diarias'],
    category: 'games',
  },
  Bolsa: {
    place:    './bolsa/index.js',
    alias:    ['bolsa', 'stocks', 'acoes', 'ações'],
    category: 'games',
  },
  Temporada: {
    place:    './temporada/index.js',
    alias:    ['temporada', 'season', 'temporadas'],
    category: 'games',
  },
  Trabalhar: {
    place:    './trabalhar/index.js',
    alias:    ['trabalhar', 'trabalho', 'work', 'job', 'emprego'],
    category: 'games',
  },
  Torneio: {
    place:    './torneio/index.js',
    alias:    ['torneio', 'tournament', 'campeonato'],
    category: 'games',
  },
  Chess: {
    place:    './chess/index.js',
    alias:    ['chess', 'xadrez'],
    category: 'games',
  },
  TicTacToe: {
    place:    './tictactoe/index.js',
    alias:    ['tictactoe', 'velha', 'jogodavelha', 'ttt'],
    category: 'games',
  },
  Mix: {
    place:    './mix/index.js',
    alias:    [
      'mix', 'palavramix', 'wordmix', 'scramble', 'embaralhar',
      'guess', 'advinha', 'inverse', 'back',
    ],
    category: 'games',
  },
  Blackjack: {
    place:    './blackjack/index.js',
    alias:    ['blackjack', 'bj', '21'],
    category: 'games',
  },
  Quiz: {
    place:    './quiz/index.js',
    alias:    ['quiz', 'trivia', 'pergunta', 'vof'],
    category: 'games',
  },
  Jokenpo: {
    place:    './jokenpo/index.js',
    alias:    ['jokenpo', 'pedra', 'papel', 'tesoura', 'rps', 'jokenpô', 'janken', 'scissors'],
    category: 'games',
  },
  VerdadeOuDesafio: {
    place:    './verdadeoudesia/index.js',
    alias:    ['verdadeoudesafio', 'vod', 'verdade', 'desafio', 'truth', 'dare', 'truthordare'],
    category: 'games',
  },
  Forca: {
    place:    './forca/index.js',
    alias:    ['forca', 'hangman', 'adivinhar'],
    category: 'games',
  },
  PalavraEncadeada: {
    place:    './palavraencadeada/index.js',
    alias:    ['palavraencadeada', 'wordchain', 'encadeada'],
    category: 'games',
  },
  Wordlebr: {
    place:    './wordlebr/index.js',
    alias:    ['wordlebr', 'wordle-br', 'termobr'],
    category: 'games',
  },
  Speedrunmath: {
    place:    './speedrunmath/index.js',
    alias:    ['speedrunmath', 'mathrace', 'contarapida'],
    category: 'games',
  },
  Roletarussa: {
    place:    './roletarussa/index.js',
    alias:    ['roletarussa', 'roletadaeliminacao'],
    category: 'games',
  },
  Emojicharadas: {
    place:    './emojicharadas/index.js',
    alias:    ['emojicharadas', 'emojiquiz', 'charadaemoji'],
    category: 'games',
  },
  Simon: {
    place:    './simon/index.js',
    alias:    ['simon', 'simondiz', 'memoria'],
    category: 'games',
  },
  Duelorimas: {
    place:    './duelorimas/index.js',
    alias:    ['duelorimas', 'batalharimas', 'rapbattle'],
    category: 'games',
  },
  Bingo: {
    place:    './bingo/index.js',
    alias:    ['bingo'],
    category: 'games',
  },
} as const;
