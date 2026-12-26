// Comandos sociais e de entretenimento leve entre membros do grupo.
import type { CommandRegistry } from './types.js';

export const SOCIAL_COMMANDS: CommandRegistry = {
  Marry: {
    place:    './marry/index.js',
    alias:    [
      'marry', 'casar', 'casamento', 'divorce', 'divorcio',
      'couples', 'casais', 'accept', 'aceitar', 'reject', 'recusar',
      'flower', 'flor', 'married',
    ],
    category: 'fun',
  },
  Aniversario: {
    place:    './aniversario/index.js',
    alias:    ['aniversario', 'aniversário', 'birthday', 'bday', 'niver'],
    category: 'social',
  },
  Avisar: {
    place:    './avisar/index.js',
    alias:    ['avisar', 'aviso', 'broadcast', 'anuncio', 'anúncio', 'announce'],
    category: 'admin',
  },
  Horoscopo: {
    place:    './horoscopo/index.js',
    alias:    ['horoscopo', 'horóscopo', 'signo', 'zodiac', 'zodiaco', 'astro', 'aries', 'áries', 'áriez'],
    category: 'fun',
  },
  Curiosidade: {
    place:    './curiosidade/index.js',
    alias:    ['curiosidade', 'curiosidades', 'sabia', 'fato', 'fact'],
    category: 'fun',
  },
  Piada: {
    place:    './piada/index.js',
    alias:    ['piada', 'piadas', 'joke', 'jokes', 'humor', 'piadinha', 'cantada', 'piropo', 'flerte', 'paquera', 'elogio', 'elogiar', 'xinga', 'xingamento'],
    category: 'fun',
  },
  Dado: {
    place:    './dado/index.js',
    alias:    ['dado', 'dice', 'rolar', 'roll', 'd20', 'd6', 'd8', 'd4', 'd10', 'd12', 'd100'],
    category: 'fun',
  },
  Sortear: {
    place:    './sortear/index.js',
    alias:    ['sortear', 'sorteia', 'pick', 'escolher'],
    category: 'fun',
  },
  Random: {
    place:    './random/index.js',
    alias:    ['random', 'rand', 'aleatorio', 'aleatório'],
    category: 'fun',
  },
  Contar: {
    place:    './contar/index.js',
    alias:    ['contar', 'count', 'counter', 'contador', 'wordcount', 'wc', 'chars', 'palavras'],
    category: 'fun',
  },
  React: {
    place:    './react/index.js',
    alias:    ['react', 'reacao', 'reação', 'emoji', 'reagir', 'emote'],
    category: 'fun',
  },
  Ship: {
    place:    './ship/index.js',
    alias:    ['ship', 'shippar', 'shipp', 'casal', 'amor', 'compatibilidade', 'match', 'love'],
    category: 'fun',
  },
  Whois: {
    place:    './whois/index.js',
    alias:    ['whois', 'quem', 'queme', 'ip', 'dns', 'nslookup', 'ipinfo', 'geoip', 'host'],
    category: 'social',
  },
  Perfil: {
    place:    './perfil/index.js',
    alias:    ['perfil', 'profile', 'card', 'cartao', 'cartão'],
    category: 'social',
  },
  Mural: {
    place:    './mural/index.js',
    alias:    ['mural', 'quadro-de-avisos', 'pin'],
    category: 'social',
  },
  Compras: {
    place:    './lista/index.js',
    alias:    ['compras', 'shoppinglist', 'listadecompras'],
    category: 'social',
  },
  Kudos: {
    place:    './elogiar/index.js',
    alias:    ['kudos', 'parabenizar', 'famadogrupo'],
    category: 'social',
  },
  Nomes: {
    place:    './nomes/index.js',
    alias:    ['nomes', 'namegen', 'gerarnome'],
    category: 'fun',
  },
  Rep: {
    place:    './rep/index.js',
    alias:    ['rep', 'reputacao', 'karma'],
    category: 'social',
  },
  Confissao: {
    place:    './confissao/index.js',
    alias:    ['confissao', 'confissão', 'confession'],
    category: 'social',
  },
  AniversarioGrupo: {
    place:    './aniversariogrupo/index.js',
    alias:    ['aniversariogrupo', 'grupobday', 'fundacao'],
    category: 'social',
  },
  Capsula: {
    place:    './capsula/index.js',
    alias:    ['capsula', 'cápsula', 'timecapsule'],
    category: 'social',
  },
  Agenda: {
    place:    './agenda/index.js',
    alias:    ['agenda', 'calendariogrupo', 'calendario'],
    category: 'social',
  },
  Padrinho: {
    place:    './padrinho/index.js',
    alias:    ['padrinho', 'madrinha', 'mentor'],
    category: 'social',
  },
  Roletadesafio: {
    place:    './roletadesafio/index.js',
    alias:    ['roletadesafio', 'desafioaleatorio'],
    category: 'fun',
  },
} as const;
