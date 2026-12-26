import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import perfil from '../../src/modules/commands/perfil/index.js';
import { plainText, renderProfileCard, type ProfileCardData } from '../../src/utils/profile-card.js';
import { makeContext } from './_helpers.js';

const DATA: ProfileCardData = {
  name: 'Ana 🌸 Souza', rank: '⚔️ Aventureiro', level: 12, xp: 140, required: 400, coins: 12345, messages: 999,
  materials: 87, achievements: { unlocked: 3, total: 20 }, relationship: 'Solteiro(a)', status: 'Conta em dia', statusKind: 'ok',
  labels: { level: 'Nível', coins: 'Coins', messages: 'Mensagens', materials: 'Materiais', achievements: 'Conquistas' },
};

describe('cartão de perfil', () => {
  it('remove emojis do texto e corta nomes longos', () => {
    assert.equal(plainText('Ana 🌸 Souza', 20), 'Ana Souza');
    assert.equal(plainText('x'.repeat(40), 10), `${'x'.repeat(9)}…`);
  });

  it('gera PNG 800x450 com e sem foto', async () => {
    const avatar = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#cc5533' } }).jpeg().toBuffer();
    for (const input of [DATA, { ...DATA, avatar }, { ...DATA, avatar: Buffer.from('lixo') }]) {
      const meta = await sharp(await renderProfileCard(input)).metadata();
      assert.deepEqual([meta.format, meta.width, meta.height], ['png', 800, 450]);
    }
  });

  it('!perfil -img envia o cartão em imagem', async () => {
    const { ctx, sent } = makeContext({ args: ['-img'], command: 'perfil' });
    const row = { level: 5, xp: 30, coins: 100, messages: 20, ban: 0, stone: 1, wood: 2, iron: 3, gold: 4, rubi: 5, diamond: 6, meta: '' };
    (ctx as unknown as { sql: unknown }).sql = {
      dialogues: { getPluginDialogue: async () => null },
      users: { findById: async () => row, getMeta: async () => ({}) },
      warns: { find: async () => ({ amount: 1 }) },
    };
    (ctx.session as unknown as { getProfilePictureUrl: () => Promise<undefined> }).getProfilePictureUrl = async () => undefined;
    await perfil.handler(ctx);
    const media = sent.find((s) => s.kind === 'media');
    assert.equal(media?.options?.['mimetype'], 'image/png');
    assert.equal((await sharp(media?.buffer).metadata()).width, 800);
  });
});
