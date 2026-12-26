import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  crc16, mailPayload, pixPayload, qrMatrix, qrPng, telPayload, vcardPayload, whatsappPayload, wifiPayload,
} from '../../src/utils/qr.js';

/** Lê os campos TLV de um BR Code (id de 2 dígitos, tamanho de 2 dígitos). */
function readTlv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < text.length;) {
    const id  = text.slice(i, i + 2);
    const len = Number(text.slice(i + 2, i + 4));
    out.set(id, text.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  return out;
}

describe('qr', () => {
  it('CRC-16/CCITT-FALSE confere com o valor de referência', () => {
    assert.equal(crc16('123456789'), '29B1');
  });

  it('monta o Pix estático com campos e CRC válidos', () => {
    const payload = pixPayload({ key: 'fulano@email.com', name: 'Fulano de Tal', city: 'São Paulo', amount: 12.5, description: 'Almoço' });
    const fields  = readTlv(payload);
    assert.equal(fields.get('00'), '01');
    assert.equal(fields.get('53'), '986');
    assert.equal(fields.get('54'), '12.50');
    assert.equal(fields.get('59'), 'FULANO DE TAL');
    assert.equal(fields.get('60'), 'SAO PAULO');
    const account = readTlv(fields.get('26') ?? '');
    assert.deepEqual([account.get('00'), account.get('01'), account.get('02')], ['br.gov.bcb.pix', 'fulano@email.com', 'Almoco']);
    assert.equal(payload.slice(-4), crc16(payload.slice(0, -4)));
    assert.equal(readTlv(pixPayload({ key: 'k', name: 'N', city: 'C' })).has('54'), false);
  });

  it('escapa os caracteres especiais do Wi-Fi e do vCard', () => {
    assert.equal(wifiPayload('Casa;1', 'a:b"c', 'WPA', true), 'WIFI:T:WPA;S:Casa\\;1;P:a\\:b\\"c;H:true;;');
    assert.equal(wifiPayload('Aberta', '', 'nopass'), 'WIFI:T:nopass;S:Aberta;;');
    const card = vcardPayload({ name: 'Ana', phone: '(11) 98888-7777', company: 'A, B' });
    assert.match(card, /^BEGIN:VCARD\nVERSION:3.0\nFN:Ana\nORG:A\\, B\nTEL;TYPE=CELL:11988887777\nEND:VCARD$/);
  });

  it('monta links de WhatsApp, e-mail e telefone', () => {
    assert.equal(whatsappPayload('+55 (11) 99999-0000', 'Oi, tudo?'), 'https://wa.me/5511999990000?text=Oi%2C%20tudo%3F');
    assert.equal(whatsappPayload('5511999990000'), 'https://wa.me/5511999990000');
    assert.equal(mailPayload('a@b.com', 'Oi x'), 'mailto:a@b.com?subject=Oi%20x');
    assert.equal(telPayload('(11) 4002-8922'), 'tel:1140028922');
  });

  it('gera a matriz e um PNG quadrado; conteúdo enorme dá erro', async () => {
    const matrix = qrMatrix('oi');
    assert.equal(matrix.length, 21);
    assert.ok(matrix.every((row) => row.length === 21));
    const meta = await sharp(await qrPng('https://exemplo.com', { size: 400 })).metadata();
    assert.equal(meta.format, 'png');
    assert.equal(meta.width, meta.height);
    assert.ok((meta.width ?? 0) >= 300);
    assert.throws(() => qrMatrix('x'.repeat(5000)));
  });
});
