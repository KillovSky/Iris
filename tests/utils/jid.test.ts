/** @file tests/utils/jid.test.ts */
import { describe, it } from 'node:test';
import assert           from 'node:assert/strict';
import { shortJid, normalizeJid, jidType, formatJid, formatJidList } from '../../src/utils/jid.js';

describe('jid utilities', () => {
  describe('shortJid', () => {
    it('extrai número de JID padrão', () => {
      assert.equal(shortJid('5511999999999@s.whatsapp.net'), '5511999999999');
    });

    it('extrai número de JID com device', () => {
      assert.equal(shortJid('5511999999999:12@s.whatsapp.net'), '5511999999999');
    });

    it('retorna número puro quando não tem @', () => {
      assert.equal(shortJid('5511999999999'), '5511999999999');
    });

    it('remove caracteres não-numéricos', () => {
      assert.equal(shortJid('+55 (11) 99999-9999@s.whatsapp.net'), '5511999999999');
    });
  });

  describe('normalizeJid', () => {
    it('normaliza JID com device', () => {
      assert.equal(normalizeJid('5511999999999:3@s.whatsapp.net'), '5511999999999@s.whatsapp.net');
    });

    it('mantém JID já normalizado', () => {
      assert.equal(normalizeJid('5511999999999@s.whatsapp.net'), '5511999999999@s.whatsapp.net');
    });
  });

  describe('jidType', () => {
    it('detecta JID de grupo', () => {
      assert.equal(jidType('551199999@g.us'), 'group');
    });

    it('rejeita JID de usuário', () => {
      assert.equal(jidType('5511999999999@s.whatsapp.net'), 'user');
    });
  });

  describe('formatJid', () => {
    it('formata JID de usuário', () => {
      const result = formatJid('5511999999999@s.whatsapp.net');
      assert.ok(result.includes('5511999999999'), `formatJid retornou: ${result}`);
    });
  });

  describe('formatJidList', () => {
    it('formata lista de JIDs', () => {
      const result = formatJidList(['5511@s.whatsapp.net', '5522@s.whatsapp.net']);
      assert.ok(result.includes('5511'), `formatJidList retornou: ${result}`);
      assert.ok(result.includes('5522'), `formatJidList retornou: ${result}`);
    });

    it('retorna string vazia para lista vazia', () => {
      assert.equal(formatJidList([]), '');
    });
  });
});
