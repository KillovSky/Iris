// Contrato padrão que todo módulo de comando da Íris deve satisfazer.

import type { IncomingMessage, ISession, IGroupManager } from '../../plugins/session/contracts.js';
import type { ISqlPlugin }               from '../../plugins/sql/index.js';
import type { IIndexer }                 from '../../plugins/indexer/index.js';
import type { IPermissions, PermissionLevel } from '../../plugins/permissions/index.js';
import type { II18n }                    from '../../contracts/i18n.js';
import type { ILogger }                  from '../../contracts/logger.js';
import type {
  LevelingRecord, BankRecord, GroupRecord, PersonalRecord,
} from '../../plugins/sql/repositories.js';

/** Informações enriquecidas do remetente. */
export interface CommandSender {
  /** JID completo ("5511...@s.whatsapp.net" ou "@lid"). */
  readonly id:          string;
  /** Apenas user part, sem @servidor e sem :device. */
  readonly number:      string;
  /** Nome de exibição (pushName). */
  readonly name:        string;
  /** true se o JID usa formato LID (@lid). */
  readonly isLid:       boolean;
  /** 'ios' | 'android' | 'web' | 'desktop' | 'unknown'. */
  readonly platform:    string;
  /** true se é o owner configurado ou secretKey presente no body. */
  readonly isOwner:     boolean;
  /** true se é o próprio bot. */
  readonly isBot:       boolean;
  /** true se é VIP no grupo atual. */
  readonly isVip:       boolean;
  /** true se é moderador no grupo atual. */
  readonly isModerator: boolean;
  /** true se está na blocklist do bot. */
  readonly isBlocked:   boolean;
}

/** Informações enriquecidas do chat/grupo. */
export interface CommandChat {
  /** JID do chat. */
  readonly id:         string;
  /** true se é grupo. */
  readonly isGroup:    boolean;
  /** Nome do grupo (ou 'PV' em privado). */
  readonly name:       string;
  /** Todos os JIDs de membros (vazia em PV). */
  readonly members:    readonly string[];
  /** JIDs dos admins (vazia em PV). */
  readonly admins:     readonly string[];
  /** true se o remetente é admin. */
  readonly isAdmin:    boolean;
  /** true se o bot é admin. */
  readonly isBotAdmin: boolean;
  /** JID do superadmin/criador (undefined em PV). */
  readonly creator:    string | undefined;
  /** true se o remetente é o criador do grupo. */
  readonly isCreator:  boolean;
}

/** Metadados de mídia da mensagem. */
export interface CommandMedia {
  /** true se contém mídia. */
  readonly exists:      boolean;
  /** MIME type. */
  readonly mimetype:    string;
  /** Buffer baixado (null se não baixado). */
  readonly buffer:      Buffer | null;
  readonly isImage:     boolean;
  readonly isVideo:     boolean;
  readonly isAudio:     boolean;
  readonly isSticker:   boolean;
  readonly isDocument:  boolean;
  /** true se é gif (videoMessage.gifPlayback). */
  readonly isGif:       boolean;
  /** true se pode virar sticker (isImage || isVideo). */
  readonly canSticker:  boolean;
  /** true se é mensagem de ver uma vez (viewOnce). */
  readonly isViewOnce:  boolean;
  readonly isContact:   boolean;
  readonly isLocation:  boolean;
}

/** Informações da mensagem citada (reply). */
export interface CommandQuoted {
  /** true se é uma resposta a outra mensagem. */
  readonly exists:     boolean;
  /** Tipo sem 'Message' em lowercase (ex: 'image', 'audio', 'text'). */
  readonly type:       string;
  readonly isSticker:  boolean;
  /** true se o sticker citado é animado. */
  readonly isAnimated: boolean;
  readonly isViewOnce: boolean;
  /** MIME type da mídia citada (vazio se sem mídia). */
  readonly mimetype:   string;
}

/** Métricas de tempo. */
export interface CommandTiming {
  /** Latência em ms entre timestamp da mensagem e momento do processamento. */
  readonly pingMs:      number;
  /** Timestamp Unix (ms) do início do processamento no dispatcher. */
  readonly processedAt: number;
}

