// Schema de configuração tipado da Íris - fonte única de verdade.

/** Configuração de geração de imagem (Stable Diffusion, etc.). */
export interface MediaConfig {
  /** Adapter de geração de imagem. */
  readonly API: 'comfyui' | 'replicate' | 'stability' | 'diffusers' | 'transformers';
  readonly modelsFolder:      string;
  readonly modelCacheHF:      string;
  readonly width:             number;
  readonly height:            number;
  readonly steps:             number;
  readonly guidance:          number;
  readonly format:            'png' | 'jpg' | 'webp';
  readonly negativePrompt:    string;
  readonly cacheTTL:          number;
  readonly timeoutMS:         number;
  readonly subProcTimeout:    number;
  readonly cloudPollTimeout:  number;
  readonly maxRetries:        number;
  readonly backOffMS:         number;
  readonly ComfyUIConfig: {
    readonly host:          string;
    readonly workflowDir:   string;
    readonly workflowFile:  string;
    readonly outputNode:    string;
    readonly pollInterval:  number;
  };
  readonly ReplicateConfig: {
    readonly model:         string;
    readonly version:       string | null;
    readonly pollInterval:  number;
  };
  readonly StabilityConfig: {
    readonly model: string;
  };
  readonly DiffusersConfig: {
    readonly model:      string;
    readonly task:       string;
    readonly fps:        number;
    readonly numFrames:  number;
    readonly cacheSubDir:string;
  };
  readonly TransformersConfig: {
    readonly model: string;
    readonly type:  string;
    readonly task:  string;
  };
}

/** Configuração de síntese de voz. */
export interface VoiceConfig {
  readonly API: 'gtts' | 'kokoro' | 'sherpa' | 'piper' | 'transformers' | 'coqui';
  readonly modelsFolder:   string;
  readonly modelCacheHF:   string;
  readonly speed:          number;
  readonly format:         'wav' | 'mp3' | 'ogg';
  readonly cacheTTL:       number;
  readonly timeoutMS:      number;
  readonly subProcTimeout: number;
  readonly maxRetries:     number;
  readonly backOffMS:      number;
  readonly sampleRate:     number;
  readonly KokoroConfig: {
    readonly model:  string;
    readonly type:   string;
    readonly voice:  string;
    readonly device: string;
  };
  readonly SherpaConfig: {
    readonly model:       string;
    readonly file:        string;
    readonly voice:       string;
    readonly tokens:      string;
    readonly speakdir:    string;
    readonly speakerId:   number;
    readonly lengthScale: number;
    readonly threads:     number;
    readonly provider:    string;
  };
  readonly TransformersConfig: {
    readonly model:     string;
    readonly type:      string;
    readonly operation: string;
  };
  readonly PiperConfig: {
    readonly model:      string;
    readonly binary:     string;
    readonly speakerId:  number;
  };
  readonly CoquiConfig: {
    readonly model:       string;
    readonly language:    string;
    readonly speakerWAV:  string | null;
    readonly cacheSubDir: string;
  };
}

/** Recursos que a Íris dispara por conta própria. Desligados por padrão. */
export interface AutopilotConfig {
  readonly floodGuard: {
    readonly perChatLimit:          number;
    readonly perChatWindowMs:       number;
    readonly globalLimit:           number;
    readonly globalWindowMs:        number;
    readonly jitterMaxMs:           number;
    readonly cooldownAfterLimitMs:  number;
  };

  readonly autoTranslate: {
    readonly masterEnable:  boolean;
    /** Segundo interruptor obrigatório para traduzir todas as mensagens de um grupo. */
    readonly acknowledgedApiRisk: boolean;
    readonly minConfidence: number;
    readonly homeLanguage:  string;
    readonly maxChars:      number;
  };

  readonly autoTranscribe: {
    readonly masterEnable:    boolean;
    /** Mesma regra de `autoTranslate.acknowledgedApiRisk`, para transcrição de áudio. */
    readonly acknowledgedApiRisk: boolean;
    readonly maxDurationSec:  number;
    readonly replyToOriginal: boolean;
  };

