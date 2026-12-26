// Serviço de rate limiting por IP com progressão de estágios baseada em contagem de tentativas
// dentro da janela - sem depender de `lockedUntil` para ativar as páginas de piada/bloqueio.

/** Estágios visíveis ao cliente - determinam qual página/redirect servir. */
export type LockStage = 'ok' | 'blocked' | 'hacked' | 'prank';

export interface RateLimitState {
  readonly attempts:    number;
  readonly remaining:   number;
  readonly lockedUntil: number | null;
  readonly allowed:     boolean;
  readonly stage:       LockStage;
}

interface Entry {
  attempts:    number;
  firstAt:     number;
  lockedUntil: number | null;
}

/** Thresholds que definem a progressão de estágios. */
export interface RateLimitThresholds {
  /** Tentativas até bloquear (soft limit): acima disso → redireciona para /blocked. */
  readonly softLimit:   number;
  /** Tentativas até ativar a página /hacked: deve ser > softLimit. */
  readonly hackedLimit: number;
  /** Tentativas até redirecionar para prankUrl: deve ser > hackedLimit. */
  readonly prankLimit:  number;
}

export class RateLimitService {
  readonly #windowMs:   number;
  readonly #lockMs:     number;
  readonly #thresholds: RateLimitThresholds;
  readonly #entries     = new Map<string, Entry>();

  constructor(
    windowMs:   number,
    softLimit:  number,
    lockMs:     number,
    hackedLimit = softLimit + Math.ceil(softLimit / 2),
    prankLimit  = softLimit * 2,
  ) {
    this.#windowMs   = windowMs;
    this.#lockMs     = lockMs;
    this.#thresholds = { softLimit, hackedLimit, prankLimit };
  }

  /** Consulta o estado atual do IP sem incrementar contadores. */
  check(key: string): RateLimitState {
    const now = Date.now();
    const e   = this.#entries.get(key);

    if (e == null) return this.#state(0, null);

    // Janela expirada e sem lockout ativo → limpar
    if (now - e.firstAt > this.#windowMs && e.lockedUntil == null) {
      this.#entries.delete(key);
      return this.#state(0, null);
    }

    // Lockout expirou → limpar (mas tentativas já acumuladas no histórico
    // já cumpriram seu papel; IP começa "limpo" só após janela completa)
    if (e.lockedUntil != null && e.lockedUntil <= now) {
      this.#entries.delete(key);
      return this.#state(0, null);
    }

    return this.#state(e.attempts, e.lockedUntil);
  }

  /** Registra uma tentativa falha e retorna o novo estado. */
  fail(key: string): RateLimitState {
    const now  = Date.now();
    const prev = this.#entries.get(key);

    const entry: Entry = (prev != null && (now - prev.firstAt <= this.#windowMs))
      ? prev
      : { attempts: 0, firstAt: now, lockedUntil: null };

    entry.attempts += 1;

    // Lockout interno: inicia ao atingir o soft limit para reduzir
    // frequência de requisições ao servidor (back-pressure) mas NÃO
    // impede acumulação de tentativas para escalada de estágio.
    if (entry.attempts >= this.#thresholds.softLimit && entry.lockedUntil == null) {
      entry.lockedUntil = now + this.#lockMs;
    }

    this.#entries.set(key, entry);
    return this.#state(entry.attempts, entry.lockedUntil);
  }

  /** Remove o IP do rastreamento (login bem-sucedido). */
  success(key: string): void {
    this.#entries.delete(key);
  }

  // Gerenciamento de IPs

  /** Retorna snapshot somente-leitura de todos os IPs rastreados. */
  listEntries(): ReadonlyMap<string, Readonly<Entry>> {
    return this.#entries;
  }

  /** Desbloqueia um IP específico ou todos os IPs. */
  unblock(key: 'all' | string): void {
    if (key === 'all') {
      this.#entries.clear();
    } else {
      this.#entries.delete(key);
    }
  }

  /** Remove entradas com chaves inválidas - limpeza de lixo. */
  pruneInvalid(): number {
    let removed = 0;
    for (const k of this.#entries.keys()) {
      if (!k.includes('.') && !k.includes(':')) {
        this.#entries.delete(k);
        removed++;
      }
    }
    return removed;
  }

  // Acesso aos thresholds (para uso externo - ex: login handler)

  /** Retorna os thresholds configurados (somente-leitura). */
  get thresholds(): Readonly<RateLimitThresholds> {
    return this.#thresholds;
  }

  // Internos

  /** Calcula o estágio e monta o objeto de estado a partir do número de tentativas. */
  #state(attempts: number, lockedUntil: number | null): RateLimitState {
    const { softLimit, hackedLimit, prankLimit } = this.#thresholds;

    let stage: LockStage;
    if (attempts >= prankLimit) {
      stage = 'prank';
    } else if (attempts >= hackedLimit) {
      stage = 'hacked';
    } else if (attempts >= softLimit) {
      stage = 'blocked';
    } else {
      stage = 'ok';
    }

    return {
      attempts,
      remaining:   Math.max(0, softLimit - attempts),
      lockedUntil: lockedUntil ?? null,
      allowed:     stage === 'ok',
      stage,
    };
  }
}
