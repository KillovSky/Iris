// `!checarlink <url>` - verificador heurístico de link suspeito.
import type { CommandContext } from '../contracts.js';
import { usageTip }            from '../../../utils/smart-input.js';

const URL_SHORTENERS = [
  'bit.ly', 'tinyurl.com', 'goo.gl', 't.co', 'is.gd', 'cutt.ly', 'shorte.st',
  'ow.ly', 'buff.ly', 'rb.gy', 'shorturl.at', 'v.gd', 'tiny.cc',
];

const SUSPICIOUS_TLDS = ['.zip', '.xyz', '.top', '.club', '.info', '.click', '.link', '.rest', '.tk', '.ml'];

// Marcas frequentemente usadas em phishing - sinal de atenção quando aparecem
// combinadas com um domínio que NÃO é o oficial da marca.
const BRAND_KEYWORDS = ['whatsapp', 'instagram', 'facebook', 'netflix', 'banco', 'paypal', 'gov', 'receita', 'caixa', 'boleto', 'premio', 'sorteio'];

interface Signal { readonly label: string; readonly weight: number }

function analyze(rawUrl: string): { signals: Signal[]; score: number; hostname: string | null } {
  const signals: Signal[] = [];
  let url: URL;

  try {
    url = new URL(rawUrl.includes('://') ? rawUrl : `http://${rawUrl}`);
  } catch {
    return { signals: [{ label: 'URL malformada — não parece um link válido.', weight: 3 }], score: 3, hostname: null };
  }

  const hostname = url.hostname.toLowerCase();

  if (URL_SHORTENERS.includes(hostname)) {
    signals.push({ label: `Encurtador de link (${hostname}) — esconde o destino real.`, weight: 2 });
  }

  if (SUSPICIOUS_TLDS.some((tld) => hostname.endsWith(tld))) {
    signals.push({ label: 'Domínio com extensão frequentemente associada a spam/phishing.', weight: 2 });
  }

  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    signals.push({ label: 'Endereço é um IP puro em vez de um domínio nomeado — raro em sites legítimos.', weight: 3 });
  }

  if (hostname.startsWith('xn--') || hostname.includes('.xn--')) {
    signals.push({ label: 'Domínio usa punycode (pode imitar visualmente letras de outro domínio).', weight: 3 });
  }

  const hyphenCount = (hostname.match(/-/g) ?? []).length;
  if (hyphenCount >= 3) {
    signals.push({ label: 'Domínio com muitos hífens — padrão comum em domínios falsos ("banco-oficial-login-seguro.com").', weight: 1 });
  }

  const labels = hostname.split('.');
  if (labels.length >= 4) {
    signals.push({ label: 'Subdomínios em excesso — pode ser tentativa de disfarçar o domínio real.', weight: 1 });
  }

  const fullText = `${hostname}${url.pathname}`.toLowerCase();
  const matchedBrand = BRAND_KEYWORDS.find((kw) => fullText.includes(kw));
  if (matchedBrand != null && !hostname.endsWith(`${matchedBrand}.com`) && !hostname.endsWith(`${matchedBrand}.com.br`)) {
    signals.push({ label: `Menciona "${matchedBrand}" mas o domínio não é o oficial dessa marca.`, weight: 2 });
  }

  if (url.protocol !== 'https:') {
    signals.push({ label: 'Conexão não usa HTTPS — dados trocados sem criptografia.', weight: 1 });
  }

  const score = signals.reduce((sum, s) => sum + s.weight, 0);
  return { signals, score, hostname };
}

async function handler(ctx: CommandContext): Promise<void> {
  const { message, args, session, i18n } = ctx;
  const rawUrl = args[0];

  if (rawUrl == null || rawUrl === '--help') {
    await session.reply(message, rawUrl === '--help'
      ? i18n.t('command.checarlink.help')
      : usageTip('!checarlink <url>', 'Ex: !checarlink http://banco-login-seguro.xyz'));
    return;
  }

  const { signals, score, hostname } = analyze(rawUrl);

  if (hostname == null) {
    await session.reply(message, i18n.t('command.checarlink.malformed'));
    return;
  }

  const level = score >= 5 ? 'high' : score >= 2 ? 'medium' : 'low';
  const emoji = level === 'high' ? '🔴' : level === 'medium' ? '🟡' : '🟢';

  const signalsText = signals.length > 0
    ? signals.map((s) => `• ${s.label}`).join('\n')
    : i18n.t('command.checarlink.no_signals');

  await session.reply(message, i18n.t(`command.checarlink.result_${level}`, {
    emoji, host: hostname, signals: signalsText,
  }));
}

export const meta = {
  name:          'checarlink',
  aliases:       ['checarlink', 'verificarlink', 'linksuspeito'],
  description:   'Analisa um link em busca de sinais de phishing/spam (heurística, não é veredito absoluto).',
  requiredLevel: 'user' as const,
  groupOnly:     false,
  usage:         '!checarlink <url>',
  category:      'utility',
} as const;

export default { handler, meta };
export { handler };
