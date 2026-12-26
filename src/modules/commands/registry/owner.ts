// Comandos restritos ao dono do bot (não expostos no !menu público).
import type { CommandRegistry } from './types.js';

export const OWNER_COMMANDS: CommandRegistry = {
  Cheats: {
    place:    './cheats/index.js',
    alias:    ['cheat', 'cheats', 'hack', 'godmode', 'setxp', 'setlevel', 'give'],
    category: 'owner',
  },
} as const;
