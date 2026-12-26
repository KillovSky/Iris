// Tipos compartilhados do plugin de IA (`iris/ai`).

export interface ChatMessage {
  readonly role:    'system' | 'user' | 'assistant';
  readonly content: string;
  /** Imagens já reduzidas e em JPEG (só são enviadas a provedores com visão). */
  readonly images?: readonly Buffer[];
}

export interface TextRequest {
  readonly messages:    readonly ChatMessage[];
  readonly temperature: number;
  readonly maxTokens:   number;
}

export interface TextProvider {
  readonly id:     string;
  /** `true` se o modelo aceita imagens na pergunta. */
  readonly vision: boolean;
  chat(request: TextRequest): Promise<string>;
}

export interface ImageRequest {
  readonly prompt:    string;
  readonly negative:  string;
  readonly width:     number;
  readonly height:    number;
  readonly steps:     number;
  readonly guidance:  number;
  readonly seed?:     number;
}

export interface ImageProvider {
  readonly id: string;
  /** `true` para servidores na própria máquina ou rede local (o prompt não sai de casa). */
  readonly local: boolean;
  generate(request: ImageRequest): Promise<Buffer>;
}

/** Configuração de um provedor, como aparece em `plugins["iris/ai"]`. */
export interface ProviderSettings {
  readonly enabled?:  boolean;
  readonly apiKey?:   string;
  readonly baseUrl?:  string;
  readonly model?:    string;
  readonly timeoutMs?: number;
  readonly vision?:   boolean;
  readonly [extra: string]: unknown;
}

export type Env = Readonly<Record<string, string | undefined>>;

/** Falha de um provedor; `retryable` indica se vale tentar de novo ou passar para o próximo. */
export class ProviderError extends Error {
  constructor(message: string, readonly retryable = false, readonly status?: number) {
    super(message);
    this.name = 'ProviderError';
  }
}
