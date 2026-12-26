// Utilidades gerais: ferramentas de consulta, conversão e produtividade.
import type { CommandRegistry } from './types.js';

export const UTILITY_COMMANDS: CommandRegistry = {
  Chat: {
    place:    './chat/index.js',
    alias:    ['chat', 'conversa', 'ia', 'gpt', 'ai', 'simsimi', 'cleverbot', 'imagine'],
    category: 'chat',
  },
  YouTube: {
    place:    './youtube/index.js',
    alias:    ['yt', 'youtube', 'play', 'video', 'mp3', 'mp4', 'download', 'dl', 'insta', 'tiktok', 'reels'],
    category: 'utility',
  },
  NASA: {
    place:    './nasa/index.js',
    alias:    ['nasa', 'apod', 'space', 'cosmos', 'astronomia'],
    category: 'fun',
  },
  AFK: {
    place:    './afk/index.js',
    alias:    ['afk', 'ausente', 'away', 'ocupado'],
    category: 'utility',
  },
  Trendings: {
    place:    './trendings/index.js',
    alias:    ['trend', 'trends', 'trendings', 'twitter', 'x', 'viral'],
    category: 'utility',
  },
  FourDevs: {
    place:    './4devs/index.js',
    alias:    ['4devs', 'devs', 'fakedata', 'cpf', 'cnpj', 'dados'],
    category: 'utility',
  },
  MAL: {
    place:    './mal/index.js',
    alias:    ['anime', 'mal', 'myanimelist', 'animes'],
    category: 'fun',
  },
  Encurtar: {
    place:    './encurtar/index.js',
    alias:    ['encurtar', 'encurta', 'tinyurl', 'shorturl', 'short', 'url'],
    category: 'utility',
  },
  Cep: {
    place:    './cep/index.js',
    alias:    ['cep', 'postal', 'endereco', 'endereço', 'zipcode', 'viacep'],
    category: 'utility',
  },
  Moeda: {
    place:    './moeda/index.js',
    alias:    ['moeda', 'cambio', 'câmbio', 'currency', 'exchange', 'cotacao', 'cotação'],
    category: 'utility',
  },
  Lembrete: {
    place:    './lembrete/index.js',
    alias:    ['lembrete', 'lembrar', 'remind', 'reminder', 'alarme', 'alarm', 'timer'],
    category: 'utility',
  },
  Feedback: {
    place:    './feedback/index.js',
    alias:    ['feedback', 'sugestao', 'bug', 'report', 'contato', 'sugestão'],
    category: 'utility',
  },
  Id: {
    place:    './id/index.js',
    alias:    ['id', 'jid', 'myjid', 'meujid', 'whoami', 'quemeu'],
    category: 'utility',
  },
  Cooldown: {
    place:    './cooldown/index.js',
    alias:    ['cooldown', 'cd', 'cooldowns'],
    category: 'utility',
  },
  Tradutor: {
    place:    './tradutor/index.js',
    alias:    ['trad', 'tradutor', 'traduzir', 'translate', 'tr', 'traduz', 'traducao', 'tradução'],
    category: 'tools',
  },
  Idioma: {
    place:    './idioma/index.js',
    alias:    ['idioma', 'language', 'lang', 'meuidioma'],
    category: 'tools',
  },
  Clima: {
    place:    './clima/index.js',
    alias:    ['clima', 'tempo', 'weather', 'previsao', 'previsão'],
    category: 'tools',
  },
  Calculadora: {
    place:    './calculadora/index.js',
    alias:    ['calc', 'calculadora', 'calcular', 'math', 'matematica', 'conta', '='],
    category: 'tools',
  },
  DDD: {
    place:    './ddd/index.js',
    alias:    ['ddd', 'codigoregiao', 'dddbr', 'codigo', 'codigoarea', 'areacode', 'telefone'],
    category: 'utility',
  },
  Senha: {
    place:    './senha/index.js',
    alias:    ['senha', 'password', 'gerarsenha', 'pwgen'],
    category: 'tools',
  },
  Validar: {
    place:    './validar/index.js',
    alias:    ['validar', 'validarcpf', 'validarcnpj', 'checkcpf', 'checkcnpj'],
    category: 'tools',
  },
  Resumo: {
    place:    './resumo/index.js',
    alias:    ['resumo', 'resume', 'resumir', 'summarize', 'summary', 'tldr', 'tl;dr', 'sintetizar', 'sinopse'],
    category: 'utility',
  },
  Tabela: {
    place:    './tabela/index.js',
    alias:    ['tabela', 'table', 'tabular', 'csv', 'formatar', 'grid', 'lista'],
    category: 'utility',
  },
  Fitness: {
    place:    './fitness/index.js',
    alias:    ['fitness', 'imc', 'kcal', 'fitlife', 'health_calc', 'corpo', 'bmi'],
    category: 'utility',
  },
  Ajuda: {
    place:    './ajuda/index.js',
    alias:    ['ajuda', 'help', 'menu', 'comandos', 'commands', 'start'],
    category: 'utility',
  },
  Conversor: {
    place:    './converter/index.js',
    alias:    ['conversor', 'converter', 'unidade', 'convunidade', 'unitconvert'],
    category: 'utility',
  },
  Rachar: {
    place:    './rachar/index.js',
    alias:    ['rachar', 'splitbill', 'dividir'],
    category: 'utility',
  },
  Contagem: {
    place:    './contagem/index.js',
    alias:    ['contagem', 'countdown', 'regressiva'],
    category: 'utility',
  },
  Checarlink: {
    place:    './checarlink/index.js',
    alias:    ['checarlink', 'verificarlink', 'linksuspeito'],
    category: 'utility',
  },
  Rastreio: {
    place:    './rastreio/index.js',
    alias:    ['rastreio', 'trackorder', 'rastrear'],
    category: 'utility',
  },
  Groupstats: {
    place:    './groupstats/index.js',
    alias:    ['groupstats', 'estatisticasgrupo', 'painelgrupo'],
    category: 'utility',
  },
  Modosimples: {
    place:    './modosimples/index.js',
    alias:    ['modosimples', 'simplemode', 'textosimples'],
    category: 'utility',
  },
  Brainstorm: {
    place:    './brainstorm/index.js',
    alias:    ['brainstorm', 'chuvadeideias'],
    category: 'utility',
  },
  Debate: {
    place:    './debate/index.js',
    alias:    ['debate', 'prosecontras'],
    category: 'utility',
  },
  Ata: {
    place:    './ata/index.js',
    alias:    ['ata', 'atadereuniao'],
    category: 'utility',
  },
} as const;
