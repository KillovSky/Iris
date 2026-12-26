import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { handler } from '../../src/modules/commands/qrcode/index.js';
import { makeContext } from './_helpers.js';

const run = async (args: string[]) => {
  const { ctx, sent } = makeContext({ args });
  await handler(ctx);
  return sent;
};

describe('comando qrcode', () => {
  it('texto simples vira PNG gerado localmente', async () => {
    const sent  = await run(['https://exemplo.com', '-s', '600']);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(typeof media?.options?.['caption'], 'string');
    assert.equal(Buffer.isBuffer(media?.buffer), true);
    assert.ok(((await sharp(media?.buffer).metadata()).width ?? 0) >= 500);
  });

  it('sem conteúdo mostra a ajuda com os tipos especiais', async () => {
    const reply = (await run([])).find((s) => s.kind === 'reply');
    assert.match(reply?.text ?? '', /!qr wifi/);
    assert.match(reply?.text ?? '', /!qr pix/);
  });

  it('wifi não coloca a senha na legenda', async () => {
    const media = (await run(['wifi', 'Minha', 'Rede', '|', 'segredo123'])).find((s) => s.kind === 'media');
    const caption = String(media?.options?.['caption']);
    assert.match(caption, /Minha Rede/);
    assert.equal(caption.includes('segredo123'), false);
  });

  it('pix envia o QR e o código copia e cola', async () => {
    const sent = await run(['pix', 'fulano@email.com', '|', '10,50', '|', 'Fulano', '|', 'Recife']);
    assert.ok(sent.some((s) => s.kind === 'media'));
    const copy = sent.find((s) => s.kind === 'reply' && /copia e cola/.test(s.text ?? ''));
    assert.match(copy?.text ?? '', /540510\.50/);
    assert.match(copy?.text ?? '', /6304[0-9A-F]{4}$/);
  });

  it('modo com campos faltando explica o formato', async () => {
    const sent = await run(['pix', 'fulano@email.com']);
    assert.equal(sent.some((s) => s.kind === 'media'), false);
    assert.match(sent.find((s) => s.kind === 'reply')?.text ?? '', /QR de Pix/);
    for (const mode of ['contato', 'zap', 'email', 'tel']) {
      const out = await run([mode]);
      assert.ok(out.some((s) => s.kind === 'reply'), mode);
    }
  });

  it('contato, zap, e-mail e telefone geram QR', async () => {
    for (const args of [['contato', 'Ana', '|', '11988887777'], ['zap', '5511999990000', '|', 'oi'], ['email', 'a@b.com', '|', 'oi'], ['tel', '11988887777']]) {
      assert.ok((await run(args)).some((s) => s.kind === 'media'), args[0]);
    }
  });
});
