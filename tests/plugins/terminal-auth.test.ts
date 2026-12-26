// Testes do AuthService do terminal web.

import { describe, it } from 'node:test';
import assert            from 'node:assert/strict';
import { AuthService }   from '../../src/plugins/terminal/security/auth.service.js';

describe('AuthService - sessão e IP binding', () => {
  it('verifySession aceita uma sessão recém-emitida no mesmo IP (fluxo padrão de login)', () => {
    const auth = new AuthService({
      username: 'admin', password: 'senha123', grantTtlMs: 60_000,
      signingKey: 'test-key', disableIpBinding: false,
    });
    const session = auth.issueSession('operator', ['read_logs'], '127.0.0.1');
    assert.equal(
      auth.verifySession(session, '127.0.0.1'),
      true,
      'sessão recém-emitida deveria ser válida no mesmo IP — este é exatamente o bug do "login eterno"',
    );
  });

  it('com binding de IP ativo, um IP diferente do de emissão é rejeitado', () => {
    const auth = new AuthService({
      username: 'admin', password: 'senha123', grantTtlMs: 60_000,
      signingKey: 'test-key', disableIpBinding: false,
    });
    const session = auth.issueSession('operator', ['read_logs'], '1.2.3.4');
    assert.equal(auth.verifySession(session, '9.9.9.9'), false);
  });

  it('com disableIpBinding=true, qualquer IP é aceito', () => {
    const auth = new AuthService({
      username: 'admin', password: 'senha123', grantTtlMs: 60_000,
      signingKey: 'test-key', disableIpBinding: true,
    });
    const session = auth.issueSession('operator', ['read_logs'], '1.2.3.4');
    assert.equal(auth.verifySession(session, '9.9.9.9'), true);
    assert.equal(session.boundIp, 'unbound');
  });

  it('sessão expirada é sempre rejeitada, mesmo com HMAC e IP corretos', () => {
    const auth = new AuthService({
      username: 'admin', password: 'senha123', grantTtlMs: -1, // já expira na emissão
      signingKey: 'test-key', disableIpBinding: false,
    });
    const session = auth.issueSession('operator', ['read_logs'], '127.0.0.1');
    assert.equal(auth.verifySession(session, '127.0.0.1'), false);
  });

  it('HMAC assinado é consistente com o boundIp efetivamente armazenado', () => {
    // verifySession() reassina `session.boundIp`: é esse o valor que precisa ser assinado.
    const auth = new AuthService({
      username: 'admin', password: 'senha123', grantTtlMs: 60_000,
      signingKey: 'test-key', disableIpBinding: false,
    });
    const session = auth.issueSession('operator', ['read_logs'], '10.0.0.5');
    assert.equal(session.boundIp, '10.0.0.5', 'boundIp armazenado deveria ser o IP de emissão quando binding está ativo');
    assert.equal(auth.verifySession(session, '10.0.0.5'), true);
  });

  it('verifyOperator aceita apenas usuário e senha corretos', () => {
    const auth = new AuthService({
      username: 'admin', password: 'senha123', grantTtlMs: 60_000,
      signingKey: 'test-key', disableIpBinding: false,
    });
    assert.equal(auth.verifyOperator('admin', 'senha123'), true);
    assert.equal(auth.verifyOperator('admin', 'errada'), false);
    assert.equal(auth.verifyOperator('outro', 'senha123'), false);
  });
});
