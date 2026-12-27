// Arte ASCII de texto com estilo de bloco.
//
// Uso:
//   !figlet Olá mundo   → gera arte ASCII do texto
//   !figlet --help      → ajuda
import type { CommandModule, CommandContext } from '../contracts.js';

// Mapa de caracteres → arte ASCII 5×7 (minimalista, sem deps)
const CHARS: Record<string, string[]> = {
  A: ['▄█▄','█ █','███','█ █','█ █'],
  B: ['██▄','█ █','██▄','█ █','██▄'],
  C: ['▄██','█  ','█  ','█  ','▄██'],
  D: ['██▄','█ █','█ █','█ █','██▄'],
  E: ['███','█  ','██▄','█  ','███'],
  F: ['███','█  ','██▄','█  ','█  '],
  G: ['▄██','█  ','█▄█','█ █','▄██'],
  H: ['█ █','█ █','███','█ █','█ █'],
  I: ['███',' █ ',' █ ',' █ ','███'],
  J: ['███','  █','  █','█ █','▄█▄'],
  K: ['█ █','█▄▀','██ ','█▄▀','█ █'],
  L: ['█  ','█  ','█  ','█  ','███'],
  M: ['█ █','███','█▄█','█ █','█ █'],
  N: ['█ █','██▄','█▄█','█ ▀','█ █'],
  O: ['▄█▄','█ █','█ █','█ █','▄█▄'],
  P: ['██▄','█ █','██▄','█  ','█  '],
  Q: ['▄█▄','█ █','█ █','█▄█','  ▀'],
  R: ['██▄','█ █','██▄','█▄ ','█ █'],
  S: ['▄██','█  ','▄█▄','  █','██▄'],
  T: ['███',' █ ',' █ ',' █ ',' █ '],
  U: ['█ █','█ █','█ █','█ █','▄█▄'],
  V: ['█ █','█ █','█ █','▄█▄',' █ '],
  W: ['█ █','█ █','█▄█','███','█ █'],
  X: ['█ █','▄█▄',' █ ','▄█▄','█ █'],
  Y: ['█ █','▄█▄',' █ ',' █ ',' █ '],
  Z: ['███','  █',' █ ','█  ','███'],
  '0': ['▄█▄','█▄█','█▄█','█▀█','▄█▄'],
  '1': [' █ ','▄█ ',' █ ',' █ ','███'],
  '2': ['▄█▄','  █','▄█▄','█  ','███'],
  '3': ['███','  █','▄█▄','  █','███'],
  '4': ['█ █','█ █','███','  █','  █'],
  '5': ['███','█  ','██▄','  █','██▄'],
  '6': ['▄█▄','█  ','██▄','█ █','▄█▄'],
  '7': ['███','  █',' █ ',' █ ',' █ '],
  '8': ['▄█▄','█ █','▄█▄','█ █','▄█▄'],
  '9': ['▄█▄','█ █','▄██','  █','▄█▄'],
  '!': [' █ ',' █ ',' █ ','   ',' █ '],
  '?': ['▄█▄','  █',' █ ','   ',' █ '],
  '.': ['   ','   ','   ','   ',' █ '],
  ' ': ['   ','   ','   ','   ','   '],
};

function renderAscii(text: string): string {
  const upper = text.toUpperCase().slice(0, 18); // limite razoável
  const lines: string[] = ['','','','',''];

  for (const ch of upper) {
    const glyph = CHARS[ch] ?? CHARS[' ']!;
    for (let i = 0; i < 5; i++) {
      lines[i] = `${lines[i] ?? ''}${glyph[i] ?? '   '} `;
    }
  }

  return lines.join('\n');
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, argl, i18n } = ctx;

  if (argl.length === 0 || argl.includes('--help')) {
    await session.reply(message, i18n.t('command.figlet.usage'));
    return;
  }

  const text = argl.join(' ').trim();
  if (text === "") {
    await session.reply(message, i18n.t('command.figlet.no_text'));
    return;
  }

  const art = renderAscii(text);
  await session.reply(message, i18n.t('command.figlet.result', { art }));
}

export const meta = {
  name:        'Figlet',
  aliases:     ['figlet', 'ascii', 'artetexto', 'asciifont'],
  description: 'Converte texto em arte ASCII de bloco.',
  usage:       '!figlet <texto>',
  requiredLevel: 'user' as const,
  category:    'fun',
} as const;

export default { handler, meta } satisfies CommandModule;
