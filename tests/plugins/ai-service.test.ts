import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AiService, type AiSettings } from '../../src/plugins/ai/service.js';
import { ProviderError, type ChatMessage, type ImageProvider, type ImageRequest, type TextProvider, type TextRequest } from '../../src/plugins/ai/types.js';

const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex');

const SETTINGS: AiSettings = {
  textEnabled: true, imageEnabled: true, systemPrompt: 'Seja breve.', temperature: 0.5, maxTokens: 100,
  historyMessages: 4, historyTtlMs: 60_000, userCooldownMs: 1_000, imageCooldownMs: 5_000, maxPromptChars: 50,
  imagesPerHour: 2, providerCooldownMs: 10_000, maxConcurrentText: 2, maxConcurrentImage: 1, blockedTerms: ['proibido'],
  image: { width: 512, height: 512, steps: 20, guidance: 5, negative: 'feio', maxSide: 768, retries: 1, backOffMs: 1 },
};

const textProvider = (id: string, behavior: (r: TextRequest, call: number) => string | Error, vision = false): TextProvider & { calls: TextRequest[] } => {
  const calls: TextRequest[] = [];
  return {
    id, vision, calls,
    chat: async (request) => {
      calls.push(request);
      const result = behavior(request, calls.length);
      if (result instanceof Error) throw result;
      return result;
    },
  };
};

const imageProvider = (id: string, behavior: (r: ImageRequest, call: number) => Buffer | Error, local = false): ImageProvider & { calls: ImageRequest[] } => {
  const calls: ImageRequest[] = [];
  return {
    id, local, calls,
    generate: async (request) => {
      calls.push(request);
      const result = behavior(request, calls.length);
      if (result instanceof Error) throw result;
      return result;
    },
  };
};

