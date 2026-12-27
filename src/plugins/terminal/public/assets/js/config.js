'use strict';

// Metadados da config da Íris (bot)

const IRIS_SECTIONS = {
  'Identidade do Bot': {
    botName:        { label: 'Nome do Bot',        desc: 'Nome exibido pelo bot.',                         type: 'text' },
    botGender:      { label: 'Gênero',             desc: 'Gênero do bot (ex: woman, man).',                type: 'text' },
    botSexuality:   { label: 'Sexualidade',        desc: 'Sexualidade do bot.',                            type: 'text' },
    botPersonality: { label: 'Personalidade',      desc: 'Traços separados por vírgula.',                  type: 'text' },
    botAge:         { label: 'Idade',              desc: '0 = real.',                                      type: 'number' },
    yourName:       { label: 'Nome do Operador',   desc: 'Usuário do painel web.',                         type: 'text' },
  },
  'Controle de Acesso': {
    owner:          { label: 'Donos (JIDs)',       desc: 'Um JID por linha. Ex: 5511@s.whatsapp.net',     type: 'array' },
  },
  'Prefixos e Comandos': {
    prefixes:          { label: 'Prefixos',           desc: 'Um prefixo por linha.',                         type: 'array' },
    language:          { label: 'Idioma',              desc: 'Ex: pt-BR, en-US.',                             type: 'text' },
    commandsCooldown:  { label: 'Cooldown Cmds (ms)',  desc: 'Intervalo mínimo entre comandos.',              type: 'number' },
    mediaCooldown:     { label: 'Cooldown Mídia (ms)', desc: 'Intervalo mínimo entre mídias.',                type: 'number' },
    maxCommands:       { label: 'Máx. Comandos',       desc: 'Comandos antes do anti-spam.',                  type: 'number' },
    spammerTime:       { label: 'Bloqueio Spam (ms)',  desc: 'Tempo de bloqueio do spammer.',                 type: 'number' },
    warnLimit:         { label: 'Limite de Warns',     desc: 'Warns antes do ban automático.',                type: 'number' },
    maxDecryptSize:    { label: 'Decrypt Máx (KB)',    desc: 'Tamanho máximo de decrypt.',                    type: 'number' },
    minSimilarity:     { label: 'Similaridade Mín.',   desc: 'Sugestão de comandos (0–100).',                 type: 'number' },
    botCommands:       { label: 'Bot executa próprios comandos', desc: '',                                     type: 'bool' },
  },
  'Mensagens e Eventos': {
    allowEvents:          { label: 'Detectar eventos de grupo',  desc: '', type: 'bool' },
    listenBroadcasts:     { label: 'Processar broadcasts',       desc: '', type: 'bool' },
    listenPolls:          { label: 'Processar polls',            desc: '', type: 'bool' },
    listenReactions:      { label: 'Processar reações',          desc: '', type: 'bool' },
    readOldMessages:      { label: 'Ler msgs antigas ao conectar', desc: '', type: 'bool' },
    waitMessage:          { label: 'Enviar msg de espera',       desc: '', type: 'bool' },
    allowAddParticipants: { label: 'Adicionar participantes',    desc: '', type: 'bool' },
  },
  'Sistema e Logs': {
    consoleType:   { label: 'Tipo de Console',          desc: '1=tudo, 2=msgs, 3=cmds.',              type: 'select', options: ['1','2','3'] },
    secureGroup:   { label: 'Grupo de Logs',            desc: 'JID do grupo. false = desabilitado.',  type: 'text' },
    codeReload:    { label: 'Hot-reload automático',    desc: '',                                      type: 'bool' },
    fullError:     { label: 'Erros detalhados',         desc: '',                                      type: 'bool' },
    logIndexer:    { label: 'Log do indexador',         desc: '',                                      type: 'bool' },
    sendSER:       { label: 'Enviar erros via WhatsApp', desc: '',                                     type: 'bool' },
    pairingCode:   { label: 'Pairing Code (sem QR)',    desc: '',                                      type: 'bool' },
  },
  'Segurança': {
    taskerEval:          { label: 'Eval externo (PERIGOSO)',       desc: 'Permite executar código externo.', type: 'bool' },
    enableKill:          { label: 'Funções kill legadas',          desc: '',                                  type: 'bool' },
    fixEscape:           { label: 'Corrigir escape no SQLite',     desc: '',                                  type: 'bool' },
    ignoreSecurityChecks:{ label: 'Ignorar checagens (PERIGOSO)', desc: '',                                  type: 'bool' },
  },
  'Stickers': {
    useBanner:      { label: 'Usar banner',     desc: '',                type: 'bool' },
    stickerAuthor:  { label: 'Autor',           desc: '',                type: 'text' },
    stickerPack:    { label: 'Pack',            desc: '',                type: 'text' },
    stickerQuality: { label: 'Qualidade (0-100)', desc: '',              type: 'number' },
    stickerColors:  { label: 'Cores',           desc: '',                type: 'number' },
    stickerFPS:     { label: 'FPS (GIF)',       desc: '',                type: 'number' },
  },
  'LLM / GPT': {
    allowGPT:          { label: 'Habilitar GPT/LLM',      desc: '',                  type: 'bool' },
    chatName:          { label: 'Backend LLM',             desc: '',                  type: 'select', options: ['gpt4all','llama','transformers'] },
    gptModel:          { label: 'Modelo',                  desc: '',                  type: 'text' },
    gptTokens:         { label: 'Máx Tokens (0=∞)',        desc: '',                  type: 'number' },
    gptTemperature:    { label: 'Temperatura (0.0–1.0)',   desc: '',                  type: 'number' },
    gptWindowSize:     { label: 'Janela de Contexto',      desc: 'Tokens de contexto.', type: 'number' },
    tokenLimiter:      { label: 'Limitar tokens',          desc: '',                  type: 'bool' },
    answerMode:        { label: 'Modo de resposta',        desc: '',                  type: 'text' },
    gptPromptTemplate: { label: 'Template de prompt',      desc: '',                  type: 'textarea' },
    gptSystemPrompt:   { label: 'System prompt',           desc: '',                  type: 'textarea' },
  },
  'Reações Automáticas': {
    'reactOnWork.enable':          { label: 'Ativar reações',        desc: '',    type: 'bool' },
    'reactOnWork.emojis.DONE':     { label: 'Emoji DONE',            desc: '',    type: 'text' },
    'reactOnWork.emojis.WAIT':     { label: 'Emoji WAIT',            desc: '',    type: 'text' },
    'reactOnWork.emojis.ERROR':    { label: 'Emoji ERROR',           desc: '',    type: 'text' },
    'reactOnWork.emojis.COOLDOWN': { label: 'Emoji COOLDOWN',        desc: '',    type: 'text' },
  },
};

