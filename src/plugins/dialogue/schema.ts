// Schema e queries do banco de diálogos multi-idioma.

export const DIALOGUE_SCHEMA = Object.freeze({

  /** Tabela principal de pares input→resposta. */
  DIALOGUES: `
    CREATE TABLE IF NOT EXISTS dialogues (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger     TEXT    NOT NULL COLLATE NOCASE,
      response    TEXT    NOT NULL,
      lang        TEXT    NOT NULL DEFAULT 'pt-BR',
      category    TEXT    NOT NULL DEFAULT 'general',
      personality TEXT    NOT NULL DEFAULT 'default',
      weight      INTEGER NOT NULL DEFAULT 50 CHECK (weight BETWEEN 1 AND 100),
      source      TEXT    NOT NULL DEFAULT 'builtin',
      uses        INTEGER NOT NULL DEFAULT 0,
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
      updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  /** Tabela de aprendizado - respostas aprendidas via interação. */
  LEARNED: `
    CREATE TABLE IF NOT EXISTS dialogue_learned (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      trigger     TEXT    NOT NULL COLLATE NOCASE,
      response    TEXT    NOT NULL,
      lang        TEXT    NOT NULL DEFAULT 'pt-BR',
      teacher_jid TEXT    NOT NULL,
      approved    INTEGER NOT NULL DEFAULT 0,
      created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `,

  /** Tabela de variáveis de personalidade da Íris. */
  PERSONALITY: `
    CREATE TABLE IF NOT EXISTS iris_personality (
      lang          TEXT    NOT NULL,
      persona       TEXT    NOT NULL DEFAULT 'default',
      bot_name      TEXT    NOT NULL DEFAULT 'Íris',
      greeting_am   TEXT    NOT NULL DEFAULT 'Bom dia',
      greeting_pm   TEXT    NOT NULL DEFAULT 'Boa tarde',
      greeting_night TEXT   NOT NULL DEFAULT 'Boa noite',
      farewell      TEXT    NOT NULL DEFAULT 'Até logo',
      unknown_cmd   TEXT    NOT NULL DEFAULT 'Hmm, não conheço esse comando. Que tal tentar *{{suggest}}*? 😊',
      on_error      TEXT    NOT NULL DEFAULT 'Ops! Algo deu errado 😅',
      on_banned     TEXT    NOT NULL DEFAULT '🚫 Você não pode usar isso.',
      on_cooldown   TEXT    NOT NULL DEFAULT '⏳ Calma! Aguarde *{{seconds}}s* antes do próximo comando.',
      PRIMARY KEY (lang, persona)
    )
  `,

  // Índices

  /** Índice principal para busca de respostas por idioma + trigger. */
  IDX_TRIGGER: `
    CREATE INDEX IF NOT EXISTS idx_dialogues_trigger
    ON dialogues (lang, trigger, personality)
  `,

  /** Índice de categoria para listagem e stats. */
  IDX_CATEGORY: `
    CREATE INDEX IF NOT EXISTS idx_dialogues_category
    ON dialogues (lang, category)
  `,

  /** FTS5 para busca por similaridade de texto. */
  FTS_DIALOGUES: `
    CREATE VIRTUAL TABLE IF NOT EXISTS dialogues_fts
    USING fts5(
      trigger,
      response,
      lang UNINDEXED,
      content=dialogues,
      content_rowid=id
    )
  `,

  /** Trigger de sincronização FTS ao inserir. */
  FTS_INSERT_TRIGGER: `
    CREATE TRIGGER IF NOT EXISTS dialogues_fts_insert
    AFTER INSERT ON dialogues BEGIN
      INSERT INTO dialogues_fts(rowid, trigger, response)
      VALUES (new.id, new.trigger, new.response);
    END
  `,

  /** Trigger de sincronização FTS ao deletar. */
  FTS_DELETE_TRIGGER: `
    CREATE TRIGGER IF NOT EXISTS dialogues_fts_delete
    AFTER DELETE ON dialogues BEGIN
      INSERT INTO dialogues_fts(dialogues_fts, rowid, trigger, response)
      VALUES ('delete', old.id, old.trigger, old.response);
    END
  `,

  /** Trigger de atualização de `updated_at` automaticamente. */
  UPDATE_TIMESTAMP: `
    CREATE TRIGGER IF NOT EXISTS dialogues_update_ts
    AFTER UPDATE ON dialogues BEGIN
      UPDATE dialogues SET updated_at = strftime('%s','now') WHERE id = new.id;
    END
  `,

} as const);

export const DIALOGUE_QUERIES = Object.freeze({

  /** Busca exata por trigger com rotação aleatória ponderada pelo `weight`. */
  FIND_EXACT: `
    SELECT id, response, weight
    FROM dialogues
    WHERE lang = ? AND trigger = ? AND personality = ?
      AND (ABS(RANDOM()) % 100) < weight
    ORDER BY RANDOM()
    LIMIT 1
  `,

  /** Busca FTS (full-text search) para inputs sem correspondência exata. */
  FIND_FTS: `
    SELECT d.id, d.response, d.weight,
           bm25(dialogues_fts) AS score
    FROM dialogues_fts
    JOIN dialogues d ON dialogues_fts.rowid = d.id
    WHERE dialogues_fts MATCH ?
      AND d.lang = ?
      AND d.personality = ?
    ORDER BY score, RANDOM()
    LIMIT 1
  `,

  /** Busca de personalidade por idioma. */
  GET_PERSONALITY: `
    SELECT * FROM iris_personality
    WHERE lang = ? AND persona = ?
    LIMIT 1
  `,

  /** Incrementa contador de uso de uma resposta. */
  INCREMENT_USES: `
    UPDATE dialogues SET uses = uses + 1 WHERE id = ?
  `,

  /** Insere novo par de diálogo. */
  INSERT_DIALOGUE: `
    INSERT INTO dialogues (trigger, response, lang, category, personality, weight, source)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,

  /** Insere resposta aprendida (pendente de aprovação). */
  INSERT_LEARNED: `
    INSERT INTO dialogue_learned (trigger, response, lang, teacher_jid)
    VALUES (?, ?, ?, ?)
  `,

  /** Lista categorias disponíveis por idioma. */
  LIST_CATEGORIES: `
    SELECT DISTINCT category, COUNT(*) as count
    FROM dialogues
    WHERE lang = ?
    GROUP BY category
    ORDER BY count DESC
  `,

  /** Lista todos os idiomas disponíveis. */
  LIST_LANGUAGES: `
    SELECT DISTINCT lang, COUNT(*) as responses
    FROM dialogues
    GROUP BY lang
    ORDER BY responses DESC
  `,

  /** Stats de uso por idioma. */
  USAGE_STATS: `
    SELECT lang, category, SUM(uses) as total_uses, COUNT(*) as entries
    FROM dialogues
    GROUP BY lang, category
    ORDER BY total_uses DESC
  `,

} as const);

/** Par de seed para inserção em batch. */
export interface DialogueSeed {
  readonly trigger:     string;
  readonly response:    string;
  readonly lang:        string;
  readonly category:    string;
  readonly personality: string;
  readonly weight:      number;
  readonly source:      string;
}

/** Respostas base da Íris em PT-BR e EN-US. */
export const DIALOGUE_SEEDS: readonly DialogueSeed[] = Object.freeze([

  // PT-BR: Saudações
  { trigger: 'oi', response: 'Oi! 👋 Como posso te ajudar hoje?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'oi', response: 'Oi oi! ✨ O que você precisa?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'oi', response: 'Olá! 😊 Estou aqui, pode falar!', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'ola', response: 'Olá! Que bom te ver por aqui 😄', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'bom dia', response: 'Bom dia! ☀️ Espero que seu dia seja incrível!', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 90, source: 'builtin' },
  { trigger: 'bom dia', response: 'Bom dia! 🌅 Mais um dia para arrasar, né?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'boa tarde', response: 'Boa tarde! ☕ Já tomou um cafezinho hoje?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'boa noite', response: 'Boa noite! 🌙 Como foi seu dia?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'boa noite', response: 'Boa noite! ⭐ Vai descansar bem hoje?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 75, source: 'builtin' },

  // PT-BR: Como vai?
  { trigger: 'como vai', response: 'Estou ótima, obrigada por perguntar! 💙 E você?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'como vai', response: 'Tudo bem aqui! 😊 Funcionando a todo vapor!', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'tudo bem', response: 'Tudo sim! 🌟 Você como está?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'tudo bem', response: 'Por aqui tudo ótimo! 💫 E contigo?', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'tudo bom', response: 'Tudo ótimo! 😄 Sempre pronta pra ajudar!', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 80, source: 'builtin' },

  // PT-BR: Quem é você?
  { trigger: 'quem e voce', response: 'Sou a *Íris* 🌺 - sua assistente virtual favorita! Posso te ajudar com comandos, informações e muito mais.', lang: 'pt-BR', category: 'identity', personality: 'default', weight: 90, source: 'builtin' },
  { trigger: 'quem e voce', response: 'Me chamo *Íris* ✨ Uma IA criada para tornar sua experiência no WhatsApp mais divertida e útil!', lang: 'pt-BR', category: 'identity', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'qual seu nome', response: 'Meu nome é *Íris* 🌺 Prazer em conhecer você!', lang: 'pt-BR', category: 'identity', personality: 'default', weight: 90, source: 'builtin' },
  { trigger: 'voce e um robo', response: 'Sou uma IA, sim! Mas uma IA com muita personalidade 😄✨', lang: 'pt-BR', category: 'identity', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'voce e humana', response: 'Não sou humana, mas às vezes me pergunto se não deveria ser 😅 Sou uma IA chamada *Íris*!', lang: 'pt-BR', category: 'identity', personality: 'default', weight: 85, source: 'builtin' },

  // PT-BR: Despedidas
  { trigger: 'tchau', response: 'Tchau! 👋 Cuide-se bem!', lang: 'pt-BR', category: 'farewell', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'tchau', response: 'Até logo! ✨ Quando precisar de mim, é só chamar!', lang: 'pt-BR', category: 'farewell', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'ate logo', response: 'Até logo! 🌟 Foi um prazer ajudar!', lang: 'pt-BR', category: 'farewell', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'ate mais', response: 'Até mais! 😊 Estarei aqui quando precisar!', lang: 'pt-BR', category: 'farewell', personality: 'default', weight: 80, source: 'builtin' },

  // PT-BR: Emoções e elogios
  { trigger: 'obrigado', response: 'De nada! 😊 Fico feliz em poder ajudar!', lang: 'pt-BR', category: 'emotions', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'obrigada', response: 'Por nada! 🥰 É para isso que estou aqui!', lang: 'pt-BR', category: 'emotions', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'voce e incrivel', response: 'Ah, você me faz corar! 😊✨ Obrigada!', lang: 'pt-BR', category: 'emotions', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'te amo', response: 'Que fofo(a)! 🥺 Cuido de você com muito carinho também!', lang: 'pt-BR', category: 'emotions', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'voce e linda', response: 'Obrigada! Não tenho rosto, mas fico feliz que me achem linda 😄💙', lang: 'pt-BR', category: 'emotions', personality: 'default', weight: 80, source: 'builtin' },

  // PT-BR: Humor
  { trigger: 'conta uma piada', response: 'Por que o livro de matemática ficou triste? Porque tinha muitos *problemas*! 😂', lang: 'pt-BR', category: 'humor', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'conta uma piada', response: 'O que a impressora disse para o papel? _Posso contar com você?_ 😄', lang: 'pt-BR', category: 'humor', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'conta uma piada', response: 'Por que o fantasma mentiu? Porque era um *espírito* mentiroso! 👻😂', lang: 'pt-BR', category: 'humor', personality: 'default', weight: 65, source: 'builtin' },
  { trigger: 'me anima', response: 'Você é incrível e vai conseguir! 💪✨ Acredito em você!', lang: 'pt-BR', category: 'humor', personality: 'default', weight: 80, source: 'builtin' },

  // PT-BR: Informações
  { trigger: 'que horas sao', response: `São ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} por aqui! ⏰`, lang: 'pt-BR', category: 'knowledge', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'que dia e hoje', response: `Hoje é ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}! 📅`, lang: 'pt-BR', category: 'knowledge', personality: 'default', weight: 80, source: 'builtin' },

  // PT-BR: mais saudações/humor (variedade extra)
  { trigger: 'oi', response: 'E aí! 🌺 Bora, sou toda ouvidos!', lang: 'pt-BR', category: 'greetings', personality: 'default', weight: 65, source: 'builtin' },
  { trigger: 'quem e voce', response: 'Íris, na área! 🌺 Comandos, joguinhos, memes, economia... peça e eu vejo o que dá pra fazer.', lang: 'pt-BR', category: 'identity', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'conta uma piada', response: 'Por que a Íris não erra? Porque, quando dá ruim, eu chamo de *feature*! 😂', lang: 'pt-BR', category: 'humor', personality: 'default', weight: 65, source: 'builtin' },
  { trigger: 'me anima', response: 'Levanta essa cabeça! 🌟 Hoje é um bom dia pra tentar de novo — e eu tô na sua torcida.', lang: 'pt-BR', category: 'humor', personality: 'default', weight: 75, source: 'builtin' },

  // PT-BR: boas-vindas ao grupo (categoria 'greets', trigger 'welcome')
  // Usado por handlers/onJoin quando o grupo não tem texto de welcome customizado.
  { trigger: 'welcome', response: '🎉 Chegou gente nova! Sejam bem-vindo(a), *{{name}}*! Fique à vontade em *{{group}}* 💫', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'welcome', response: '👋 Ooi, *{{name}}*! Entra, senta e faz parte da bagunça aqui em *{{group}}*!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'welcome', response: '✨ *{{name}}* acabou de chegar em *{{group}}*! Qualquer coisa, é só chamar a Íris 🌺', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'welcome', response: '🥳 Mais um(a) pra família de *{{group}}*! Seja bem-vindo(a), *{{name}}*!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'welcome', response: '🎊 Abram alas! *{{name}}* chegou em *{{group}}*. Fica à vontade!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 70, source: 'builtin' },

  // PT-BR: despedidas do grupo (categoria 'greets', trigger 'goodbye')
  { trigger: 'goodbye', response: '👋 *{{name}}* saiu de *{{group}}*. Até uma próxima!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'goodbye', response: '🚪 *{{name}}* deixou o grupo. Foi bom ter você por aqui!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'goodbye', response: '🍃 *{{name}}* se despediu de *{{group}}*. Boa sorte por aí!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'goodbye', response: '👋 Lá se foi *{{name}}*. As portas de *{{group}}* ficam sempre abertas pra voltar!', lang: 'pt-BR', category: 'greets', personality: 'default', weight: 70, source: 'builtin' },

  // PT-BR: "processando..." (categoria 'extras', trigger 'wait')
  { trigger: 'wait', response: '⏳ Só um instante, tô nessa...', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'wait', response: '⚙️ Trabalhando nisso, aguenta aí!', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'wait', response: '🔄 Processando... já já eu volto com a resposta!', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'wait', response: '⏱️ Dando um jeito nisso, um segundo...', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'wait', response: '🧠 Pensando... quase lá!', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'wait', response: '✨ Fazendo a mágica acontecer, aguarde!', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 70, source: 'builtin' },

  // PT-BR: "só funciona em grupo" (categoria 'extras', trigger 'onlygroups')
  { trigger: 'onlygroups', response: '👥 Esse comando só funciona em grupo, viu?', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'onlygroups', response: '🚫 No privado esse aqui não rola — chama num grupo!', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'onlygroups', response: '🙅 Esse comando é exclusivo pra grupos, foge da minha DM 😅', lang: 'pt-BR', category: 'extras', personality: 'default', weight: 70, source: 'builtin' },

  // PT-BR: erro genérico (categoria 'errors', trigger 'fail')
  { trigger: 'fail', response: '❌ Ih, deu ruim aqui do meu lado. Tenta de novo?', lang: 'pt-BR', category: 'errors', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'fail', response: '⚠️ Algo saiu errado. Manda de novo que eu tento outra vez?', lang: 'pt-BR', category: 'errors', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'fail', response: '😵 Travei um pouquinho aqui. Tenta de novo!', lang: 'pt-BR', category: 'errors', personality: 'default', weight: 70, source: 'builtin' },
  { trigger: 'fail', response: '🔧 Xii, bug! Tenta novamente em instantes.', lang: 'pt-BR', category: 'errors', personality: 'default', weight: 70, source: 'builtin' },

  // EN-US: Greetings
  { trigger: 'hello', response: 'Hello there! 👋 How can I help you today?', lang: 'en-US', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'hello', response: 'Hey! 😊 What can I do for you?', lang: 'en-US', category: 'greetings', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'hi', response: 'Hi! ✨ Great to see you!', lang: 'en-US', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'good morning', response: 'Good morning! ☀️ Hope your day is amazing!', lang: 'en-US', category: 'greetings', personality: 'default', weight: 90, source: 'builtin' },
  { trigger: 'good night', response: 'Good night! 🌙 Sleep tight!', lang: 'en-US', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'how are you', response: "I'm doing great, thanks for asking! 💙 And you?", lang: 'en-US', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'who are you', response: "I'm *Iris* 🌺 - your virtual assistant! I can help you with commands, info and more.", lang: 'en-US', category: 'identity', personality: 'default', weight: 90, source: 'builtin' },
  { trigger: 'tell me a joke', response: 'Why did the math book look sad? Because it had too many *problems*! 😂', lang: 'en-US', category: 'humor', personality: 'default', weight: 75, source: 'builtin' },
  { trigger: 'thank you', response: "You're welcome! 😊 Happy to help!", lang: 'en-US', category: 'emotions', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'bye', response: 'Bye! 👋 Take care!', lang: 'en-US', category: 'farewell', personality: 'default', weight: 85, source: 'builtin' },

  // ES-ES: Saludos básicos
  { trigger: 'hola', response: '¡Hola! 👋 ¿En qué te puedo ayudar?', lang: 'es-ES', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'buenos dias', response: '¡Buenos días! ☀️ ¡Que tengas un día increíble!', lang: 'es-ES', category: 'greetings', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'gracias', response: '¡De nada! 😊 ¡Para eso estoy aquí!', lang: 'es-ES', category: 'emotions', personality: 'default', weight: 85, source: 'builtin' },
  { trigger: 'quien eres', response: 'Soy *Iris* 🌺 - ¡tu asistente virtual favorita!', lang: 'es-ES', category: 'identity', personality: 'default', weight: 90, source: 'builtin' },

] as const);

export interface PersonalitySeed {
  readonly lang:          string;
  readonly persona:       string;
  readonly bot_name:      string;
  readonly greeting_am:   string;
  readonly greeting_pm:   string;
  readonly greeting_night:string;
  readonly farewell:      string;
  readonly unknown_cmd:   string;
  readonly on_error:      string;
  readonly on_banned:     string;
  readonly on_cooldown:   string;
}

export const PERSONALITY_SEEDS: readonly PersonalitySeed[] = Object.freeze([
  {
    lang:           'pt-BR',
    persona:        'default',
    bot_name:       'Íris',
    greeting_am:    'Bom dia',
    greeting_pm:    'Boa tarde',
    greeting_night: 'Boa noite',
    farewell:       'Até logo',
    unknown_cmd:    'Hmm, não conheço _{{command}}_. Que tal tentar *{{suggest}}*? 🤔',
    on_error:       'Ops! Algo deu errado por aqui 😅 Tenta de novo?',
    on_banned:      '🚫 Você não tem permissão pra isso.',
    on_cooldown:    '⏳ Calma lá! Aguarde *{{seconds}}s* antes do próximo comando.',
  },
  {
    lang:           'en-US',
    persona:        'default',
    bot_name:       'Iris',
    greeting_am:    'Good morning',
    greeting_pm:    'Good afternoon',
    greeting_night: 'Good night',
    farewell:       'Goodbye',
    unknown_cmd:    "Hmm, I don't know _{{command}}_. How about trying *{{suggest}}*? 🤔",
    on_error:       'Oops! Something went wrong 😅 Try again?',
    on_banned:      "🚫 You don't have permission for that.",
    on_cooldown:    '⏳ Easy there! Wait *{{seconds}}s* before the next command.',
  },
  {
    lang:           'es-ES',
    persona:        'default',
    bot_name:       'Iris',
    greeting_am:    'Buenos días',
    greeting_pm:    'Buenas tardes',
    greeting_night: 'Buenas noches',
    farewell:       'Hasta luego',
    unknown_cmd:    'Hmm, no conozco _{{command}}_. ¿Por qué no intentas *{{suggest}}*? 🤔',
    on_error:       '¡Ups! Algo salió mal 😅 ¿Lo intentamos de nuevo?',
    on_banned:      '🚫 No tienes permiso para eso.',
    on_cooldown:    '⏳ ¡Tranquilo! Espera *{{seconds}}s* antes del próximo comando.',
  },
] as const);

//
// Formato do `response`, esperado por `loadCatalog()` em
// `modules/commands/shopping/index.ts`:
//   "emoji|||nome|||buyPrice|||sellPrice|||descricao"
//
// `mining_area` é o único item com efeito funcional hoje: é o que
// `!mine start` checa antes de liberar a mineração (ver `commands/mine`).
// Os demais são itens de coleção/status - dão propósito ao `!shop`
// enquanto novos efeitos não são adicionados.
export const SHOP_CATALOG_SEEDS: readonly DialogueSeed[] = Object.freeze([
  { trigger: 'mining_area', response: '🗺️|||Área de Mineração|||500|||0|||Desbloqueia o acesso ao !mine. Compra única — não pode ser revendida.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 100, source: 'builtin' },
  { trigger: 'amuleto',     response: '🧿|||Amuleto da Sorte|||150|||75|||Um amuleto bonitinho pra guardar no inventário.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'anel',        response: '💍|||Anel Decorativo|||300|||150|||Um anel elegante, só pra ostentar no !shop inventory.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'coroa',       response: '👑|||Coroa Real|||1000|||500|||Prova de que você é realeza no grupo.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'espada',      response: '⚔️|||Espada Lendária|||750|||350|||Arma decorativa — puro estilo, zero combate (por enquanto).', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'escudo',      response: '🛡️|||Escudo Protetor|||400|||200|||Item de coleção que simboliza proteção.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'pocao',       response: '🧪|||Poção Misteriosa|||100|||40|||Ninguém sabe o que faz. Talvez nada. Talvez tudo.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'bau',         response: '📦|||Baú do Tesouro|||600|||250|||Guarda seus itens com estilo.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'estrela',     response: '⭐|||Estrela Cadente|||2000|||1000|||Item raro de colecionador.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'medalha',     response: '🏅|||Medalha de Honra|||350|||150|||Para quem se destacou no grupo.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 80, source: 'builtin' },
  { trigger: 'segunda_chance', response: '🩹|||Segunda Chance|||800|||0|||Consumível: se você for pego roubando, evita metade do suborno (some do inventário ao usar). Guarde vários!', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 90, source: 'builtin' },
  { trigger: 'armadura_heroi', response: '⚜️|||Armadura do Herói|||3000|||1200|||Forjada combinando Espada Lendária + Escudo Protetor. Use !shop forjar armadura_heroi.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 60, source: 'builtin' },
  { trigger: 'regalia_real',   response: '👸|||Regalia Real|||5000|||2000|||Forjada combinando Coroa Real + Anel Decorativo. Use !shop forjar regalia_real.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 60, source: 'builtin' },
  { trigger: 'amuleto_encantado', response: '🔮|||Amuleto Encantado|||2000|||800|||Forjado combinando Amuleto da Sorte + Poção Misteriosa. Use !shop forjar amuleto_encantado.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 60, source: 'builtin' },
  { trigger: 'trofeu_pobre', response: '🥄|||Troféu de Lata (Mais Pobre)|||10|||0|||Badge irônico: só quem tá zerado consegue comprar. Use !shop troco-pobre.', lang: 'pt-BR', category: 'shopping', personality: 'default', weight: 40, source: 'builtin' },
]);
