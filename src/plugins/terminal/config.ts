// Configuração tipada do plugin terminal.

import { parseConfig } from '../../utils/config.js';

export interface TerminalPluginConfig {
  enabled?:          boolean;
  host?:             string;
  httpsPort?:        number;
  httpPort?:         number;
  tlsKeyPath?:       string | undefined;
  tlsCertPath?:      string | undefined;
  tlsCiphers?:       string | undefined;
  forceHttps?:       boolean;
  operatorUser?:     string;
  operatorPass?:     string;
  /** Chave HMAC para assinar sessões. */
  signingKey?:       string;
  grantTtlMs?:       number;
  rateWindowMs?:     number;
  maxAttempts?:      number;
  lockMs?:           number;
  /** Tentativas até redirecionar para /hacked (deve ser > maxAttempts e < prankAttempts). */
  hackedAttempts?:   number;
  /** Tentativas até redirecionar para prankUrl (deve ser > hackedAttempts). */
  prankAttempts?:    number;
  /** URL de redirect para IPs que excedem prankAttempts. */
  prankUrl?:         string;
  commandTimeoutMs?: number;
  maxOutputBytes?:   number;
  legacyCompat?:     boolean;
  /** Confiar no header X-Forwarded-For de proxies reversos (Nginx, Render, Railway, etc.). */
  trustProxy?:       boolean;
  /** Desabilitar vinculação de sessão ao IP do cliente. */
  disableIpBinding?: boolean;
  /** Caminho absoluto ou relativo ao config.json da Íris para persistência via painel. */
  irisConfigPath?:   string;
}

/** Suite de ciphers TLS modernos */
const MODERN_TLS_CIPHERS = [
  'ECDHE-ECDSA-AES256-GCM-SHA384',
  'ECDHE-RSA-AES256-GCM-SHA384',
  'ECDHE-ECDSA-CHACHA20-POLY1305',
  'ECDHE-RSA-CHACHA20-POLY1305',
  'ECDHE-ECDSA-AES128-GCM-SHA256',
  'ECDHE-RSA-AES128-GCM-SHA256',
].join(':');

/**
 * Configuração padrão para o plugin de terminal, pode sobrepor a config.json em aspectos como
 * User-Pass.
 */
export const TERMINAL_DEFAULTS: Required<TerminalPluginConfig> = {
  enabled:          true,
  host:             '0.0.0.0',
  httpsPort:        3443,
  httpPort:         3000,
  tlsKeyPath:       'server.key',
  tlsCertPath:      'server.crt',
  tlsCiphers:       MODERN_TLS_CIPHERS,
  forceHttps:       false,
  operatorUser:     '',
  operatorPass:     '',
  signingKey:       '',
  grantTtlMs:       60 * 60 * 1000,
  rateWindowMs:     60 * 1000,
  maxAttempts:      6,
  lockMs:           10 * 60 * 1000,
  hackedAttempts:   10,
  prankAttempts:    15,
  prankUrl:         'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  commandTimeoutMs: 30_000,
  maxOutputBytes:   512_000,
  legacyCompat:     true,
  trustProxy:       true,
  disableIpBinding: false,
  irisConfigPath:   'databases/config.json',
};

export function parseTerminalConfig(raw: Readonly<Record<string, unknown>>): Required<TerminalPluginConfig> {
  const { config } = parseConfig(raw, TERMINAL_DEFAULTS);
  return config;
}