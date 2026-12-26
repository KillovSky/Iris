/** @file tests/utils/target.test.ts */
import { describe, it } from 'node:test';
import assert           from 'node:assert/strict';
import { resolveTarget, resolveTargets } from '../../src/utils/target.js';
import type { CommandContext }           from '../../src/modules/commands/contracts.js';

function buildMsg(senderId: string, mentions: string[], quotedSenderId?: string): Record<string, unknown> {
  return {
    sender:        { id: senderId, platform: 'whatsapp' },
    chat:          { id: '551@g.us', isGroup: true },
    mentions,
    quotedMessage: quotedSenderId
      ? { sender: { id: quotedSenderId, platform: 'whatsapp' }, chat: { id: '551@g.us', isGroup: true }, mentions: [], timestamp: 0 }
      : undefined,
    timestamp: Date.now(),
  };
}

function makeCtx(opts: { senderId?: string; mentions?: string[]; quotedSender?: string; argl?: string[]; args?: string[] }): CommandContext {
  const {
    senderId = '5511111111111@s.whatsapp.net',
    mentions = [],
    quotedSender,
    argl = [],
    args = argl, // em produção args/argl divergem só em capitalização; para o teste, mesmo conteúdo basta
  } = opts;
  return { message: buildMsg(senderId, mentions, quotedSender), args, argl } as unknown as CommandContext;
}

describe('target utilities', () => {
  describe('resolveTarget', () => {
    it('retorna menção quando presente', () => {
      const ctx = makeCtx({ mentions: ['5511222222222@s.whatsapp.net'] });
      const t   = resolveTarget(ctx);
      assert.equal(t.jid, '5511222222222@s.whatsapp.net');
      assert.equal(t.origin, 'mention');
      assert.equal(t.isSelf, false);
    });

    it('retorna autor da citação quando não há menção', () => {
      const ctx = makeCtx({ quotedSender: '5511333333333@s.whatsapp.net' });
      const t   = resolveTarget(ctx);
      assert.equal(t.jid, '5511333333333@s.whatsapp.net');
      assert.equal(t.origin, 'quoted-author');
    });

    it('retorna número do argumento quando válido', () => {
      const ctx = makeCtx({ argl: ['5511444444444'] });
      const t   = resolveTarget(ctx);
      assert.equal(t.jid, '5511444444444@s.whatsapp.net');
      assert.equal(t.origin, 'arg-number');
    });

    it('retorna self como fallback', () => {
      const ctx = makeCtx({});
      const t   = resolveTarget(ctx);
      assert.equal(t.jid, '5511111111111@s.whatsapp.net');
      assert.equal(t.origin, 'self');
      assert.equal(t.isSelf, true);
    });

    it('marca isSelf para menção de si mesmo', () => {
      const ctx = makeCtx({ mentions: ['5511111111111@s.whatsapp.net'] });
      const t   = resolveTarget(ctx);
      assert.equal(t.isSelf, true);
    });

    it('number field é só dígitos', () => {
      const ctx = makeCtx({ mentions: ['5511222222222@s.whatsapp.net'] });
      const t   = resolveTarget(ctx);
      assert.ok(/^\d+$/.test(t.number), `number contém não-dígitos: ${t.number}`);
    });
  });

  describe('resolveTargets', () => {
    it('retorna 2 alvos para 2 menções', () => {
      const ctx = makeCtx({ mentions: ['5511@s.whatsapp.net', '5522@s.whatsapp.net'] });
      const ts  = resolveTargets(ctx, 2);
      assert.equal(ts.length, 2);
      assert.equal(ts[0]?.origin, 'mention');
      assert.equal(ts[1]?.origin, 'mention');
    });

    it('retorna self quando não há menções nem quoted', () => {
      const ctx = makeCtx({});
      const ts  = resolveTargets(ctx, 2);
      assert.equal(ts.length, 2);
      assert.equal(ts[0]?.origin, 'self');
    });

    it('count=1 retorna array de 1', () => {
      const ctx = makeCtx({ mentions: ['5511@s.whatsapp.net', '5522@s.whatsapp.net'] });
      const ts  = resolveTargets(ctx, 1);
      assert.equal(ts.length, 1);
    });
  });
});
