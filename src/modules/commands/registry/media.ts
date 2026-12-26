// Manipulação e geração de mídia (stickers, áudio, imagens, texto-imagem).
import type { CommandRegistry } from './types.js';

export const MEDIA_COMMANDS: CommandRegistry = {
  Sticker: {
    place:    './sticker/index.js',
    alias:    ['sticker', 's', 'stiker', 'figurinha', 'fig', 'rename'],
    category: 'media',
  },
  Convert: {
    place:    './convert/index.js',
    alias:    ['convert', 'toimg', 'tovideo', 'toaudio', 'topng', 'tomp4', 'togif', 'toptt'],
    category: 'media',
  },
  TTP: {
    place:    './ttp/index.js',
    alias:    ['ttp', 'attp', 'text2pic', 'texto', 'textopic'],
    category: 'media',
  },
  Filtro: {
    place:    './filtro/index.js',
    alias:    ['filtro', 'filtros', 'filter', 'fx', 'efeitofoto'],
    category: 'fun',
  },
  Paleta: {
    place:    './paleta/index.js',
    alias:    ['paleta', 'palette', 'cores', 'colors', 'harmonia'],
    category: 'tools',
  },
  Legenda: {
    place:    './legenda/index.js',
    alias:    ['legenda', 'legendar', 'caption', 'memetext', 'impact'],
    category: 'fun',
  },
  VozFig: {
    place:    './vozfig/index.js',
    alias:    ['vozfig', 'figfalada', 'stickervoz', 'talksticker', 'vozsticker'],
    category: 'fun',
  },
  EmojiMix: {
    place:    './emojimix/index.js',
    alias:    ['emojimix', 'misturar', 'emojikitchen', 'kitchen', 'fusao', 'fusão'],
    category: 'fun',
  },
  Meme: {
    place:    './meme/index.js',
    // Todo nome tratado por meme/index.ts (lib-memes.ts e canvas.service.ts)
    // precisa estar neste array, senão o comando não é roteado.
    alias:    [
      // entrada / especiais
      'meme', 'instapost', 'shipimg', 'tweet', 'petpet',
      // canvafy, canvacord e filtros do sharp (meme/lib-memes.ts), com apelidos
      'affect', 'batslap', 'beautiful', 'bed', 'beijo', 'blur',
      'burn', 'cama', 'cinza', 'circle', 'colorfy', 'cor', 'dark',
      'darkness', 'deletado', 'deleted', 'distracted', 'escuro', 'facepalm', 'fuse',
      'gay', 'grey', 'greyscale', 'hitler', 'invert', 'inverter', 'jail',
      'kiss', 'later', 'lindo', 'lixo', 'pixelate', 'prisao', 'prisão',
      'procurado', 'rainbow', 'revert', 'rip', 'sepia', 'sharpen', 'shit',
      'slap', 'spank', 'trash', 'trigger', 'triggered', 'wanted', 'wasted',
      // canvas manual (memes com fundo pré-desenhado)
      'bolsonero', 'morrepraga', 'reverse', 'drake', 'wolverine',
      'jooj', 'ojjo', 'medal', 'bolsolike', 'bolsoframe', 'bolsotv',
      'spongebob', 'briggs', 'bandeira', 'edtv', 'suckerberg', 'paper',
      'pepe', 'shottv', 'romero',
    ],
    category: 'fun',
  },
  Audio: {
    place:    './audio/index.js',
    alias:    [
      'audio', 'som', 'voz', 'efeito',
      'fine', 'fat', 'nightcore', 'slow', 'fast', 'deep',
      'robot', 'vibra', 'blown', 'elevate', 'bass',
      'jazz', 'classical', 'rock', 'octasound',
    ],
    category: 'media',
  },
  Images: {
    place:    './images/index.js',
    alias:    ['img', 'imagem', 'image', 'foto', 'search', 'buscar'],
    category: 'media',
  },
  TTS: {
    place:    './tts/index.js',
    alias:    ['tts', 'falar', 'speak', 'say', 'gtts'],
    category: 'media',
  },
  Telegraph: {
    place:    './telegraph/index.js',
    alias:    ['telegraph', 'tgh', 'upload', 'hostimg', 'imghost'],
    category: 'media',
  },
  QRCode: {
    place:    './qrcode/index.js',
    alias:    ['qrcode', 'qr', 'qr-code', 'gerarqr', 'qrgen'],
    category: 'media',
  },
  Figlet: {
    place:    './figlet/index.js',
    alias:    ['figlet', 'ascii', 'artetexto', 'asciifont'],
    category: 'fun',
  },
} as const;
