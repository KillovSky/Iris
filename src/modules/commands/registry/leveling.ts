// Sistema de níveis/XP.
import type { CommandRegistry } from './types.js';

export const LEVELING_COMMANDS: CommandRegistry = {
  Rank: {
    place:    './rank/index.js',
    alias:    ['rank', 'ranking', 'score', 'placar', 'lvl', 'xp'],
    category: 'leveling',
  },
  Conquistas: {
    place:    './conquistas/index.js',
    alias:    ['conquistas', 'achievements', 'medalhas'],
    category: 'leveling',
  },
} as const;
