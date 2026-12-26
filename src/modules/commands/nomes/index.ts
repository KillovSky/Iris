// `!nomes` - gerador de nomes.
//
// Uso:
//   !nomes bebe [menino|menina]
//   !nomes pet [cachorro|gato]
//   !nomes empresa
//   !nomes rpg [guerreiro|mago|elfo]
//   !nomes            → menu de categorias
import type { CommandContext } from '../contracts.js';
import { pickRandom }          from '../../../utils/dialogue.js';

const BABY_BOY  = ['Arthur', 'Miguel', 'Heitor', 'Davi', 'Bernardo', 'Théo', 'Gabriel', 'Lorenzo', 'Noah', 'Rafael', 'Samuel', 'Enzo'];
const BABY_GIRL = ['Alice', 'Helena', 'Laura', 'Maria Alice', 'Sophia', 'Manuela', 'Isabella', 'Liz', 'Cecília', 'Valentina', 'Lívia', 'Julia'];

const PET_DOG = ['Thor', 'Bidu', 'Amora', 'Rex', 'Mel', 'Pipoca', 'Bob', 'Nina', 'Zeus', 'Luna', 'Toddynho', 'Simba'];
const PET_CAT = ['Mingau', 'Frajola', 'Whiskers', 'Salém', 'Felix', 'Tom', 'Nala', 'Miau', 'Garfield', 'Chico', 'Cleo', 'Neko'];

const COMPANY_PREFIX = ['Nexus', 'Vértice', 'Aurora', 'Prisma', 'Zenith', 'Cronos', 'Ômega', 'Boreal', 'Elevate', 'Cardinal'];
const COMPANY_SUFFIX = ['Tech', 'Soluções', 'Group', 'Labs', 'Studio', 'Comércio', 'Sistemas', 'Corp', 'Digital', 'Indústrias'];

const RPG_WARRIOR = ['Gorak, o Implacável', 'Thalindor Punho de Ferro', 'Bruk da Montanha', 'Vaeril Lâmina Cinza', 'Draven do Norte'];
const RPG_MAGE    = ['Zeviel, o Arcano', 'Ysolde das Sombras', 'Mordekai Chama Eterna', 'Sariel Véu de Prata', 'Kaelen Runa-Viva'];
const RPG_ELF     = ['Elanor Folha-de-Lua', 'Sylvaris Vento-Norte', 'Aerindel Canto-Élfico', 'Faelivrin Estrela-Cadente', 'Nimloth Orvalho'];

function name(list: string[]): string {
  return pickRandom(list) ?? list[0] ?? '???';
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, argl, session, i18n } = ctx;

  const category = argl[0] ?? '';
  const sub      = argl[1] ?? '';

  const results: string[] = [];

  switch (category) {
    case 'bebe': case 'bebê': case 'baby': {
      const pool = sub === 'menino' || sub === 'boy' ? BABY_BOY
        : sub === 'menina' || sub === 'girl' ? BABY_GIRL
        : [...BABY_BOY, ...BABY_GIRL];
      for (let i = 0; i < 5; i++) results.push(name(pool));
      break;
    }
    case 'pet': case 'animal': {
      const pool = sub === 'gato' || sub === 'cat' ? PET_CAT
        : sub === 'cachorro' || sub === 'dog' ? PET_DOG
        : [...PET_DOG, ...PET_CAT];
      for (let i = 0; i < 5; i++) results.push(name(pool));
      break;
    }
    case 'empresa': case 'company': {
      for (let i = 0; i < 5; i++) results.push(`${name(COMPANY_PREFIX)} ${name(COMPANY_SUFFIX)}`);
      break;
    }
    case 'rpg': case 'personagem': case 'character': {
      const pool = sub === 'mago' || sub === 'mage' ? RPG_MAGE
        : sub === 'elfo' || sub === 'elf' ? RPG_ELF
        : sub === 'guerreiro' || sub === 'warrior' ? RPG_WARRIOR
        : [...RPG_WARRIOR, ...RPG_MAGE, ...RPG_ELF];
      for (let i = 0; i < 5; i++) results.push(name(pool));
      break;
    }
    default: {
      await session.reply(message, i18n.t('command.nomes.help'));
      return;
    }
  }

  // Remove duplicatas mantendo a ordem, sem re-sortear (5 tentativas é suficiente pro tamanho dos pools).
  const unique = [...new Set(results)];
  await session.reply(message, i18n.t('command.nomes.result', { list: unique.map((n) => `• ${n}`).join('\n') }));
}

export const meta = {
  name:          'nomes',
  aliases:       ['nomes', 'namegen', 'gerarnome'],
  description:   'Gera nomes: bebê, pet, empresa fictícia ou personagem de RPG.',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!nomes <bebe|pet|empresa|rpg> [subcategoria]',
  category:      'fun',
} as const;

export default { handler, meta };
export { handler };
