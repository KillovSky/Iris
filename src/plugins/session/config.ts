// Opções do socket do Baileys 7.x usadas pela Íris.

import type { SocketConfig } from 'baileys';

/** Configuração padrão do socket. */
export function getBaileysSocketConfig(): Partial<SocketConfig> {
  return {
    // Timing & Reconnection

    // Tempo de espera para connectionUpdate
    connectTimeoutMs: 60_000,

    // Intervalo de keep-alive (heartbeat)
    keepAliveIntervalMs: 30_000,

    // Timeout padrão para queries
    defaultQueryTimeoutMs: 30_000,

    // Delay de retry (será exponencial: 100ms, 200ms, 400ms...)
    retryRequestDelayMs: 100,

    // QR Code

    // Tempo máximo para ler QR code
    qrTimeout: 120_000,

    // Features & Behavior

    // Gerar previsualizações de links
    generateHighQualityLinkPreview: true,

    // Emitir eventos de suas próprias mensagens
    emitOwnEvents: true,

    // Sincronizar histórico completo na conexão
    fireInitQueries: true,

    // NÃO marcar como online quando conecta (evita spam de presença)
    markOnlineOnConnect: false,

    // Sincronizar histórico de mensagens pelo time frame
    syncFullHistory: true,

  };
}

/** Configuração para modo debug (verbose logging). */
export function getBaileysSocketConfigDebug(): Partial<SocketConfig> {
  return {
    ...getBaileysSocketConfig(),
    // Debug habilitado (mas logado internamente, não em stdout)
  };
}

/** Configuração para modo escalado (múltiplas instâncias). */
export function getBaileysSocketConfigScaled(): Partial<SocketConfig> {
  return {
    ...getBaileysSocketConfig(),
    keepAliveIntervalMs: 60_000, // Menos frequent
    connectTimeoutMs: 90_000,     // Mais tolerante
  };
}

/** Validação de configuração Baileys. */
export function validateBaileysConfig(config: Partial<SocketConfig>): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (config.connectTimeoutMs !== undefined) {
    if (config.connectTimeoutMs < 10_000 || config.connectTimeoutMs > 120_000) {
      errors.push('connectTimeoutMs deve estar entre 10s e 120s');
    }
  }

  if (config.keepAliveIntervalMs !== undefined) {
    if (config.keepAliveIntervalMs < 10_000 || config.keepAliveIntervalMs > 120_000) {
      errors.push('keepAliveIntervalMs deve estar entre 10s e 120s');
    }
  }

  if (config.retryRequestDelayMs !== undefined) {
    if (config.retryRequestDelayMs < 50 || config.retryRequestDelayMs > 5_000) {
      errors.push('retryRequestDelayMs deve estar entre 50ms e 5s');
    }
  }

  if (config.qrTimeout !== undefined && config.qrTimeout < 30_000) {
    errors.push('qrTimeout deve ser pelo menos 30s');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