describe('AiService', () => {
  let clock = 0;
  const now = (): number => clock;
  beforeEach(() => { clock = 1_000_000; });

  it('responde com o primeiro provedor e lembra da conversa dentro da janela', async () => {
    const a = textProvider('a', (_r, n) => `resposta ${String(n)}`);
    const service = new AiService([a], [], SETTINGS, now);
    assert.deepEqual(await service.ask('u1', 'oi'), { ok: true, text: 'resposta 1', provider: 'a' });
    clock += 2_000;
    await service.ask('u1', 'e agora?');
    const roles = (a.calls[1]?.messages ?? []).map((m: ChatMessage) => m.role);
    assert.deepEqual(roles, ['system', 'user', 'assistant', 'user']);
    clock += 2_000; await service.ask('u1', 'três');
    clock += 2_000; await service.ask('u1', 'quatro');
    assert.equal((a.calls[3]?.messages ?? []).length, 1 + 4 + 1, 'a janela guarda 4 mensagens');

    service.clearHistory('u1');
    clock += 2_000; await service.ask('u1', 'zerou?');
    assert.equal((a.calls[4]?.messages ?? []).length, 2);
  });

  it('o histórico expira e é separado por usuário', async () => {
    const a = textProvider('a', () => 'ok');
    const service = new AiService([a], [], SETTINGS, now);
    await service.ask('u1', 'oi');
    clock += 61_000;
    await service.ask('u1', 'de novo');
    assert.equal((a.calls[1]?.messages ?? []).length, 2, 'passou do TTL');
    await service.ask('u2', 'sou outro');
    assert.equal((a.calls[2]?.messages ?? []).length, 2);
  });

  it('cai para o próximo provedor e pula o que falhou durante o período de espera', async () => {
    const bad  = textProvider('bad', () => new ProviderError('bad: HTTP 500', true));
    const good = textProvider('good', () => 'certo');
    const service = new AiService([bad, good], [], SETTINGS, now);
    assert.deepEqual(await service.ask('u1', 'a'), { ok: true, text: 'certo', provider: 'good' });
    clock += 2_000;
    await service.ask('u1', 'b');
    assert.equal(bad.calls.length, 1, 'não insiste no provedor em espera');
    assert.equal(service.status().text[0]?.down, true);
    clock += 20_000;
    await service.ask('u1', 'c');
    assert.equal(bad.calls.length, 2, 'volta a tentar depois do período');
  });

  it('se todos falharam há pouco, tenta de novo mesmo assim e reporta o motivo', async () => {
    const only = textProvider('only', () => new ProviderError('only: sem conexão', true));
    const service = new AiService([only], [], SETTINGS, now);
    const first = await service.ask('u1', 'a');
    assert.deepEqual([first.ok, first.ok ? '' : first.reason], [false, 'failed']);
    clock += 2_000;
    await service.ask('u1', 'b');
    assert.equal(only.calls.length, 2);
  });

  it('resposta vazia conta como falha do provedor', async () => {
    const empty = textProvider('empty', () => '   ');
    const good  = textProvider('good', () => 'ok');
    const r = await new AiService([empty, good], [], SETTINGS, now).ask('u', 'oi');
    assert.equal(r.ok && r.provider, 'good');
  });

  it('aplica limites: desligado, sem provedor, tamanho, cooldown e vazio', async () => {
    const a = textProvider('a', () => 'ok');
    assert.equal((await new AiService([a], [], { ...SETTINGS, textEnabled: false }, now).ask('u', 'oi') as { reason: string }).reason, 'disabled');
    assert.equal((await new AiService([], [], SETTINGS, now).ask('u', 'oi') as { reason: string }).reason, 'no_provider');
    const service = new AiService([a], [], SETTINGS, now);
    assert.equal((await service.ask('u', 'x'.repeat(51)) as { reason: string }).reason, 'too_long');
    assert.equal((await service.ask('u', '   ') as { reason: string }).reason, 'empty');
    await service.ask('u', 'oi');
    const again = await service.ask('u', 'oi de novo') as { reason: string; retryAfterMs: number };
    assert.deepEqual([again.reason, again.retryAfterMs], ['cooldown', 1_000]);
    assert.equal(a.calls.length, 1);
  });

  it('imagens só vão para provedores com visão', async () => {
    const blind  = textProvider('blind', () => 'sem visão');
    const seeing = textProvider('seeing', () => 'vejo um gato', true);
    const service = new AiService([blind, seeing], [], SETTINGS, now);
    const r = await service.ask('u', 'o que é?', { images: [PNG] });
    assert.equal(r.ok && r.provider, 'seeing');
    assert.equal(blind.calls.length, 0);
    assert.equal(seeing.calls[0]?.messages.at(-1)?.images?.length, 1);

    clock += 2_000;
    const none = await new AiService([blind], [], SETTINGS, now).ask('u', 'o que é?', { images: [PNG] });
    assert.equal(none.ok ? '' : none.reason, 'no_vision');
  });

  it('remember:false não lê nem grava o histórico, e `system` é acrescentado', async () => {
    const a = textProvider('a', () => 'ok');
    const service = new AiService([a], [], SETTINGS, now);
    await service.ask('u', 'primeira');
    clock += 2_000;
    await service.ask('u', 'tarefa', { remember: false, system: 'Responda só com o prompt.' });
    assert.equal(a.calls[1]?.messages.length, 2);
    assert.match(a.calls[1]?.messages[0]?.content ?? '', /Seja breve\.\n\nResponda só com o prompt\./);
    clock += 2_000;
    await service.ask('u', 'terceira');
    assert.equal(a.calls[2]?.messages.length, 4, 'a tarefa avulsa não entrou no histórico');
  });

  it('compat: complete() e generateImage() do contrato antigo', async () => {
    const service = new AiService([textProvider('a', () => 'oi!')], [imageProvider('i', () => PNG)], SETTINGS, now);
    assert.deepEqual(await service.complete('oi', { userId: 'u' }), { text: 'oi!' });
    const image = await service.generateImage('um gato');
    assert.equal(Buffer.from(image?.buffer ?? new ArrayBuffer(0)).equals(PNG), true);
  });

  describe('imagem', () => {
    it('ajusta o tamanho aos limites (múltiplos de 8) e usa os padrões do config', async () => {
      const p = imageProvider('p', () => PNG);
      const service = new AiService([], [p], SETTINGS, now);
      const r = await service.imagine('u', 'um gato', { width: 5000, height: 100 });
      assert.equal(r.ok, true);
      assert.deepEqual([p.calls[0]?.width, p.calls[0]?.height, p.calls[0]?.negative, p.calls[0]?.steps], [768, 256, 'feio', 20]);
    });

    it('tenta de novo em erro transitório e depois passa ao próximo provedor', async () => {
      const flaky = imageProvider('flaky', (_r, n) => (n === 1 ? new ProviderError('flaky: HTTP 503', true) : PNG));
      const r = await new AiService([], [flaky], SETTINGS, now).imagine('u', 'gato');
      assert.equal(r.ok && r.provider, 'flaky');
      assert.equal(flaky.calls.length, 2);

      const dead = imageProvider('dead', () => new ProviderError('dead: HTTP 401', false));
      const backup = imageProvider('backup', () => PNG, true);
      const r2 = await new AiService([], [dead, backup], SETTINGS, now).imagine('u', 'gato');
      assert.deepEqual([dead.calls.length, r2.ok && r2.provider, r2.ok && r2.local], [1, 'backup', true]);
    });

    it('recusa respostas que não são imagem', async () => {
      const html = imageProvider('html', () => Buffer.from('<html>erro</html>'));
      const r = await new AiService([], [html], SETTINGS, now).imagine('u', 'gato');
      assert.equal(r.ok ? '' : r.reason, 'failed');
    });

    it('limites: bloqueio, cooldown, quantidade por hora, tamanho e provedor escolhido', async () => {
      const a = imageProvider('a', () => PNG);
      const b = imageProvider('b', () => PNG);
      const service = new AiService([], [a, b], SETTINGS, now);
      assert.equal((await service.imagine('u', 'coisa PROIBIDO aqui') as { reason: string }).reason, 'blocked');
      assert.equal((await service.imagine('u', 'x'.repeat(51)) as { reason: string }).reason, 'too_long');
      assert.equal((await service.imagine('u', 'gato', { via: 'nao-existe' }) as { reason: string }).reason, 'no_provider');

      const first = await service.imagine('u', 'gato', { via: 'b' });
      assert.equal(first.ok && first.provider, 'b');
      assert.equal(a.calls.length, 0);
      assert.equal((await service.imagine('u', 'gato') as { reason: string }).reason, 'cooldown');

      clock += 6_000; assert.equal((await service.imagine('u', 'cachorro')).ok, true);
      clock += 6_000;
      const limited = await service.imagine('u', 'terceira') as { reason: string; retryAfterMs: number };
      assert.equal(limited.reason, 'limit');
      assert.ok(limited.retryAfterMs > 0 && limited.retryAfterMs <= 3_600_000);

      clock += 3_600_000;
      assert.equal((await service.imagine('u', 'depois de uma hora')).ok, true);
      assert.equal((await service.imagine('outro', 'gato')).ok, true, 'o limite é por usuário');
    });

    it('serializa a geração quando maxConcurrentImage = 1', async () => {
      let active = 0; let peak = 0;
      const slow: ImageProvider = { id: 's', local: true, generate: async () => { active++; peak = Math.max(peak, active); await new Promise((r) => { setTimeout(r, 20); }); active--; return PNG; } };
      const service = new AiService([], [slow], { ...SETTINGS, imagesPerHour: 0 }, now);
      await Promise.all(['a', 'b', 'c'].map((u) => service.imagine(u, 'gato')));
      assert.equal(peak, 1);
    });
  });
});