/** Flags booleanas diversas. */
export interface CommandFlags {
  readonly isInvite:       boolean;
  readonly isReaction:     boolean;
  readonly isLiveLocation: boolean;
}

/** Dados de enquete (poll). */
export interface CommandPoll {
  readonly name:    string | undefined;
  readonly options: readonly string[] | undefined;
}

/** Dados do banco pré-carregados para este usuário/grupo. */
export interface CommandDb {
  /** Leveling do usuário neste grupo (null em PV ou registro inexistente). */
  readonly leveling: LevelingRecord | null;
  /** Dados bancários do usuário (null se não existe). */
  readonly bank:     BankRecord | null;
  /** Configurações do grupo (null em PV). */
  readonly group:    GroupRecord | null;
  /** Dados pessoais do usuário (null se não existe). */
  readonly personal: PersonalRecord | null;
}

/** Tudo que um comando precisa para executar. */
export interface CommandContext {
  /** Mensagem que disparou o comando. */
  readonly message:  IncomingMessage;

  /** Argumentos após o nome do comando. */
  readonly args:     readonly string[];

  /** args.join(' ') - string contínua dos argumentos. */
  readonly arg:      string;

  /** args em lowercase. */
  readonly argl:     readonly string[];

  /** args em uppercase. */
  readonly argc:     readonly string[];

  /** Sessão ativa - para enviar respostas. */
  readonly session:  ISession;

  /** Gerenciador de grupo - kick, promote, demote, lock, etc. */
  readonly groups:   IGroupManager;

  /** Informações enriquecidas do remetente. */
  readonly sender:   CommandSender;

  /** Informações enriquecidas do chat/grupo. */
  readonly chat:     CommandChat;

  /** Metadados de mídia. */
  readonly media:    CommandMedia;

  /** Mensagem citada (reply). */
  readonly quoted:   CommandQuoted;

  /** Métricas de tempo (pingMs, processedAt). */
  readonly timing:   CommandTiming;

  /** Flags diversas (isInvite, isReaction, isLiveLocation). */
  readonly flags:    CommandFlags;

  /** Dados de enquete (name, options). */
  readonly poll:     CommandPoll;

  /** Dados do banco pré-carregados (leveling, bank, group, personal). */
  readonly db:       CommandDb;

  /** Comando aleatório para sugestão em mensagens de erro/help. */
  readonly suggestCommand: string;

  /** Atalho: marca como lida + "digitando". */
  markTyping?(): Promise<void>;

  /** Banco de dados - para persistência. */
  readonly sql:      ISqlPlugin;

  /** Sistema de permissões. */
  readonly perms:    IPermissions;

  /** Indexer - para carregar módulos dinamicamente. */
  readonly indexer:  IIndexer;

  /** I18n - textos localizados. */
  readonly i18n:     II18n;

  /** Logger escopado para este comando. */
  readonly logger:   ILogger;

  /**
   * Acesso ao cooldown real do usuário (o mesmo usado pelo dispatcher para bloquear spam de
   * comandos/mídia).
   */
  readonly cooldowns: CommandCooldowns;
}

/** Consulta/limpeza do cooldown real do usuário (ver `CommandContext.cooldowns`). */
export interface CommandCooldowns {
  /** Lista os cooldowns ativos do usuário informado (padrão: quem chamou o comando). */
  list(userId?: string): Array<{ readonly kind: 'command' | 'media'; readonly remainingMs: number }>;
  /** Remove todos os cooldowns/avisos ativos do usuário informado. */
  clear(userId: string): void;
}

export type CommandHandler = (ctx: CommandContext) => Promise<void>;

export interface CommandModule {
  readonly handler: CommandHandler;
  readonly meta?:   CommandMeta;
}

export type GroupFeatureFlag =
  | 'antilink' | 'welcome' | 'farewell'
  | 'antispam' | 'muteall' | 'leveling';

export interface CommandMeta {
  readonly name:                 string;
  readonly aliases?:             readonly string[];
  readonly description:          string;
  readonly requiredLevel?:       PermissionLevel;
  readonly groupOnly?:           boolean;
  readonly privateOnly?:         boolean;
  readonly usage?:               string;
  readonly category?:            string;
  readonly requiredGroupFeature?: GroupFeatureFlag;
}
