// Conversa multimodal: diálogo local, Cleverbot, SimSimi, IA (texto e imagem) e voz.
//
//   !chat <texto>              diálogo local (banco de diálogos da Íris)
//   !ia <texto>                conversa com a IA, com memória (também !gpt, !ai)
//   !ia <texto> + imagem       a IA descreve ou responde sobre a imagem enviada ou citada
//   !imagine <texto>           gera uma imagem (também !chat -imagine)
//     -size 512x768  -seed 42  -neg <o que evitar>  -via <provedor>  -sticker
//   !chat -gpt -imagine <txt>  a IA escreve o prompt e a imagem é gerada
//   !chat -cleverbot | -simsimi | -tts <txt>
//   !ia -status                mostra os provedores configurados
//   !ia -clear                 limpa a memória da conversa
//   !chat -lang <xx>           define o idioma da sessão
import type { CommandContext } from '../contracts.js';
import type { IMedia }         from '../../../plugins/media/index.js';
import type { IAi }            from '../../../plugins/ai/index.js';
import { getDialogue }         from '../../../utils/dialogue.js';
import { resolveMediaBuffer }  from '../../../utils/media-buffer.js';
import { buildSticker }        from '../../../utils/sticker-engine.js';
import { parseChatArgs, splitMessage, type ChatMode } from './parse.js';

interface CleverbotMod { default?: CleverbotFn; (text: string, history: string[]): Promise<string>; }
type CleverbotFn = (text: string, history: string[]) => Promise<string>;

interface SimsimiMod { default?: SimsimiFn; (text: string, lang: string): Promise<{ response?: string } | string>; }
type SimsimiFn = (text: string, lang: string) => Promise<{ response?: string } | string>;

interface GttsResult { error?: boolean; gtts?: { buffer: ArrayBuffer } }
interface GttsMod { default?: { create: GttsCreate }; create?: GttsCreate }
type GttsCreate = (lang: string, text: string, slow: boolean, speed: string) => Promise<GttsResult>;

interface DialogueMod { findResponse(text: string, locale: string): Promise<{ response?: string } | null> }

interface HistEntry { lines: string[]; at: number; }

const clevHistory = new Map<string, HistEntry>();
const userLocales = new Map<string, string>();
const HIST_TTL    = 30 * 60_000;

function getHist(uid: string): string[] {
  const e = clevHistory.get(uid);
  if (e == null) return [];
  if (Date.now() - e.at > HIST_TTL) { clevHistory.delete(uid); return []; }
  return e.lines;
}

function setHist(uid: string, lines: string[]): void {
  clevHistory.set(uid, { lines: lines.slice(-40), at: Date.now() });
}

async function tryCleverbot(text: string, uid: string): Promise<string | null> {
  try {
    const mod  = await import('cleverbot-free') as CleverbotMod;
    const cb   = mod.default ?? mod;
    const hist = getHist(uid);
    const resp = String(await cb(text, hist)).trim();
    setHist(uid, [...hist, text, resp]);
    return resp.length > 0 ? resp : null;
  } catch { return null; }
}

async function trySimSimi(text: string, lang: string): Promise<string | null> {
  try {
    const mod = await import('chats-simsimi') as unknown as SimsimiMod;
    const ss  = mod.default ?? mod;
    const r   = await ss(text, lang);
    const out = typeof r === 'string' ? r : r.response ?? '';
    return out.trim().length > 0 ? out.trim() : null;
  } catch { return null; }
}

const IMAGE_PROMPT_TASK =
  'Escreva UM prompt de geração de imagem, em inglês, vívido e com no máximo 60 palavras, sobre a ideia do usuário. '
  + 'Responda somente com o prompt, sem aspas nem explicações.';

/** Reduz a imagem para o tamanho que os modelos de visão aceitam bem (JPEG de até 1024 px). */
async function prepareImage(buffer: Buffer): Promise<Buffer | null> {
  try {
    const { default: sharp } = await import('sharp');
    return await sharp(buffer, { failOn: 'none' }).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer();
  } catch { return null; }
}

