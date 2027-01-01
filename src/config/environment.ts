// Variáveis de ambiente que sobrepõem o config.json, para contêineres e PaaS sem arquivo editável.

import type { ConfigValue } from '../contracts/config.js';

/** Senhas publicadas no repositório: aceitá-las exporia a API a qualquer um. */
export const PUBLIC_SECRETS: readonly string[] = [
  '',
  'IrisBOT@Root#123',
  'TROQUE-ISSO-POR-UMA-SENHA-FORTE-E-UNICA',
];

const isOn = (value: string | undefined): boolean => value === '1' || value?.toLowerCase() === 'true';

export function environmentOverrides(
  env: Readonly<Record<string, string | undefined>>,
  bridge = false,
): Record<string, ConfigValue> {
  const overrides: Record<string, ConfigValue> = {};
  const set = (key: string, value: ConfigValue | undefined): void => {
    if (value !== undefined && value !== '') overrides[key] = value;
  };

  const bridgeMode = bridge || isOn(env['IRIS_BRIDGE']);
  if (bridgeMode) overrides['bridgeMode'] = true;

  set('secretKey', env['IRIS_SECRET_KEY']);
  set('yourName', env['IRIS_USER']);
  set('iris/terminal.host', env['IRIS_HOST']);

  // `PORT` é a porta que o PaaS espera; fora do modo ponte ela pode pertencer a outro programa.
  const port = env['IRIS_HTTP_PORT'] ?? (bridgeMode ? env['PORT'] : undefined);
  if (port !== undefined && port !== '') {
    const parsed = Number(port);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65_535) {
      throw new Error(`Porta HTTP inválida: "${port}".`);
    }
    overrides['iris/terminal.httpPort'] = parsed;
  }

  return overrides;
}