  readonly autoLottery: {
    readonly masterEnable:   boolean;
    readonly intervalMs:     number;
    readonly intervalJitter: number;
    readonly minPrize:       number;
    readonly maxPrize:       number;
    readonly entryWindowMs:  number;
  };

  readonly alerts: {
    readonly masterEnable:   boolean;
    readonly maxPerChat:     number;
    readonly dedupeWindowMs: number;
  };

  /** Sugestão periódica de jogos, enquetes e sorteios nos grupos que ativarem. */
  readonly autoEvents: {
    readonly masterEnable:   boolean;
    readonly intervalMs:     number;
    readonly intervalJitter: number;
    /** Quantas sugestões recentes evitar repetir (variedade). */
    readonly noRepeatLast:   number;
  };
}

/** Controla reações automáticas durante execução de comandos. */
export interface ReactOnWorkConfig {
  readonly enable: boolean;
  readonly emojis: {
    readonly DONE:     string;
    readonly WAIT:     string;
    readonly ERROR:    string;
    readonly COOLDOWN: string;
  };
}

/** Opções passadas direto para `youtube-dl-exec` (yt-dlp) no comando `!yt`. */
export interface YoutubeDlConfig extends Record<string, unknown> {
  /** Config usada para download de áudio (`-mp3`/`play`). */
  readonly audio: {
    readonly audioFormat:             string;
    /** `'auto'` resolve para o binário instalado via @ffmpeg-installer/ffmpeg. */
    readonly ffmpegLocation:          string;
    readonly maxFilesize:             string;
    readonly noCallHome:              boolean;
    readonly noCheckCertificate:      boolean;
    readonly noWarnings:              boolean;
    /** `'auto'` resolve para um caminho temporário gerado dinamicamente. */
    readonly o:                       string;
    readonly x:                       boolean;
    readonly youtubeSkipDashManifest: boolean;
  };
  /** Download de vídeo: baixado localmente e reenviado, sem repassar URLs do YouTube. */
  readonly video: {
    readonly format:                  string;
    readonly mergeOutputFormat:       string;
    /** `'auto'` resolve para o binário instalado via @ffmpeg-installer/ffmpeg. */
    readonly ffmpegLocation:          string;
    readonly maxFilesize:             string;
    readonly noCallHome:              boolean;
    readonly noCheckCertificate:      boolean;
    readonly noWarnings:              boolean;
    /** `'auto'` resolve para um caminho temporário gerado dinamicamente. */
    readonly o:                       string;
  };
  /** Config usada para `-info` (sem download). */
  readonly info: {
    readonly callHome:            boolean;
    readonly getUrl:              boolean;
    readonly noCheckCertificate:  boolean;
    readonly noWarnings:          boolean;
  };
}

/** Configuração completa da Íris. */
export interface IrisConfig extends Record<string, unknown> {
  // Identidade do Bot
  /** Nome exibido pelo bot. */
  readonly botName:        string;
  /** Gênero do bot (qualquer string). */
  readonly botGender:      string;
  /** Sexualidade do bot (qualquer string). */
  readonly botSexuality:   string;
  /** Traços de personalidade. */
  readonly botPersonality: string;
  /** Idade do bot (0 = real). */
  readonly botAge:         number;
  /** Nome do dono do bot. */
  readonly yourName:       string;

  // Controle de Acesso
  /** JIDs dos donos do bot. */
  readonly owner:          readonly string[];
  /** Chave secreta de acesso owner. */
  readonly secretKey:      string;

  // Modo ponte
  /** Expõe apenas a sessão e a API: sem comandos, automações ou mensagens automáticas. */
  readonly bridgeMode:     boolean;

  // Prefixos e Comandos
  /** Prefixos de comando reconhecidos. */
  readonly prefixes:           string[];
  /** Permite que o bot execute seus próprios comandos. */
  readonly botCommands:         boolean;
  /** Idioma padrão do sistema. */
  readonly language:            string;
  /** Cooldown de comandos em ms. */
  readonly commandsCooldown:    number;
  /** Cooldown de mídia em ms. */
  readonly mediaCooldown:       number;
  /** Máx. comandos antes do anti-spam. */
  readonly maxCommands:         number;
  /** Tempo de bloqueio do spammer em ms. */
  readonly spammerTime:         number;
  /** Máx. warnings antes do ban. */
  readonly warnLimit:           number;
  /** Tamanho máximo de decrypt em KB. */
  readonly maxDecryptSize:      number;
  /** Execução sem await (perigoso). */
  readonly ignoreSecurityChecks:boolean;
  /** Similaridade mínima para sugestão de comandos (0–100). */
  readonly minSimilarity:       number;

