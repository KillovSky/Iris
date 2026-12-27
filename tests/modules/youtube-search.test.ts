import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSocialUrl, isURL, parseSearchEntries } from '../../src/modules/commands/youtube/index.js';

describe('youtube: links e busca', () => {
  it('reconhece apenas o domínio real', () => {
    assert.equal(isURL('youtu.be/abc'), true);
    assert.equal(isSocialUrl('https://www.tiktok.com/@a/video/1'), true);
    assert.equal(isSocialUrl('https://youtube.com/watch?v=1'), false);
    assert.equal(isSocialUrl('https://evil.example/tiktok.com'), false);
    assert.equal(isURL('matrix.com trailer'), false);
  });

  it('converte as entradas do yt-dlp', () => {
    const list = parseSearchEntries({ entries: [
      { id: 'a', title: 'A', duration: 61.4, view_count: 10, channel: 'C' },
      { id: 'a' },
      { id: 'b', duration: null },
    ] });
    assert.deepEqual(list.map((v) => [v.id, v.duration, v.url]), [
      ['a', 61, 'https://youtu.be/a'],
      ['b', 0, 'https://youtu.be/b'],
    ]);
  });
});
