// Comandos de sistema e diagnóstico.
import type { CommandRegistry } from './types.js';

export const SYSTEM_COMMANDS: CommandRegistry = {
  Default: {
    place:    './default/index.js',
    alias:    ['default'],
    category: 'system',
  },

  Ping: {
    place:    './ping/index.js',
    alias:    ['ping', 'latency', 'pong', 'latencia', 'status', 'info', 'sistema', 'bot', 'botinfo', 'health', 'diagnostico', 'sysinfo', 'uptime', 'saude'],
    category: 'utility',
  },
} as const;