// Metadados da config do Terminal

const TERMINAL_SECTIONS = {
  'Servidor': {
    httpPort:  { label: 'Porta HTTP',  desc: 'Ex: 3000', type: 'number' },
    httpsPort: { label: 'Porta HTTPS', desc: 'Ex: 3443', type: 'number' },
    host:      { label: 'Host de bind', desc: 'Ex: 0.0.0.0', type: 'text' },
  },
  'Segurança': {
    grantTtlMs:     { label: 'TTL Sessão (ms)',        desc: 'Expiração da sessão.',           type: 'number' },
    rateWindowMs:   { label: 'Janela Rate Limit (ms)', desc: 'Janela para contagem.',          type: 'number' },
    maxAttempts:    { label: 'Máx. Tentativas (→ /blocked)', desc: 'Falhas antes da página blocked.',  type: 'number' },
    lockMs:         { label: 'Cooldown Interno (ms)',          desc: 'Back-pressure por IP após bloqueio.', type: 'number' },
    hackedAttempts: { label: 'Tentativas até /hacked',        desc: 'Deve ser > Máx. Tentativas.',  type: 'number' },
    prankAttempts:  { label: 'Tentativas até Prank',          desc: 'Deve ser > Tentativas /hacked.', type: 'number' },
    prankUrl:       { label: 'URL do Prank',            desc: 'URL de redirect para IPs bloqueados.', type: 'text' },
    trustProxy:     { label: 'Confiar em Proxy (X-Forwarded-For)', desc: 'Ativar em Render, Railway, Nginx.', type: 'bool' },
    disableIpBinding: { label: 'Desativar IP Binding', desc: 'IP dinâmico ou múltiplos proxies.', type: 'bool' },
    forceHttps:     { label: 'Forçar HTTPS',           desc: 'Redirecionar HTTP → HTTPS.',    type: 'bool' },
  },
  'Execução': {
    commandTimeoutMs: { label: 'Timeout Comando (ms)',  desc: 'Timeout de cada execução.',         type: 'number' },
    maxOutputBytes:   { label: 'Máx. Output (bytes)',   desc: '512000 = 500 KB.',                  type: 'number' },
    legacyCompat:     { label: 'Compatibilidade Legada', desc: 'Habilita rota /send do legado.',  type: 'bool' },
  },
  'TLS / HTTPS': {
    tlsKeyPath:       { label: 'Caminho da Chave TLS',  desc: 'Relativo a security/certificates/', type: 'text' },
    tlsCertPath:      { label: 'Caminho do Certificado', desc: 'Relativo a security/certificates/', type: 'text' },
    tlsCiphers:       { label: 'Cipher Suite TLS',       desc: 'Deixe vazio para usar o padrão seguro.', type: 'text' },
  },
  'Sessão': {
    irisConfigPath:   { label: 'Caminho do config.json', desc: 'Para edição via painel Config.',  type: 'text' },
    disableIpBinding: { label: 'Desativar IP Binding',   desc: 'Use em IPs dinâmicos / multi-proxy.', type: 'bool' },
    signingKey:       { label: 'Chave de Assinatura HMAC', desc: 'Deixe vazio: herda secretKey.',  type: 'text' },
  },
};

