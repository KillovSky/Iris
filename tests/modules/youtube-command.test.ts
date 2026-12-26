import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import yt, { backend, chooseResult, readPick, recallList, rememberList } from '../../src/modules/commands/youtube/index.js';
import { makeContext, type HarnessOptions } from './_helpers.js';

const video = (id: string, duration: number, title = `Vídeo ${id}`) => ({ id, title, url: `https://youtu.be/${id}`, duration, views: 1500, channel: 'Canal' });
const original = { ...backend };
const dir = mkdtempSync(join(tmpdir(), 'iris-yt-test-'));
let counter = 0;
const calls: string[] = [];

function tempFile(): string {
  const path = join(dir, `f${String(counter++)}.bin`);
  writeFileSync(path, Buffer.from('dados'));
  return path;
}

async function run(options: HarnessOptions) {
  const { ctx, sent } = makeContext(options);
  const session = ctx.session as unknown as Record<string, unknown>;
  session['sendPresence'] ??= async () => undefined;
  session['reactWork'] ??= async () => undefined;
  await yt.handler(ctx);
  return sent;
}

const texts = (sent: { kind: string; text?: string }[]): string => sent.filter((s) => s.kind === 'reply').map((s) => s.text ?? '').join('\n');

describe('comando youtube', () => {
  beforeEach(() => {
    calls.length = 0;
    backend.search = async (query) => { calls.push(`search:${query}`); return [video('live', 0, 'AO VIVO 24h'), video('a1', 200), video('b2', 220), video('c3', 9999)]; };
    backend.info = async (url) => { calls.push(`info:${url}`); return video('inf', 300, 'Título do link'); };
    backend.audio = async (url) => { calls.push(`audio:${url}`); return { path: tempFile(), duration: 200, title: 'Faixa', size: 5, format: 'ogg' }; };
    backend.video = async (url, _cfg, social) => { calls.push(`video:${url}:${String(social)}`); return { path: tempFile(), duration: 100, title: 'Clipe', size: 5 }; };
  });
  after(() => { Object.assign(backend, original); rmSync(dir, { recursive: true, force: true }); });

  it('escolhe o resultado certo: ignora transmissão ao vivo e respeita -n', () => {
    const list = [video('live', 0), video('a', 100), video('b', 100)];
    assert.equal(chooseResult(list, null)?.id, 'a');
    assert.equal(chooseResult(list, 3)?.id, 'b');
    assert.equal(chooseResult(list, 9), null);
    assert.equal(chooseResult([video('live', 0)], null), null);
    assert.deepEqual([readPick(['x', '-n', '3']), readPick(['-n', '0']), readPick(['-n', 'a']), readPick(['x'])], [3, null, null, null]);
  });

  it('a lista lembrada expira em 10 minutos', () => {
    rememberList('k', [video('a', 1)], 1_000);
    assert.equal(recallList('k', 1_000 + 599_000)?.length, 1);
    assert.equal(recallList('k', 1_000 + 601_000), null);
  });

  it('!play baixa o áudio do primeiro resultado que não é ao vivo', async () => {
    const sent = await run({ command: 'play', args: ['uma', 'música'] });
    assert.deepEqual(calls, ['search:uma música', 'audio:https://youtu.be/a1']);
    const media = sent.find((s) => s.kind === 'media');
    assert.deepEqual([media?.options?.['mimetype'], media?.options?.['ptt']], ['audio/ogg; codecs=opus', true]);
  });

  it('-n escolhe a posição e o limite de duração vale para ela', async () => {
    // A numeração é a da lista exibida: 1 = ao vivo, 2 = a1, 3 = b2, 4 = c3.
    await run({ command: 'play', args: ['música', '-n', '3'] });
    assert.equal(calls.at(-1), 'audio:https://youtu.be/b2');
    calls.length = 0;
    const sent = await run({ command: 'play', args: ['música', '-n', '4'] });
    assert.equal(calls.some((c) => c.startsWith('audio:')), false);
    assert.match(texts(sent), /muito longo/);
  });

  it('!yt lista, e !play 2 / !video 2 baixam o item da lista', async () => {
    const listing = texts(await run({ command: 'yt', args: ['rock'] }));
    assert.match(listing, /AO VIVO/);
    assert.match(listing, /!play 2/);
    calls.length = 0;
    await run({ command: 'play', args: ['2'] });
    assert.deepEqual(calls, ['audio:https://youtu.be/a1']);
    calls.length = 0;
    await run({ command: 'video', args: ['3'] });
    assert.deepEqual(calls, ['video:https://youtu.be/b2:false']);
  });

  it('número sem lista, ou com lista expirada, avisa e não baixa nada', async () => {
    const { ctx, sent } = makeContext({ command: 'play', args: ['2'] });
    const session = ctx.session as unknown as Record<string, unknown>;
    session['reactWork'] ??= async () => undefined;
    rememberList(`${ctx.message.chat.id}|${ctx.message.sender.id}`, [video('velho', 100)], 0);
    await yt.handler(ctx);
    assert.match(texts(sent), /expirou/);
    assert.equal(calls.length, 0);
  });

  it('link do YouTube sem flag mostra as informações em vez de buscar', async () => {
    const out = texts(await run({ command: 'yt', args: ['https://www.youtube.com/watch?v=abc'] }));
    assert.deepEqual(calls, ['info:https://www.youtube.com/watch?v=abc']);
    assert.match(out, /Título do link/);
    calls.length = 0;
    await run({ command: 'yt', args: ['https://youtu.be/abc', '-info'] });
    assert.deepEqual(calls, ['info:https://youtu.be/abc']);
  });

  it('links sociais: !tiktok dá vídeo; -mp3 e -mp4 explícitos são respeitados', async () => {
    const url = 'https://www.tiktok.com/@u/video/1';
    await run({ command: 'tiktok', args: [url] });
    assert.equal(calls.at(-1), `video:${url}:true`);
    await run({ command: 'yt', args: [url, '-mp4'] });
    assert.equal(calls.at(-1), `video:${url}:true`);
    await run({ command: 'tiktok', args: [url, '-mp3'] });
    assert.equal(calls.at(-1), `audio:${url}`);
    await run({ command: 'yt', args: [url] });
    assert.equal(calls.at(-1), `audio:${url}`);
  });

  it('arquivo grande é recusado com o limite real e o temporário é apagado', async () => {
    let path = '';
    backend.audio = async () => { path = tempFile(); return { path, duration: 10, title: 'Grande', size: 60 * 1024 * 1024, format: 'mp3' }; };
    const sent = await run({ command: 'play', args: ['x'] });
    assert.match(texts(sent), /Máximo: 50 MB/);
    assert.equal(sent.some((s) => s.kind === 'media'), false);
    assert.equal(existsSync(path), false);
  });

  it('falha do download responde com erro e apaga o que sobrou', async () => {
    backend.audio = async () => null;
    assert.match(texts(await run({ command: 'play', args: ['x'] })), /Falha no download/);
    backend.search = async () => { throw new Error('rede'); };
    assert.match(texts(await run({ command: 'yt', args: ['rock'] })), /Falha no download/);
    backend.search = async () => [];
    assert.match(texts(await run({ command: 'yt', args: ['nada'] })), /Nenhum resultado/);
  });

  it('sem texto mostra a ajuda', async () => {
    assert.match(texts(await run({ command: 'yt', args: [] })), /YouTube — Ajuda/);
  });
});
