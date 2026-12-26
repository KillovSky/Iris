// Consulta de CEP brasileiro via ViaCEP (sem API key).
//
// Uso inteligente:
//   !cep 01310-100         → consulta com traço
//   !cep 01310100          → consulta sem traço
//   Responda uma msg com !cep → detecta o CEP da mensagem automaticamente
import https from 'node:https';
import type { CommandModule, CommandContext } from '../contracts.js';
import { extractText } from '../../../utils/smart-input.js';

interface ViaCepResult {
  readonly cep:         string;
  readonly logradouro:  string;
  readonly complemento: string;
  readonly bairro:      string;
  readonly localidade:  string;
  readonly uf:          string;
  readonly ddd:         string;
  readonly erro?:       boolean;
}

function fetchCep(cep: string): Promise<ViaCepResult> {
  return new Promise((resolve, reject) => {
    const clean = cep.replace(/\D/g, '');
    const req   = https.get(`https://viacep.com.br/ws/${clean}/json/`, (res) => {
      let data = '';
      res.on('data', (c: Buffer) => { data += c.toString(); });
      res.on('end', () => {
        try { resolve(JSON.parse(data) as ViaCepResult); }
        catch { reject(new Error('Resposta inválida')); }
      });
    });
    req.on('error', reject);
    req.setTimeout(8_000, () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

/** Extrai o primeiro CEP válido de um texto. */
function extractCepFromText(text: string): string | null {
  const m = /\b(\d{5}[-\s]?\d{3})\b/.exec(text);
  if (m == null) return null;
  const clean = m[1]!.replace(/\D/g, '');
  return clean.length === 8 ? clean : null;
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, session, i18n } = ctx;

  // Tenta extrair CEP dos args ou da mensagem citada
  const { text } = extractText(ctx, 0);
  const raw = extractCepFromText(text);

  if (raw == null) {
    await session.reply(message, i18n.t('command.cep.usage'));
    return;
  }

  let result: ViaCepResult;
  try {
    result = await fetchCep(raw);
  } catch {
    await session.reply(message, i18n.t('command.cep.fetch_error'));
    return;
  }

  if (result.erro != null) {
    await session.reply(message, i18n.t('command.cep.not_found', {
      cep: raw.replace(/(\d{5})(\d{3})/, '$1-$2'),
    }));
    return;
  }

  const parts = [result.logradouro, result.complemento, result.bairro]
    .filter(Boolean).join(', ');

  await session.reply(message, i18n.t('command.cep.result', {
    cep:       result.cep,
    endereco:  parts !== '' ? parts : i18n.t('command.cep.no_data'),
    cidade:    result.localidade,
    uf:        result.uf,
    ddd_line:  result.ddd !== '' ? i18n.t('command.cep.ddd_line', { ddd: result.ddd }) : '',
  }));
}

export const meta = {
  name:        'CEP',
  aliases:     ['cep','endereco','endereço','viacep'],
  description: 'Consulta CEP. Funciona com !cep 01310100 ou respondendo uma mensagem com CEP.',
  usage:       '!cep <CEP> | responda uma mensagem com !cep',
  requiredLevel: 'user' as const,
  category:    'tools',
} as const;

export default { handler, meta } satisfies CommandModule;
