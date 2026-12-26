// Conta palavras, caracteres, linhas e ocorrências em um texto.
//
// Uso ultra-simples:
//   Responda msg + !contar           → conta palavras/chars da mensagem
//   !contar <texto>                  → mesmo acima
//   !contar "café" no texto          → conta quantas vezes "café" aparece
//   !contar vogais                   → conta vogais do texto citado
//   !contar letras                   → frequência de cada letra
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText } from '../../../utils/smart-input.js';

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;
  const sub = ctx.argl[0]?.toLowerCase() ?? '';

  // Modos especiais
  const isVogais  = sub === 'vogais';
  const isLetras  = sub === 'letras' || sub === 'frequencia' || sub === 'frequência';
  const isLinhas  = sub === 'linhas' || sub === 'lines';

  const skipArgs = (isVogais || isLetras || isLinhas) ? 1 : 0;

  const { text, origin } = extractText(ctx, skipArgs);

  if (text === "") {
    await session.reply(message, i18n.t('command.contar.usage'));
    return;
  }

  const originNote = origin !== 'args' ? ' _(mensagem citada)_' : '';

  if (isVogais) {
    const vogais = (text.match(/[aeiouáéíóúâêîôûãõàüAEIOUÁÉÍÓÚÂÊÎÔÛÃÕÀÜ]/g) ?? []).length;
    const consoantes = (text.match(/[bcdfghjklmnpqrstvwxyzBCDFGHJKLMNPQRSTVWXYZ]/g) ?? []).length;
    await session.reply(message, i18n.t('command.contar.vowels', {
      origin_note: originNote, vogais, consoantes, total: vogais + consoantes,
    }));
    return;
  }

  if (isLetras) {
    const freq: Record<string, number> = {};
    for (const c of text.toLowerCase()) {
      if (/[a-záéíóúâêîôûãõçü]/.test(c)) {
        freq[c] = (freq[c] ?? 0) + 1;
      }
    }
    const sorted = Object.entries(freq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([k, v]) => `*${k}*: ${v}`)
      .join(' | ');
    await session.reply(message, i18n.t('command.contar.letters', { origin_note: originNote, list: sorted }));
    return;
  }

  if (isLinhas) {
    const lines  = text.split('\n');
    const filled = lines.filter((l) => l.trim().length > 0).length;
    const empty  = lines.length - filled;
    await session.reply(message, i18n.t('command.contar.lines', {
      origin_note: originNote, total: lines.length, filled, empty,
    }));
    return;
  }

  // Padrão: palavras + chars
  const words   = text.trim().split(/\s+/).filter(Boolean).length;
  const chars   = text.length;
  const noSpace = text.replace(/\s/g, '').length;
  const lines   = text.split('\n').length;
  const sents   = (text.match(/[.!?]+/g) ?? []).length;
  const emojis  = (text.match(/\p{Emoji_Presentation}/gu) ?? []).length;

  const lines2 = [
    i18n.t('command.contar.header', { origin_note: originNote }),
    ``,
    i18n.t('command.contar.words_line', { words }),
    i18n.t('command.contar.chars_line', { chars, no_space: noSpace }),
    lines > 1 ? i18n.t('command.contar.lines_line', { lines }) : '',
    sents > 0 ? i18n.t('command.contar.sents_line', { sents }) : '',
    emojis > 0 ? i18n.t('command.contar.emojis_line', { emojis }) : '',
  ].filter(Boolean).join('\n');

  await session.reply(message, lines2);
}

export const meta = {
  name:        'Contar',
  aliases:     ['contar','contador','count','wordcount','wc','chars','palavras'],
  description: 'Conta palavras, chars, linhas. Responda qualquer msg com !contar!',
  usage:       '!contar [texto] | !contar vogais | !contar linhas | !contar letras',
  requiredLevel: 'user' as const,
  category:    'utility',
} as const;

export default { handler, meta } satisfies CommandModule;