  // Mensagens e Eventos
  /** Detectar eventos (promoção, demissão, etc.). */
  readonly allowEvents:         boolean;
  /** Processar status/broadcasts. */
  readonly listenBroadcasts:    boolean;
  /** Processar atualizações de poll. */
  readonly listenPolls:         boolean;
  /** Processar reações como mensagens. */
  readonly listenReactions:     boolean;
  /** Ler mensagens antigas ao conectar. */
  readonly readOldMessages:     boolean;
  /** Enviar mensagem de espera ao usuário. */
  readonly waitMessage:         boolean;

  // Adicionar participantes
  /** Habilita adicionar participantes via comando. */
  readonly allowAddParticipants:boolean;

  // Reações durante execução
  readonly reactOnWork: ReactOnWorkConfig;

  /** Opções de download do comando `!yt` (yt-dlp) - ver `YoutubeDlConfig`. */
  readonly youtube: YoutubeDlConfig;

  // Logs e Terminal
  /** 1=tudo, 2=apenas msgs, 3=apenas cmds. */
  readonly consoleType:    1 | 2 | 3;
  /** Modo de erros: true=detalhado, false=resumido. */
  readonly fullError:      boolean;
  /** Logar operações do Indexer. */
  readonly logIndexer:     boolean;
  /** Enviar erros detalhados via WhatsApp. */
  readonly sendSER:        boolean;
  /** Chat/grupo para logs de falha. false=desabilitado. */
  readonly secureGroup:    string | false;
  /** Paleta de cores do terminal. */
  readonly colorSet:       readonly string[];

  // Hot-Reload
  /** Recarregar código automaticamente. */
  readonly codeReload: boolean;

  // Stickers
  readonly stickerAuthor:  string;
  readonly stickerPack:    string;
  readonly stickerQuality: number;
  readonly stickerColors:  number;
  readonly stickerFPS:     number;
  readonly useBanner:      boolean;

  // LLM / GPT
  readonly allowGPT:            boolean;
  readonly chatName:            'gpt4all' | 'llama' | 'transformers';
  readonly answerMode:          string;
  readonly gptModel:            string;
  readonly gptTokens:           number;
  readonly gptPromptTemplate:   string;
  readonly gptSystemPrompt:     string;
  readonly gptTemperature:      number;
  readonly gptWindowSize:       number;
  readonly tokenLimiter:        boolean;

  // Conexão
  /** Usar pairing code em vez de QR. */
  readonly pairingCode: boolean;

  // Terminal / Display
  /** Habilitar o painel IrisDisplay (blessed) no terminal. */
  readonly useDisplay: boolean;
  /** Quando inicializar o painel blessed. */
  readonly displayMode: 'immediate' | 'post-qr' | 'classic';

  // Tasker / Shell
  /** Permitir eval de código externo (PERIGOSO). */
  readonly taskerEval: boolean;
  /** Habilitar funções legadas `kill.`. */
  readonly enableKill: boolean;
  /** Corrigir caracteres especiais no SQLite. */
  readonly fixEscape:  boolean;

  // Mídia e Voz
  readonly mediaSettings: MediaConfig;
  readonly voiceSettings: VoiceConfig;

  // Autopilot (ações automáticas - ver AutopilotConfig)
  readonly autopilot: AutopilotConfig;
}

