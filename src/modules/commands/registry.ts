// Registro TypeScript de comandos da Íris - ponto único de agregação.

import type { CommandRegistry, CommandRegistryEntry } from './registry/types.js';
import { formatLogLine } from '../../core/boot.js';
import { SYSTEM_COMMANDS }     from './registry/system.js';
import { LEVELING_COMMANDS }   from './registry/leveling.js';
import { MODERATION_COMMANDS } from './registry/moderation.js';
import { ECONOMY_COMMANDS }    from './registry/economy.js';
import { GAMES_COMMANDS }      from './registry/games.js';
import { MEDIA_COMMANDS }      from './registry/media.js';
import { UTILITY_COMMANDS }    from './registry/utility.js';
import { SOCIAL_COMMANDS }     from './registry/social.js';
import { OWNER_COMMANDS }      from './registry/owner.js';

export type { CommandRegistry, CommandRegistryEntry };

export const COMMAND_REGISTRY: CommandRegistry = {
  ...SYSTEM_COMMANDS,
  ...LEVELING_COMMANDS,
  ...MODERATION_COMMANDS,
  ...ECONOMY_COMMANDS,
  ...GAMES_COMMANDS,
  ...MEDIA_COMMANDS,
  ...UTILITY_COMMANDS,
  ...SOCIAL_COMMANDS,
  ...OWNER_COMMANDS,
} as const;

/** Índice invertido alias → nome canônico, construído uma única vez (lazy). */
let _aliasIndex: ReadonlyMap<string, string> | null = null;

function buildAliasIndex(): ReadonlyMap<string, string> {
  const index = new Map<string, string>();
  const collisions: string[] = [];

  for (const [name, entry] of Object.entries(COMMAND_REGISTRY)) {
    for (const alias of entry.alias) {
      const key = alias.toLowerCase();
      const prevOwner = index.get(key);
      if (prevOwner !== undefined && prevOwner !== name) {
        collisions.push(`"${key}" reivindicado por "${prevOwner}" e "${name}"`);
      }
      index.set(key, name);
    }
  }

  if (collisions.length > 0) {
    // console.error é intencional: pode rodar antes de o logger existir.
    console.error(
      formatLogLine('error', 'command-registry',
        'Colisão de alias detectada — corrija o arquivo de categoria correspondente em modules/commands/registry/.',
        { colisoes: collisions },
      ),
    );
  }

  return index;
}

/** Resolve um alias para o nome canônico do comando. */
export function resolveAlias(alias: string): string | null {
  _aliasIndex ??= buildAliasIndex();
  return _aliasIndex.get(alias.toLowerCase()) ?? null;
}

export function getAllAliases(): string[] {
  return Object.values(COMMAND_REGISTRY).flatMap((e) => [...e.alias]);
}

export function getByCategory(): Readonly<Record<string, CommandRegistryEntry[]>> {
  const out: Record<string, CommandRegistryEntry[]> = {};
  for (const e of Object.values(COMMAND_REGISTRY)) {
    (out[e.category ?? 'misc'] ??= []).push(e);
  }
  return out;
}

export function countByCategory(): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const e of Object.values(COMMAND_REGISTRY)) {
    out[e.category ?? 'misc'] = (out[e.category ?? 'misc'] ?? 0) + 1;
  }
  return out;
}
