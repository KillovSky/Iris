// Assistente de configuração de primeira execução da Íris.

import { createInterface }             from 'node:readline';
import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve as pathResolve }      from 'node:path';

const A = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  cyan:   '\x1b[96m',
  green:  '\x1b[92m',
  yellow: '\x1b[93m',
  red:    '\x1b[91m',
  blue:   '\x1b[94m',
  gray:   '\x1b[90m',
  white:  '\x1b[97m',
} as const;

function c(color: keyof typeof A, text: string): string {
  return `${A[color]}${text}${A.reset}`;
}

function line(char = '─', len = 60): string {
  return char.repeat(len);
}

function section(title: string): void {
  process.stdout.write(`\n  ${c('blue', '▶')} ${c('bold', title)}\n  ${c('dim', line('─', 54))}\n`);
}

function info(msg: string): void {
  process.stdout.write(`  ${c('gray', '·')} ${msg}\n`);
}

function success(msg: string): void {
  process.stdout.write(`  ${c('green', '✓')} ${msg}\n`);
}

function warn(msg: string): void {
  process.stdout.write(`  ${c('yellow', '⚠')} ${msg}\n`);
}

/** Carrega os textos do wizard de dialogues.db direto pelo node:sqlite, antes do SqlPlugin. */
async function loadWizardStrings(dbPath: string, lang = 'pt-BR'): Promise<Record<string, string>> {
  try {
    interface SQLiteCtor { new(p: string, o?: { readonly?: boolean }): { prepare(s: string): { all(...a: unknown[]): unknown[] }; close(): void } }
    const sqliteModule = await import('node:sqlite') as unknown as { DatabaseSync?: SQLiteCtor; default?: SQLiteCtor };
    const Database = sqliteModule.default ?? sqliteModule.DatabaseSync;
    if (Database == null) return {};
    const db   = new Database(dbPath, { readonly: true });
    const rows = db.prepare(
      `SELECT key, value FROM system_ui WHERE domain = 'wizard' AND lang = ? ORDER BY key`,
    ).all(lang) as { key: string; value: string }[];
    db.close();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  } catch {
    // Banco inacessível - wizard continua com fallbacks internos
    return {};
  }
}

/** Interpola variáveis {{var}} em uma string de UI. */
function interpolate(template: string, vars: Record<string, string>): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, v), template);
}

const PLACEHOLDER_OWNERS = [
  '5511999999999@s.whatsapp.net',
  '00000000000@s.whatsapp.net',
  '',
];

export interface WizardResult {
  owner:       string[];
  botName:     string;
  yourName:    string;
  language:    string;
  prefixes:    string[];
  useDisplay:  boolean;
  displayMode: 'immediate' | 'post-qr';
  pairingCode: boolean;
  secretKey:   string;
}

function isFirstRun(config: Record<string, unknown>): boolean {
  if (process.env['IRIS_SKIP_WIZARD'] != null) return false;
  if (!process.stdin.isTTY) return false;

  const owner = config['owner'];
  if (!Boolean(owner) || (Array.isArray(owner) && owner.length === 0)) return true;
  if (Array.isArray(owner) && owner.every((o: unknown) => PLACEHOLDER_OWNERS.includes(String(o)))) return true;

  return false;
}

function cleanJid(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits === "") return '';
  return `${digits}@s.whatsapp.net`;
}