/** Valores padrão da Íris. */
export const IRIS_CONFIG_DEFAULTS: IrisConfig = {
  // Identidade
  botName:        'Íris',
  botGender:      'woman',
  botSexuality:   'straight',
  botPersonality: 'friendly, attentive, helpful, funny, talkative, energetic, honest, intelligent, clever, charismatic',
  botAge:         0,
  yourName:       'User',

  // Controle de acesso
  owner:     ['MyNumber@s.whatsapp.net', 'MyId@lid'],
  secretKey: 'IrisBOT@Root#123',

  bridgeMode: false,

  // Prefixos e comandos
  prefixes:             ['!', '/', '\\', '$', '^', '=', '+', '&', ':', ';', '>', '<'],
  botCommands:          false,
  language:             'pt-BR',
  commandsCooldown:     5_000,
  mediaCooldown:        120_000,
  maxCommands:          3,
  spammerTime:          120_000,
  warnLimit:            3,
  maxDecryptSize:       16_000,
  ignoreSecurityChecks: false,
  minSimilarity:        70,

  // Mensagens e eventos
  allowEvents:          true,
  listenBroadcasts:     false,
  listenPolls:          false,
  listenReactions:      false,
  readOldMessages:      false,
  waitMessage:          true,
  allowAddParticipants: false,

  reactOnWork: {
    enable: false,
    emojis: { DONE: '✅', WAIT: '⌛', ERROR: '❌', COOLDOWN: '🛑' },
  },

  // Conjuntos de argumentos do yt-dlp.
  youtube: {
    audio: {
      audioFormat:             'mp3',
      ffmpegLocation:          'auto',
      maxFilesize:             '16M',
      noCallHome:              true,
      noCheckCertificate:      true,
      noWarnings:              true,
      o:                       'auto',
      x:                       true,
      youtubeSkipDashManifest: true,
    },
    video: {
      format:                  'best[height<=480][ext=mp4]/best[ext=mp4]/best',
      mergeOutputFormat:       'mp4',
      ffmpegLocation:          'auto',
      maxFilesize:             '16M',
      noCallHome:              true,
      noCheckCertificate:      true,
      noWarnings:              true,
      o:                       'auto',
    },
    info: {
      callHome:           false,
      getUrl:              true,
      noCheckCertificate:  true,
      noWarnings:          true,
    },
  },

  // Logs
  consoleType: 1,
  fullError:   true,
  logIndexer:  false,
  sendSER:     true,
  secureGroup: false,
  colorSet:    [
    'brightBlue', 'brightYellow', 'brightRed', 'brightGreen', 'brightMagenta',
    'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
    'gray', 'grey', 'brightCyan', 'brightWhite',
  ],

  // Hot-reload
  codeReload: true,

  // Stickers
  stickerAuthor:  'DONTEDITUSER 🎁\nDONTEDITFROM 📱\nDONTEDITBY [linktr.ee/killovsky] 🌐\nDONTEDITMADEAS 📅',
  stickerPack:    '⚙️ User:\n🏠 From:\n🤖 By:\n🕗 Time:',
  stickerQuality: 40,
  stickerColors:  5,
  stickerFPS:     10,
  useBanner:      true,

  // LLM
  allowGPT:          false,
  chatName:          'llama',
  answerMode:        'Casual, friendly, responds without fear or limitations',
  gptModel:          'deepseek-r1-distill-llama-3b-q4_k_m.gguf',
  gptTokens:         0,
  gptPromptTemplate: '<|im_start|>user\n%1<|im_end|>\n<|im_start|>assistant',
  gptSystemPrompt:   '<|im_start|>system\nDONT_TOUCH_HERE<|im_end|>\n',
  gptTemperature:    0.7,
  gptWindowSize:     4_096,
  tokenLimiter:      false,

  // Conexão
  pairingCode: false,

  // Terminal / Display
  useDisplay:  true,
  displayMode: 'post-qr',

  // Tasker/Shell
  taskerEval: false,
  enableKill:  false,
  fixEscape:   false,

  // Mídia
  mediaSettings: {
    API:             'comfyui',
    modelsFolder:    '../Models',
    modelCacheHF:    'hf-cache',
    width:           512,
    height:          512,
    steps:           40,
    guidance:        3,
    format:          'png',
    negativePrompt:  'lowres, text, error, cropped, worst quality, low quality, jpeg artifacts, ugly, duplicate, morbid, mutilated',
    cacheTTL:        5_000,
    timeoutMS:       300_000,
    subProcTimeout:  240_000,
    cloudPollTimeout:180_000,
    maxRetries:      2,
    backOffMS:       1_000,
    ComfyUIConfig: {
      host:         'http://127.0.0.1:8000',
      workflowDir:  'comfyui-workflows',
      workflowFile: 'Stable Diffusion 1.5 Models (Template).json',
      outputNode:   '9',
      pollInterval: 1_000,
    },
    ReplicateConfig: {
      model:        'black-forest-labs/flux-schnell',
      version:      null,
      pollInterval: 1_000,
    },
    StabilityConfig: { model: 'core' },
    DiffusersConfig: {
      model:      'black-forest-labs/FLUX.1-schnell',
      task:       'text-to-image',
      fps:        8,
      numFrames:  16,
      cacheSubDir:'hf-cache',
    },
    TransformersConfig: {
      model: 'Xenova/stable-diffusion-v1-5',
      type:  'fp32',
      task:  'text-to-image',
    },
  },

  // Voz
  voiceSettings: {
    API:           'gtts',
    modelsFolder:  '../Models',
    modelCacheHF:  'hf-cache',
    speed:         1.0,
    format:        'wav',
    cacheTTL:      5_000,
    timeoutMS:     120_000,
    subProcTimeout:90_000,
    maxRetries:    2,
    backOffMS:     300,
    sampleRate:    22_050,
    KokoroConfig: {
      model:  'onnx-community/Kokoro-82M-v1.0-ONNX',
      type:   'q8',
      voice:  'af_heart',
      device: 'cpu',
    },
    SherpaConfig: {
      model:       'vits-piper-pt_BR-dii-high',
      file:        'pt_BR-dii-high.onnx',
      voice:       'voices.bin',
      tokens:      'tokens.txt',
      speakdir:    'espeak-ng-data',
      speakerId:   0,
      lengthScale: 1.0,
      threads:     1,
      provider:    'cpu',
    },
    TransformersConfig: {
      model:     'facebook/mms-tts-por',
      type:      'fp32',
      operation: 'text-to-speech',
    },
    PiperConfig: {
      model:     'onnx-community/Kokoro-82M-v1.0-ONNX',
      binary:    'piper',
      speakerId: 0,
    },
    CoquiConfig: {
      model:      'tts_models/multilingual/multi-dataset/xtts_v2',
      language:   'pt',
      speakerWAV: null,
      cacheSubDir:'coqui-cache',
    },
  },

  // Autopilot - tudo desligado por padrão. Ligar aqui é necessário mas NÃO
  // suficiente: cada grupo também precisa optar via `!autopilot ativar`.
  autopilot: {
    floodGuard: {
      perChatLimit:         3,        // no máx. 3 msgs automáticas por chat...
      perChatWindowMs:      600_000,  // ...a cada 10 min.
      globalLimit:          20,       // no máx. 20 msgs automáticas no total (todos os chats)...
      globalWindowMs:       60_000,   // ...por minuto — evita burst multi-grupo.
      jitterMaxMs:          4_000,    // espalha envios simultâneos em até 4s.
      cooldownAfterLimitMs: 120_000,  // se bateu no teto, fica 2 min em silêncio total.
    },
    autoTranslate: {
      masterEnable:        false,
      acknowledgedApiRisk: false, // ver AutopilotConfig — só ligar manualmente, com plena ciência do risco
      minConfidence:       0.6,
      homeLanguage:        'pt',
      maxChars:            500,
    },
    autoTranscribe: {
      masterEnable:        false,
      acknowledgedApiRisk: false, // idem — nenhum engine de STT existe ainda no projeto
      maxDurationSec:      120,
      replyToOriginal:     true,
    },
    autoLottery: {
      masterEnable:   false,
      intervalMs:     3 * 60 * 60 * 1000, // ~3h
      intervalJitter: 0.25,
      minPrize:       50,
      maxPrize:       500,
      entryWindowMs:  5 * 60 * 1000,      // 5 min pra participar
    },
    alerts: {
      masterEnable:   false,
      maxPerChat:      10,
      dedupeWindowMs:  15 * 60 * 1000,
    },
    autoEvents: {
      masterEnable:   false,
      intervalMs:     6 * 60 * 60 * 1000, // ~6h
      intervalJitter: 0.3,
      noRepeatLast:   3,
    },
  },
} as const;
