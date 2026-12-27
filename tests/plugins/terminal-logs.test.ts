import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ConsoleLoggerProvider } from '../../src/infrastructure/logger/index.js';
import { LogInterceptor } from '../../src/plugins/terminal/observability/log-interceptor.js';

describe('LogInterceptor', () => {
  it('repassa os logs do framework ao terminal web até ser removido', () => {
    const lines: string[] = [];
    const interceptor = new LogInterceptor();
    const logger = new ConsoleLoggerProvider().forScope('teste');

    interceptor.install((line) => { lines.push(line); });
    try {
      logger.info('antes', { id: 1 });
      logger.debug('abaixo do nivel minimo');
    } finally {
      interceptor.uninstall();
    }
    logger.info('depois');

    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /^\[INFO\] \[teste\] antes \{/);
  });
});
