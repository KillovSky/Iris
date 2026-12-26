import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/mixquiz/index.js';
import { ACTIVE_GAME_HANDLERS } from '../../src/plugins/game-listener/index.js';
import { clearMixCache, fromKey } from '../../src/modules/commands/emojimix/kitchen.js';
import { makeContext, translate, type Sent } from './_helpers.js';

const CHAT = '5511@g.us';

describe('mixquiz', () => {
  const realFetch = globalThis.fetch;
  let urls: string[];
  let coins: [string, number][];

  before(async () => {
    const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: '#fc0' } }).png().toBuffer();
    globalThis.fetch = (async (url: string | URL) => { urls.push(String(url)); return new Response(new Uint8Array(png)); }) as typeof fetch;
  });
  after(() => { globalThis.fetch = realFetch; });
  beforeEach(() => { urls = []; coins = []; clearMixCache(); });

  /** Contexto com `sql` que registra as coins e `sendText` capturado. */
  function setup(args: string[], userId = '5511999@s.whatsapp.net') {
    const { ctx, sent } = makeContext({ args });
    const extra = ctx as unknown as { sql: unknown; sender: { id: string }; session: Record<string, unknown> };
    extra.sql = { users: { upsert: async () => undefined, addCoins: async (id: string, _k: string, n: number) => { coins.push([id, n]); } }, dialogues: { getPluginDialogue: async () => null } };
    extra.sender = { id: userId };
    extra.session['sendText'] = async (_c: string, text: string) => { sent.push({ kind: 'reply', text }); return 'id'; };
    return { ctx, sent, env: { session: extra.session, sql: extra.sql, i18n: { t: translate } } };
  }

  /** Descobre o par atual olhando a URL da imagem mais recente. */
  function currentEmojis(): [string, string] {
    const match = /\/u([0-9a-fu-]+)\/u[0-9a-fu-]+?_u([0-9a-fu-]+)\.png$/.exec(urls.at(-1) ?? '');
    assert.ok(match, `URL inesperada: ${String(urls.at(-1))}`);
    const key = (part: string): string => part.split('-').map((p) => p.replace(/^u/, '')).join('-');
    return [fromKey(key(match[1] ?? '')), fromKey(key(match[2] ?? ''))];
  }

  it('joga uma partida de duas rodadas com pontuação, dica e bônus', async () => {
    const start = setup(['2']);
    await handler(start.ctx);
    assert.ok(ACTIVE_GAME_HANDLERS.has(CHAT));
    assert.equal(urls.length, 1);

    // Resposta errada sem prefixo é ignorada
    const gameHandler = ACTIVE_GAME_HANDLERS.get(CHAT)!;
    assert.equal(await gameHandler(CHAT, 'u1@s.whatsapp.net', '🪨🧃', start.env), false);

    // Dica reduz a recompensa pela metade
    const hint = setup(['dica']);
    await handler(hint.ctx);
    assert.match(hint.sent[0]?.text ?? '', /Um dos emojis é/);

    const [a, b] = currentEmojis();
    assert.equal(await gameHandler(CHAT, 'u1@s.whatsapp.net', `${b}${a}`, start.env), true);
    assert.deepEqual(coins, [['u1@s.whatsapp.net', 50]]);
    assert.equal(urls.length, 2, 'segunda rodada enviada');

    // Palpite explícito certo na rodada 2 encerra o jogo e dá bônus ao líder
    const [c, d] = currentEmojis();
    const guess = setup([c, d], 'u1@s.whatsapp.net');
    const sentFinal: Sent[] = guess.sent;
    await handler(guess.ctx);
    assert.deepEqual(coins.map(([, n]) => n), [50, 100, 50]);
    assert.ok(sentFinal.some((s) => /Fim de jogo/.test(s.text ?? '')));
    assert.equal(ACTIVE_GAME_HANDLERS.has(CHAT), false, 'partida encerrada');
  });

  it('pular, parar e erros de uso', async () => {
    const none = setup(['parar']);
    await handler(none.ctx);
    assert.match(none.sent[0]?.text ?? '', /Não há partida/);

    await handler(setup(['5']).ctx);
    const again = setup([]);
    await handler(again.ctx);
    assert.match(again.sent[0]?.text ?? '', /Já existe uma partida/);

    const wrong = setup(['🪨', '🧃']);
    await handler(wrong.ctx);
    assert.match(wrong.sent[0]?.text ?? '', /Não foi essa/);

    const before = urls.length;
    const skip = setup(['pular']);
    await handler(skip.ctx);
    assert.match(skip.sent[0]?.text ?? '', /Rodada pulada/);
    assert.equal(urls.length, before + 1);

    const stop = setup(['parar']);
    await handler(stop.ctx);
    assert.ok(stop.sent.some((s) => /Placar/.test(s.text ?? '')));
    assert.equal(ACTIVE_GAME_HANDLERS.has(CHAT), false);
  });

  it('só funciona em grupos', async () => {
    const dm = setup([]);
    (dm.ctx.message.chat as { isGroup: boolean }).isGroup = false;
    await handler(dm.ctx);
    assert.match(dm.sent[0]?.text ?? '', /só funciona em grupos/);
  });
});
