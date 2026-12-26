// Suporte ao `!modosimples` (acessibilidade) - usuários que preferem respostas mais diretas, sem
// "enfeite" visual.

// Faixa de emojis mais comuns usados pela Íris nas respostas (não é uma
// cobertura 100% de todo emoji Unicode, mas cobre o que a Íris usa).
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu;

export function simplifyText(text: string): string {
  return text
    // remove emoji decorativos
    .replace(EMOJI_RE, '')
    // *negrito* / _itálico* → texto puro (mantém o conteúdo, tira a marcação)
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    // linhas de nota entre parênteses tipo "_(mensagem citada)_" já caem na regra acima
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