async function tryTTS(ctx: CommandContext, text: string, lang: string): Promise<Buffer | null> {
  try {
    const media   = ctx.indexer.serviceOrNull<IMedia>('iris/media');
    const gttsRaw = await import('@killovsky/gtts').catch(() => null) as unknown as GttsMod | null;
    const gtts    = gttsRaw?.default ?? gttsRaw;
    if (gtts?.create == null) return null;
    const res = await gtts.create(lang, text.slice(0, 500), false, '');
    if (res.error === true || res.gtts?.buffer === undefined) return null;
    const buf = Buffer.from(res.gtts.buffer);
    return media !== null ? (await media.process(buf, {})).buffer : buf;
  } catch { return null; }
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, sql, i18n, logger, indexer } = ctx;
  const chatId  = message.chat.id;
  const userId  = message.sender.id;
  const request = parseChatArgs(args, message.command ?? '');
  const ai      = indexer.serviceOrNull<IAi>('iris/ai');
  const t       = (key: string, vars: Record<string, string | number> = {}): string => i18n.t(`command.chat.${key}`, vars);

  if (request.lang != null) userLocales.set(userId, request.lang);
  const locale = userLocales.get(userId) ?? 'pt';

  if (request.help) { await session.reply(message, t('help')); return; }

  if (request.status) {
    const status = ai?.status();
    const show = (items: readonly { id: string; down: boolean }[] | undefined, on: boolean): string =>
      !on ? t('status_off') : items == null || items.length === 0 ? t('status_none') : items.map((p) => `${p.id}${p.down ? ' ⚠️' : ''}`).join(', ');
    await session.reply(message, t('status', { text: show(status?.text, status?.textEnabled === true), image: show(status?.image, status?.imageEnabled === true) }));
    return;
  }

  if (request.clear) {
    clevHistory.delete(userId);
    userLocales.delete(userId);
    ai?.clearHistory(userId);
    await session.reply(message, await getDialogue(sql, i18n, 'chat', 'cleared', 'command.chat.cleared'));
    return;
  }

  const mode = request.mode;
  const text = request.text !== '' ? request.text : (message.quotedMessage?.body?.trim() ?? '');

  // Pergunta sobre imagem: "!ia o que é isso?" com imagem anexa ou citada.
  let images: Buffer[] = [];
  if (mode === 'gpt') {
    const found = await resolveMediaBuffer(ctx, 'image', false).catch(() => null);
    const prepared = found != null ? await prepareImage(found.buffer) : null;
    if (prepared != null) images = [prepared];
  }

  if (text === '' && images.length === 0) {
    await session.reply(message, await getDialogue(sql, i18n, 'chat', 'no_text', 'command.chat.no_text'));
    return;
  }

  await session.sendPresence(chatId, 'composing');
  let waitSent = false;
  async function markWait(): Promise<void> { if (!waitSent) { waitSent = true; await session.reactWork(message, '🤔'); } }

  const unavailable = async (): Promise<void> => {
    await session.reactWork(message, '❌');
    await session.reply(message, await getDialogue(sql, i18n, 'chat', 'unavailable', 'command.chat.unavailable'));
  };

  /** Pergunta à IA; em falha, responde com o motivo e devolve `null`. */
  const ask = async (question: string, options: Parameters<IAi['ask']>[2] = {}): Promise<string | null> => {
    if (ai == null) { await unavailable(); return null; }
    const result = await ai.ask(userId, question, options);
    if (result.ok) return result.text;
    await session.reactWork(message, '❌');
    const seconds = String(Math.ceil((result.retryAfterMs ?? 0) / 1000));
    await session.reply(message, t(`ai_${result.reason}`, { seconds, max: 1500 }));
    if (result.reason === 'failed') logger.warn('chat: IA indisponível', { detail: result.detail });
    return null;
  };

  /** Gera a imagem e envia; em falha, responde com o motivo. */
  const imagine = async (prompt: string): Promise<boolean> => {
    if (ai == null) { await unavailable(); return false; }
    const result = await ai.imagine(userId, prompt, {
      ...(request.width != null ? { width: request.width, height: request.height } : {}),
      ...(request.seed != null ? { seed: request.seed } : {}),
      ...(request.negative != null ? { negative: request.negative } : {}),
      ...(request.via != null ? { via: request.via } : {}),
    });
    if (!result.ok) {
      await session.reactWork(message, '❌');
      const minutes = String(Math.max(1, Math.ceil((result.retryAfterMs ?? 0) / 60_000)));
      const seconds = String(Math.ceil((result.retryAfterMs ?? 0) / 1000));
      await session.reply(message, t(`img_${result.reason}`, { seconds, minutes, max: 1500 }));
      if (result.reason === 'failed') logger.warn('chat: geração de imagem falhou', { detail: result.detail });
      return false;
    }
    if (request.sticker) {
      const sticker = await buildSticker(result.buffer, { pack: 'Íris IA', author: ctx.sender.name !== '' ? ctx.sender.name : 'Íris', shape: 'full' });
      await session.sendMedia(chatId, sticker.buffer, { asSticker: true, quotedMessage: message });
    } else {
      await session.sendMedia(chatId, result.buffer, {
        caption: t('image_caption', { prompt: prompt.slice(0, 120), provider: result.provider }), quotedMessage: message,
      });
    }
    return true;
  };

  try {
    if (mode === 'local') {
      const dialogues = sql.dialogues as unknown as DialogueMod | null;
      const result = await dialogues?.findResponse(text, locale).catch(() => null);
      await session.reply(message, result?.response !== undefined && result.response.length > 0
        ? result.response
        : await getDialogue(sql, i18n, 'chat', 'no_response', 'command.chat.no_response'),
      );
      return;
    }

    if (mode === 'cleverbot') {
      await markWait();
      const r = await tryCleverbot(text, userId);
      await session.reply(message, r ?? await getDialogue(sql, i18n, 'chat', 'unavailable', 'command.chat.unavailable'));
      await session.reactWork(message, r != null ? '✅' : '❌');
      return;
    }

    if (mode === 'simsimi') {
      await markWait();
      const r = await trySimSimi(text, locale);
      await session.reply(message, r ?? await getDialogue(sql, i18n, 'chat', 'unavailable', 'command.chat.unavailable'));
      await session.reactWork(message, r != null ? '✅' : '❌');
      return;
    }

    if (mode === 'gpt') {
      await markWait();
      const answer = await ask(text, { images });
      if (answer == null) return;
      for (const part of splitMessage(answer)) await session.reply(message, part);
      await session.reactWork(message, '✅');
      return;
    }

    if (mode === 'gpt+imagine') {
      await markWait();
      const prompt = await ask(text, { remember: false, system: IMAGE_PROMPT_TASK });
      if (prompt == null) return;
      await session.reply(message, t('description', { text: prompt }));
      await session.reactWork(message, (await imagine(prompt)) ? '✅' : '❌');
      return;
    }

    if (mode === 'imagine') {
      await markWait();
      await session.reactWork(message, (await imagine(text)) ? '✅' : '❌');
      return;
    }

    // mode === 'tts'
    await markWait();
    const buf = await tryTTS(ctx, text, locale);
    if (buf != null) {
      await session.sendMedia(chatId, buf, { mimetype: 'audio/mpeg', ptt: true, quotedMessage: message });
      await session.reactWork(message, '✅');
    } else {
      await unavailable();
    }
  } catch (err) {
    logger.error('chat error', { err: String(err), mode: mode satisfies ChatMode });
    await session.reactWork(message, '❌');
    await session.reply(message, await getDialogue(sql, i18n, 'chat', 'error', 'command.chat.error'));
  }
}

export const meta = {
  name:          'chat',
  aliases:       ['chat', 'conversa', 'ia', 'gpt', 'ai', 'simsimi', 'cleverbot', 'imagine'],
  description:   'Conversa com a Íris: diálogo local, IA (texto, visão e imagem), Cleverbot, SimSimi e voz.',
  requiredLevel: 'user' as const,
  usage:         '!ia <txt> | !imagine <txt> [-size 512x768] [-neg x] [-sticker] | !chat [-cleverbot|-simsimi|-tts] <txt> | -status | -clear',
  category:      'chat',
} as const;

export default { handler, meta };
export { handler };