function genSecretKey(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#$!';
  return Array.from({ length: 20 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export async function runWizardIfNeeded(
  configPath:    string,
  currentConfig: Record<string, unknown>,
): Promise<void> {
  if (!isFirstRun(currentConfig)) return;

  // Determinar caminho do banco de diálogos relativo ao config
  const configDir = pathResolve(configPath, '..');
  const dbPath    = pathResolve(configDir, 'dialogues.db');

  // Carregar strings do banco - opera sem elas se indisponível
  const ui = await loadWizardStrings(dbPath);

  // Atalho com fallback embutido para resistência a banco ausente
  const t = (key: string, fallback: string, vars: Record<string, string> = {}): string =>
    interpolate(ui[key] ?? fallback, vars);

  // Banner
  process.stdout.write('\x1b[2J\x1b[H'); // clear screen
  process.stdout.write([
    '',
    c('cyan', '  ╔' + '═'.repeat(56) + '╗'),
    c('cyan', '  ║') + c('bold', `          🌸 ${t('banner_title', 'ÍRIS — ASSISTENTE DE CONFIGURAÇÃO')}         `) + c('cyan', '║'),
    c('cyan', '  ║') + c('dim',  `      ${t('banner_subtitle', 'Configuração inicial do seu WhatsApp Bot')}         `) + c('cyan', '║'),
    c('cyan', '  ╚' + '═'.repeat(56) + '╝'),
    '',
  ].join('\n'));

  process.stdout.write([
    `  ${t('welcome_line1', 'Bem-vindo à Íris! Parece que é sua primeira execução.')}`,
    `  ${t('welcome_line2', 'Vou te ajudar a configurar o bot em poucos passos.')}\n`,
    `  ${c('dim', t('welcome_hint', 'Pressione Enter para aceitar o valor padrão mostrado em [colchetes].'))}`,
    '',
  ].join('\n'));

  const rl = createInterface({ input: process.stdin, output: process.stdout });

  const ask = (question: string): Promise<string> =>
    new Promise((resolve) => {
      rl.question(`  ${c('cyan', '?')} ${question} `, (ans) => { resolve(ans.trim()); });
    });

  const askOptional = async (question: string, defaultVal: string): Promise<string> => {
    const ans = await ask(`${question} ${c('dim', `[${defaultVal}]`)}`);
    return ans !== "" ? ans : defaultVal;
  };

  try {
    // 1. Seu número (owner)
    section(t('section_owner', 'Seu Número do WhatsApp (owner)'));
    info(t('info_owner_access', 'Este número terá acesso TOTAL ao bot (comandos de owner).'));
    info(t('info_owner_format', 'Formato: apenas números com DDI. Ex: 5511999998888'));
    warn(t('warn_owner_save',  'O bot PRECISA estar salvo em seu WhatsApp para funcionar corretamente.'));

    let ownerJid = '';
    while (ownerJid === "") {
      const raw = await ask(t('ask_owner_number', 'Seu número (com DDI, sem espaços):'));
      ownerJid  = cleanJid(raw);
      if (ownerJid === "") warn(t('warn_invalid_number', 'Número inválido. Use apenas dígitos. Ex: 5511999998888'));
    }
    success(t('success_owner', 'Owner configurado: {{value}}', { value: ownerJid }));

    // 2. Método de autenticação
    section(t('section_auth', 'Método de Autenticação'));
    info(t('info_auth_qr',      'QR Code:       Escaneie com o WhatsApp (mais comum)'));
    info(t('info_auth_pairing', 'Pairing Code:  Digite um código de 8 dígitos (sem câmera)'));
    const authChoice  = await askOptional(t('ask_pairing_code', 'Usar Pairing Code em vez de QR Code? (s/N):'), 'N');
    const pairingCode = authChoice.toLowerCase() === 's' || authChoice.toLowerCase() === 'sim';
    success(pairingCode
      ? t('success_auth_pairing', 'Autenticação: Pairing Code')
      : t('success_auth_qr',     'Autenticação: QR Code'));

    // 3. Nome do bot e do usuário
    section(t('section_identity', 'Identidade'));
    const botName  = await askOptional(t('ask_bot_name',  'Nome do bot:'),                         'Íris');
    const yourName = await askOptional(t('ask_your_name', 'Seu nome (como o bot vai te chamar):'), 'User');
    success(t('success_identity', 'Bot: {{bot}}  |  Você: {{you}}', { bot: botName, you: yourName }));

    // 4. Idioma
    section(t('section_language', 'Idioma'));
    info(t('info_lang_options', 'Opções: pt-BR (Português), en-US (English)'));
    const langRaw  = await askOptional(t('ask_language', 'Idioma [pt-BR]:'), 'pt-BR');
    const language = langRaw.toLowerCase().includes('en') ? 'en-US' : 'pt-BR';
    success(t('success_language', 'Idioma: {{value}}', { value: language }));

    // 5. Prefixo de comandos
    section(t('section_prefix', 'Prefixo de Comandos'));
    info(t('info_prefix_desc', 'O prefixo é o símbolo antes de cada comando. Ex: !ping, /ping'));
    const prefixRaw = await askOptional(t('ask_prefix', 'Prefixo principal [!]:'), '!');
    const prefixes  = [prefixRaw !== "" ? prefixRaw : '!', '/', '\\', '$'];
    success(t('success_prefix', 'Prefixo: {{value}}', { value: prefixRaw !== '' ? prefixRaw : '!' }));

    // 6. Display do terminal
    section(t('section_display', 'Painel Visual do Terminal (IrisDisplay)'));
    info(t('info_display_desc1', 'A Íris tem um painel interativo no terminal com logs, métricas e eventos.'));
    info(t('info_display_desc2', 'Em modo "pós-QR" (recomendado), o painel só inicia DEPOIS de escanear o QR.'));
    const displayChoice = await askOptional(t('ask_display', 'Ativar painel visual? (S/n):'), 'S');
    const useDisplay    = displayChoice.toLowerCase() !== 'n'
      && displayChoice.toLowerCase() !== 'nao'
      && displayChoice.toLowerCase() !== 'não';
    success(useDisplay
      ? t('success_display_on',  'Painel: Ativo (pós-QR)')
      : t('success_display_off', 'Painel: Desativado'));

    // 7. Chave secreta
    const secretKey = genSecretKey();

    // Resumo
    process.stdout.write(`\n  ${c('blue', line('═', 54))}\n`);
    process.stdout.write(`  ${c('bold', c('green', t('summary_title', '✓ Configuração concluída!')))}\n\n`);
    process.stdout.write(`  ${c('dim', t('summary_label', 'Resumo:'))}\n`);
    process.stdout.write(`    ${t('summary_owner',    'Owner:       {{value}}', { value: ownerJid })}\n`);
    process.stdout.write(`    ${t('summary_bot',      'Bot:         {{value}}', { value: botName })}\n`);
    process.stdout.write(`    ${t('summary_language', 'Idioma:      {{value}}', { value: language })}\n`);
    process.stdout.write(`    ${t('summary_prefix',   'Prefixo:     {{value}}', { value: prefixRaw !== '' ? prefixRaw : '!' })}\n`);
    process.stdout.write(`    ${t('summary_auth', 'Auth:        {{value}}', { value: pairingCode
      ? t('summary_auth_pairing', 'Pairing Code')
      : t('summary_auth_qr',      'QR Code') })}\n`);
    process.stdout.write(`    ${t('summary_display', 'Display:     {{value}}', { value: useDisplay
      ? t('summary_display_on',  'Pós-QR')
      : t('summary_display_off', 'Desativado') })}\n`);
    process.stdout.write(`    ${t('summary_secret_key', 'SecretKey:   (gerada automaticamente)')}\n\n`);

    const confirm = await ask(t('ask_confirm', 'Salvar e iniciar? (S/n)'));
    if (confirm.toLowerCase() === 'n'
      || confirm.toLowerCase() === 'nao'
      || confirm.toLowerCase() === 'não') {
      process.stdout.write(`\n  ${c('yellow', t('cancelled', 'Configuração cancelada. Edite databases/config.json manualmente.'))}\n\n`);
      rl.close();
      return;
    }

    // Mescla e salva
    const result: WizardResult = {
      owner:       [ownerJid],
      botName,
      yourName,
      language,
      prefixes,
      useDisplay,
      displayMode: 'post-qr',
      pairingCode,
      secretKey,
    };

    let existing: Record<string, unknown> = {};
    try {
      const raw = await readFile(pathResolve(configPath), 'utf-8');
      existing  = JSON.parse(raw) as Record<string, unknown>;
    } catch { /* arquivo pode não existir ainda */ }

    const finalConfig = {
      _comment: t('config_comment', 'Sobreposições da configuração da Íris. Apenas defina os valores que deseja alterar.'),
      ...existing,
      ...result,
    };

    await writeFile(pathResolve(configPath), JSON.stringify(finalConfig, null, 2), 'utf-8');

    process.stdout.write(`\n  ${c('green', '✓')} ${t('saved', 'Configuração salva em databases/config.json')}\n`);
    process.stdout.write(`  ${c('dim', t('starting', 'Iniciando a Íris…'))}\n\n`);

    await new Promise<void>((r) => setTimeout(r, 1_500));

    rl.close();

  } catch (err) {
    rl.close();
    process.stderr.write(`\n[wizard] Erro interno: ${String(err)}\n`);
  }
}

/** Verifica se o arquivo de config existe e é legível. */
export async function loadConfigSafe(configPath: string): Promise<Record<string, unknown>> {
  try {
    await access(configPath);
    const raw = await readFile(configPath, 'utf-8');
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}
