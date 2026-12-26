import { randomUUID, timingSafeEqual, createHmac } from 'node:crypto';
import type { TerminalCapability, TerminalSession } from '../contracts.js';

interface AuthConfig {
  readonly username:        string;
  readonly password:        string;
  readonly grantTtlMs:      number;
  /** Chave secreta para assinar sessões - impede forjamento mesmo com cookie roubado. */
  readonly signingKey?:     string;
  /** Quando true (ou quando signingKey ausente), não verifica IP de origem. */
  readonly disableIpBinding?: boolean;
}

export class AuthService {
  readonly #cfg: AuthConfig;

  constructor(cfg: AuthConfig) {
    this.#cfg = cfg;
  }

  verifyOperator(username: string, password: string): boolean {
    return this.#safeEq(username, this.#cfg.username) && this.#safeEq(password, this.#cfg.password);
  }

  /** Emite sessão, opcionalmente vinculada ao IP do requisitante. */
  issueSession(subject: string, capabilities: readonly TerminalCapability[], boundIp = 'unbound'): TerminalSession {
    const sessionId = randomUUID();
    const expiresAt = Date.now() + this.#cfg.grantTtlMs;
    // IMPORTANTE: resolvedIp é calculado ANTES do HMAC, e o HMAC assina
    // resolvedIp (o valor que efetivamente fica armazenado em session.boundIp).
    // Assinar o `boundIp` bruto e guardar `resolvedIp` fazia com que
    // verifySession() recalculasse o HMAC sobre um IP diferente do que foi
    // assinado - a verificação falhava sempre, mesmo com sessão recém-emitida
    // e credenciais corretas ("fica pedindo login eternamente").
    const resolvedIp = (this.#cfg.disableIpBinding === true || this.#cfg.signingKey == null) ? 'unbound' : boundIp;
    // Sem signingKey → HMAC vazio (modo de desenvolvimento/teste)
    const hmac = this.#cfg.signingKey != null ? this.#sign(sessionId, resolvedIp, expiresAt) : '';
    return { sessionId, subject, capabilities, expiresAt, boundIp: resolvedIp, hmac };
  }

  /** Valida sessão verificando: expiração + IP atual + HMAC. */
  verifySession(session: TerminalSession | null | undefined, currentIp = 'unbound'): boolean {
    if (session == null) return false;
    if (session.expiresAt <= Date.now()) return false;
    // Sem signingKey → modo permissivo (sem HMAC, sem IP binding)
    if (this.#cfg.signingKey == null) return true;
    // 'unbound' é usado quando disableIpBinding=true - qualquer IP é aceito.
    // Antes: `this.#cfg.disableIpBinding == null` - sempre falso, pois o
    // campo vem com default `false` do parser de config (nunca é de fato
    // null/undefined em runtime), então esta checagem de IP nunca rodava,
    // mesmo com disableIpBinding=false (binding deveria estar ATIVO).
    if (this.#cfg.disableIpBinding !== true && session.boundIp !== 'unbound' && session.boundIp !== currentIp) return false;
    const expected = this.#sign(session.sessionId, session.boundIp, session.expiresAt);
    return this.#safeEq(session.hmac, expected);
  }

  #sign(sessionId: string, ip: string, expiresAt: number): string {
    return createHmac('sha256', this.#cfg.signingKey!)
      .update(`${sessionId}:${ip}:${expiresAt}`)
      .digest('hex');
  }

  #safeEq(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  }
}