// Helpers

function getNestedValue(obj, dotKey) {
  return dotKey.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

const isUnsafeKey = (key) => key === '__proto__' || key === 'constructor' || key === 'prototype';

function setNestedValue(obj, dotKey, value) {
  const keys = dotKey.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (isUnsafeKey(k)) return;
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
    cur = cur[k];
  }
  const last = keys[keys.length - 1];
  if (!isUnsafeKey(last)) cur[last] = value;
}

// Classe principal

class IrisConfigClient {
  #irisConfig     = {};
  #terminalConfig = {};
  #activeTab      = 'iris';
  #editor         = null;
  #loading        = null;
  #errEl          = null;
  #toast          = null;
  #toastTimer     = 0;

  init() {
    this.#editor  = document.getElementById('cfg-editor');
    this.#loading = document.getElementById('cfg-loading');
    this.#errEl   = document.getElementById('cfg-error');
    this.#toast   = document.getElementById('cfg-toast');

    document.getElementById('btn-save')?.addEventListener('click',   () => void this.#save());
    document.getElementById('btn-reload')?.addEventListener('click', () => void this.#loadAll());
    document.getElementById('btn-logout')?.addEventListener('click', () => void this.#logout());

    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        this.#activeTab = tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
      });
    });

    void this.#loadAll();
  }

  async #loadAll() {
    this.#showLoading('Carregando configuração…');
    const [irisOk, termOk] = await Promise.all([this.#loadIris(), this.#loadTerminal()]);
    if (!irisOk && !termOk) return; // errors already shown
    this.#render();
  }

  async #loadIris() {
    try {
      const res = await fetch('/api/iris-config');
      if (res.status === 401) { this.#showErr('Não autorizado. Faça login novamente.'); return false; }
      if (res.status === 503) {
        // irisConfigPath não configurado - mostra aba de terminal apenas
        this.#irisConfig = {};
        return true;
      }
      if (!res.ok) { this.#showErr(`Erro ao carregar config da Íris: ${res.status}`); return false; }
      const { config } = await res.json();
      this.#irisConfig = config ?? {};
      return true;
    } catch { this.#showErr('Erro de rede ao carregar config da Íris.'); return false; }
  }

  async #loadTerminal() {
    try {
      const res = await fetch('/api/config');
      if (res.status === 401) { this.#showErr('Não autorizado.'); return false; }
      if (!res.ok) return false;
      const { config } = await res.json();
      this.#terminalConfig = config ?? {};
      return true;
    } catch { return false; }
  }

  #render() {
    if (!this.#editor) return;
    this.#loading?.style.setProperty('display', 'none');
    if (this.#errEl) this.#errEl.style.display = 'none';
    this.#editor.style.display = 'block';

    this.#renderTab('tab-iris',      IRIS_SECTIONS,     this.#irisConfig);
    this.#renderTab('tab-terminal',  TERMINAL_SECTIONS, this.#terminalConfig);
  }

  #renderTab(panelId, sections, data) {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    panel.innerHTML = '';

    if (!data || Object.keys(data).length === 0) {
      panel.innerHTML = '<div style="padding:2rem;color:var(--c-muted);font-size:11px;letter-spacing:2px;">Configuração não disponível.</div>';
      return;
    }

    for (const [sectionName, fields] of Object.entries(sections)) {
      const title = document.createElement('div');
      title.className = 'section-title';
      title.textContent = `// ${sectionName}`;
      panel.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'cfg-grid';

      for (const [key, meta] of Object.entries(fields)) {
        const value = getNestedValue(data, key);
        if (value === undefined) continue;
        grid.appendChild(this.#buildField(key, value, meta));
      }

      panel.appendChild(grid);
    }
  }

  #buildField(key, value, meta) {
    const wrap = document.createElement('div');
    wrap.className = 'cfg-field';

    const label = document.createElement('label');
    label.textContent = meta.label || key;
    label.htmlFor = `cfg-${key.replace(/\./g, '_')}`;
    wrap.appendChild(label);

    if (meta.desc) {
      const desc = document.createElement('div');
      desc.className = 'field-desc';
      desc.textContent = meta.desc;
      wrap.appendChild(desc);
    }

    const id = `cfg-${key.replace(/\./g, '_')}`;

    if (meta.type === 'bool') {
      const tw  = document.createElement('div');
      tw.className = 'toggle-wrap';
      const lbl = document.createElement('label');
      lbl.className = 'toggle';
      const inp = document.createElement('input');
      inp.type = 'checkbox'; inp.id = id;
      inp.dataset.key = key; inp.checked = Boolean(value);
      const slider = document.createElement('span');
      slider.className = 'toggle-slider';
      lbl.appendChild(inp); lbl.appendChild(slider);
      const tv = document.createElement('span');
      tv.className = 'toggle-val';
      tv.textContent = inp.checked ? 'ON' : 'OFF';
      inp.addEventListener('change', () => { tv.textContent = inp.checked ? 'ON' : 'OFF'; });
      tw.appendChild(lbl); tw.appendChild(tv);
      wrap.appendChild(tw);

    } else if (meta.type === 'select') {
      const sel = document.createElement('select');
      sel.id = id; sel.dataset.key = key;
      for (const opt of (meta.options ?? [])) {
        const o = document.createElement('option');
        o.value = opt; o.textContent = opt;
        if (String(value) === opt) o.selected = true;
        sel.appendChild(o);
      }
      wrap.appendChild(sel);

    } else if (meta.type === 'array') {
      const ta = document.createElement('textarea');
      ta.id = id; ta.dataset.key = key; ta.dataset.isArray = 'true';
      ta.value = Array.isArray(value) ? value.join('\n') : String(value ?? '');
      wrap.appendChild(ta);
      const hint = document.createElement('div');
      hint.className = 'array-hint';
      hint.textContent = 'Um valor por linha.';
      wrap.appendChild(hint);

    } else if (meta.type === 'textarea') {
      const ta = document.createElement('textarea');
      ta.id = id; ta.dataset.key = key;
      ta.value = String(value ?? '');
      wrap.appendChild(ta);

    } else if (meta.type === 'number') {
      const inp = document.createElement('input');
      inp.type = 'number'; inp.id = id; inp.dataset.key = key;
      inp.value = String(value ?? '');
      wrap.appendChild(inp);

    } else {
      const inp = document.createElement('input');
      inp.type = 'text'; inp.id = id; inp.dataset.key = key;
      inp.value = String(value ?? '');
      wrap.appendChild(inp);
    }

    return wrap;
  }

  #collectPatch(panelId) {
    const panel = document.getElementById(panelId);
    if (!panel) return {};
    const patch = {};
    panel.querySelectorAll('[data-key]').forEach(el => {
      const key = el.dataset.key;
      if (!key) return;
      let val;
      if (el instanceof HTMLInputElement && el.type === 'checkbox') {
        val = el.checked;
      } else if (el instanceof HTMLTextAreaElement && el.dataset.isArray === 'true') {
        val = el.value.split('\n').map(s => s.trim()).filter(Boolean);
      } else if (el instanceof HTMLInputElement && el.type === 'number') {
        val = Number(el.value);
      } else {
        val = el.value;
      }
      setNestedValue(patch, key, val);
    });
    return patch;
  }

  async #save() {
    const notice = document.getElementById('notice-ok');

    if (this.#activeTab === 'iris') {
      const patch = this.#collectPatch('tab-iris');
      try {
        const res = await fetch('/api/iris-config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          this.#notify('✓ Config da Íris salva em disco.', false);
          if (notice) notice.style.display = 'block';
        } else {
          const body = await res.json().catch(() => ({}));
          this.#notify(`✗ ${body.error ?? 'Falha ao salvar.'}`, true);
        }
      } catch { this.#notify('✗ Erro de rede.', true); }

    } else {
      const patch = this.#collectPatch('tab-terminal');
      try {
        const res = await fetch('/api/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          this.#notify('✓ Config do Terminal atualizada em memória.', false);
        } else {
          this.#notify('✗ Falha ao salvar.', true);
        }
      } catch { this.#notify('✗ Erro de rede.', true); }
    }
  }

  #notify(msg, isErr) {
    if (!this.#toast) return;
    this.#toast.textContent = msg;
    this.#toast.className = 'visible' + (isErr ? ' err' : '');
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => {
      if (this.#toast) this.#toast.className = '';
    }, 3500);
  }

  #showLoading(msg) {
    if (this.#loading) { this.#loading.style.display = 'block'; this.#loading.textContent = msg; }
    if (this.#errEl)   this.#errEl.style.display = 'none';
    if (this.#editor)  this.#editor.style.display = 'none';
  }

  #showErr(msg) {
    if (this.#loading) this.#loading.style.display = 'none';
    if (this.#errEl)   { this.#errEl.style.display = 'block'; this.#errEl.textContent = msg; }
  }

  async #logout() {
    try { await fetch('/logout', { method: 'POST' }); } catch { /* ignore */ }
    window.location.href = '/login';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new IrisConfigClient().init());
} else {
  new IrisConfigClient().init();
}
