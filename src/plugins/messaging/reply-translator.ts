// Traduz as respostas da Íris pra um usuário específico que pediu isso via `!idioma`.
import type { ISession, IncomingMessage } from '../session/contracts.js';
import { fetchTranslate } from '../../modules/commands/tradutor/index.js';
import { translateThrottle } from '../../utils/translate-throttle.js';

/** Traduz o texto para o idioma alvo. Falhas são silenciosas para não quebrar a resposta. */
async function translateOrPassthrough(text: string, targetLang: string): Promise<string> {
  if (text.trim() === '') return text;
  if (!translateThrottle.tryReserve()) return text;
  try {
    const { translated } = await fetchTranslate(text, targetLang);
    return translated.trim() !== '' ? translated : text;
  } catch {
    return text;
  }
}

/**
 * Decora `session` para que `reply`/`replyWithMentions` traduzam o texto pro `targetLang` antes de
 * enviar.
 */
export function wrapSessionForReplyTranslation(session: ISession, targetLang: string): ISession {
  return new Proxy(session, {
    get(target, prop, _receiver) {
      if (prop === 'reply') {
        return async (message: IncomingMessage, text: string) =>
          target.reply(message, await translateOrPassthrough(text, targetLang));
      }
      if (prop === 'replyWithMentions') {
        return async (message: IncomingMessage, text: string, mentions: string[]) =>
          target.replyWithMentions(message, await translateOrPassthrough(text, targetLang), mentions);
      }
      // Qualquer outro membro (métodos ou propriedades readonly como
      // `state`/`botId`/`botName`) é repassado pro objeto real. `.bind(target)`
      // preserva o `this` correto - necessário porque a implementação real
      // de `ISession` usa campos privados de classe (`#adapter` etc.), que
      // quebram se o método for chamado com um `this` diferente do objeto
      // onde foram definidos.
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value === 'function') {
        const fn = value as (...args: unknown[]) => unknown;
        return fn.bind(target);
      }
      return value;
    },
  });
}
