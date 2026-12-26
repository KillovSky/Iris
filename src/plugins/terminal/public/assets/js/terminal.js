/** Íris Terminal - Client */

'use strict';

const LOG_LEVEL_RE  = /^\[(LOG|WARN|ERROR|INFO|DEBUG)\]/;
const LEVEL_CLASS   = { LOG: 'line-out', INFO: 'line-out', WARN: 'line-warn', ERROR: 'line-err', DEBUG: 'line-muted' };
const PROMPT_BY_MODE = { shell: 'shell@iris:~$', node: 'node@iris >', repl: 'repl@iris >' };

class IrisTerminalClient {
  // Elementos DOM
  #output      = null;
  #input       = null;
  #sendBtn     = null;
  #status      = null;
  #logoutBtn   = null;
  #clearBtn    = null;
  #prompt      = null;
  #shellLabel  = null;
  #replBinWrap = null;
  #replBin     = null;
  /** Container para o campo de input interativo (stdin inline). */
  #stdinWrap   = null;
  #stdinInput  = null;
  #stdinSend   = null;

  // Estado
  #socket      = null;
  #history     = [];
  #historyIdx  = -1;
  #mode        = 'shell';
  /** PID do processo ativo em streaming (null quando livre). */
  #activePid   = null;
  /** Flag: aguardando resultado do processo. */
  #busy        = false;

  init() {
    this.#output      = document.getElementById('terminal-output');
    this.#input       = document.getElementById('terminal-input');
    this.#sendBtn     = document.getElementById('terminal-send');
    this.#status      = document.getElementById('terminal-status');
    this.#logoutBtn   = document.getElementById('terminal-logout');
    this.#clearBtn    = document.getElementById('terminal-clear');
    this.#prompt      = document.getElementById('terminal-prompt');
    this.#shellLabel  = document.getElementById('shell-label');
    this.#replBinWrap = document.getElementById('repl-bin-wrap');
    this.#replBin     = document.getElementById('repl-bin');
    this.#stdinWrap   = document.getElementById('stdin-wrap');
    this.#stdinInput  = document.getElementById('stdin-input');
    this.#stdinSend   = document.getElementById('stdin-send');

    if (!this.#output || !this.#input || !this.#sendBtn) return;

    // Tabs de modo
    document.querySelectorAll('.mode-tab').forEach(btn => {
      btn.addEventListener('click', () => this.#setMode(btn.dataset.mode));
    });

    // Botões principais
    this.#sendBtn.addEventListener('click',   () => void this.#send());
    this.#clearBtn?.addEventListener('click', () => this.#clear());
    this.#logoutBtn?.addEventListener('click', () => void this.#logout());

    // Stdin interativo
    this.#stdinSend?.addEventListener('click', () => void this.#sendStdin());
    this.#stdinInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); void this.#sendStdin(); }
    });

    // Atalhos de teclado no campo principal
    this.#input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void this.#send(); return; }
      if (e.key === 'ArrowUp')   { e.preventDefault(); this.#navHistory(-1); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); this.#navHistory(+1); return; }
    });
    this.#input.addEventListener('input', () => this.#resize());

    // Atalhos globais
    document.addEventListener('keydown', e => {
      // Ctrl+L: limpar terminal
      if (e.ctrlKey && e.key === 'l') { e.preventDefault(); this.#clear(); return; }
      // Ctrl+C: kill do processo ativo
      if (e.ctrlKey && e.key === 'c' && this.#activePid !== null) {
        e.preventDefault();
        this.#killActive();
        return;
      }
    });

    // Hamburger mobile
    document.getElementById('btn-hamburger')?.addEventListener('click', () => {
      document.getElementById('main-nav')?.classList.toggle('nav-open');
    });

    this.#loadShellInfo();
    this.#connect();
  }

  // Conexão Socket.IO

  #connect() {
    this.#socket = io({ path: '/socket.io', reconnectionDelay: 2000 });

    this.#socket.on('connect',       ()     => this.#setStatus('online',  'ONLINE'));
    this.#socket.on('disconnect',    ()     => this.#setStatus('offline', 'OFFLINE'));
    this.#socket.on('connect_error', ()     => this.#setStatus('error',   'ERRO'));

    // Histórico de logs ao reconectar
    this.#socket.on('history', (lines) => {
      lines.forEach(l => this.#printLog(l));
    });

    // Log do sistema em tempo real
    this.#socket.on('log', (line) => this.#printLog(line));

    // Streaming de chunks
    this.#socket.on('chunk', (chunk) => this.#handleChunk(chunk));

    // Resultado final (processo encerrou)
    this.#socket.on('result', (result) => this.#handleResult(result));
  }

  // Handlers de eventos

  /**
   * Processa um chunk de saída em streaming.
   * @param {{ type: string, data: string, exitCode?: number, pid?: number, mode: string }} chunk
   */
  #handleChunk(chunk) {
    // Guardar PID do processo ativo para poder matar via Ctrl+C
    if (chunk.pid !== undefined && chunk.pid !== null && chunk.type !== 'exit') {
      this.#activePid = chunk.pid;
    }

    switch (chunk.type) {
      case 'out':
        // Streaming de stdout - exibir imediatamente
        this.#appendText(chunk.data, 'line-out');
        break;

      case 'err':
        // Streaming de stderr
        this.#appendText(chunk.data, 'line-err');
        break;

      case 'prompt':
        // O processo aguarda input do usuário - exibir o prompt e mostrar campo stdin
        this.#appendText(chunk.data, 'line-prompt');
        this.#showStdinField(chunk.pid);
        break;

      case 'exit':
        // Processo encerrou - esconder campo stdin e liberar o terminal
        this.#hideStdinField();
        this.#activePid = null;
        break;

      default:
        this.#appendText(chunk.data, 'line-out');
    }
  }

  /** @param {{ ok: boolean, stdout: string, stderr: string, exitCode: number }} result */
  #handleResult(result) {
    // O resultado final chega após todos os chunks - apenas libera o botão
    // (o conteúdo já foi exibido via streaming de chunks)
    this.#busy = false;
    this.#activePid = null;
    this.#hideStdinField();

    if (!result.ok && result.exitCode !== 0 && !result.stderr) {
      this.#appendLine(`[exit ${result.exitCode}]`, 'line-muted');
    }

    if (this.#sendBtn) this.#sendBtn.disabled = false;
    this.#input?.focus();
  }

  // Envio de comandos

  async #send() {
    const cmd = this.#input?.value.trim() ?? '';
    if (!cmd || this.#busy) return;

    this.#history.unshift(cmd);
    if (this.#history.length > 200) this.#history.pop();
    this.#historyIdx = -1;

    this.#printCommand(cmd);
    if (this.#input)    this.#input.value = '';
    this.#resize();

    this.#busy = true;
    if (this.#sendBtn) this.#sendBtn.disabled = true;

    const payload = { command: cmd, mode: this.#mode };
    if (this.#mode === 'repl') payload.replBin = this.#replBin?.value.trim() || 'python3';

    this.#socket?.emit('command', payload);
  }

  // Stdin interativo

  /** Exibe o campo de input inline para responder ao processo. */
  #showStdinField(pid) {
    if (!this.#stdinWrap) return;
    this.#stdinWrap.hidden = false;
    if (this.#stdinInput) {
      this.#stdinInput.value = '';
      this.#stdinInput.focus();
      // Guardar PID no dataset para usar no envio
      this.#stdinInput.dataset.pid = String(pid ?? this.#activePid ?? '');
    }
  }

  /** Esconde o campo de input interativo. */
  #hideStdinField() {
    if (!this.#stdinWrap) return;
    this.#stdinWrap.hidden = true;
    if (this.#stdinInput) this.#stdinInput.value = '';
  }

  /** Envia a resposta do usuário ao stdin do processo ativo. */
  async #sendStdin() {
    if (!this.#stdinInput) return;
    const data = this.#stdinInput.value;
    const pid  = parseInt(this.#stdinInput.dataset.pid ?? '', 10);

    // Exibir o que o usuário digitou no terminal
    if (data.trim()) {
      this.#appendLine('> ' + data, 'line-cmd');
    }

    // Enviar ao processo via Socket.IO - inclui \n para simular Enter
    this.#socket?.emit('stdin', { pid: isNaN(pid) ? this.#activePid : pid, data: data + '\n' });

    this.#stdinInput.value = '';
    this.#hideStdinField();
  }

  /** Mata o processo ativo via SIGTERM. */
  #killActive() {
    if (this.#activePid === null) return;
    this.#appendLine(`^C - encerrando processo PID ${this.#activePid}…`, 'line-warn');
    this.#socket?.emit('kill', { pid: this.#activePid });
  }

  // Renderização

  /** Adiciona texto de saída - suporta texto multilinha com streaming. */
  #appendText(text, cls) {
    if (!text) return;
    // Dividir por \n para adicionar spans individuais por linha
    // mas preservar linhas vazias e espaços
    const lines = text.split('\n');
    lines.forEach((line, idx) => {
      // Não adicionar linha vazia no final (o \n do processo já separou)
      if (idx === lines.length - 1 && line === '') return;
      this.#appendLine(line, cls);
    });
  }

  #appendLine(text, cls) {
    if (!this.#output) return;
    const span       = document.createElement('span');
    span.className   = `line ${cls}`;
    span.textContent = text + '\n';
    this.#output.appendChild(span);
    this.#scrollToBottom();
    // Limitar buffer a 5000 linhas para não travar o browser
    while (this.#output.children.length > 5000) {
      this.#output.firstChild?.remove();
    }
  }

  #printLog(line) {
    const m   = LOG_LEVEL_RE.exec(line);
    const cls = m ? (LEVEL_CLASS[m[1]] ?? 'line-out') : 'line-out';
    this.#appendLine(line, cls);
  }

  #printCommand(cmd) {
    const p = PROMPT_BY_MODE[this.#mode] ?? 'iris >';
    this.#appendLine(`${p} ${cmd}`, 'line-cmd');
  }

  #printSystem(msg) {
    this.#appendLine(`// ${msg}`, 'line-muted');
  }

  #scrollToBottom() {
    const container = this.#output?.parentElement;
    if (container) container.scrollTop = container.scrollHeight;
  }

  // Controles

  #clear() {
    if (this.#output) this.#output.innerHTML = '';
    this.#printSystem('Terminal limpo. (Ctrl+L)');
  }

  #setMode(mode) {
    if (!mode) return;
    this.#mode = mode;
    document.querySelectorAll('.mode-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.mode === mode),
    );
    if (this.#prompt)     this.#prompt.textContent     = PROMPT_BY_MODE[mode] ?? 'iris >';
    if (this.#replBinWrap) this.#replBinWrap.hidden    = mode !== 'repl';
    const desc = {
      shell: 'Shell do SO - streaming + stdin interativo',
      node:  'Node.js no contexto da Íris - REPL persistente',
      repl:  'Interpretador externo - streaming + stdin interativo',
    };
    this.#printSystem(`Modo: ${mode.toUpperCase()} - ${desc[mode] ?? ''}`);
  }

  #navHistory(dir) {
    const newIdx = this.#historyIdx + dir;
    if (newIdx < -1 || newIdx >= this.#history.length) return;
    this.#historyIdx      = newIdx;
    if (this.#input) {
      this.#input.value   = newIdx === -1 ? '' : (this.#history[newIdx] ?? '');
      this.#resize();
    }
  }

  #resize() {
    if (!this.#input) return;
    this.#input.style.height = 'auto';
    this.#input.style.height = Math.min(this.#input.scrollHeight, 200) + 'px';
  }

  #setStatus(state, label) {
    if (!this.#status) return;
    this.#status.className = `status-badge status-${state}`;
    const txt = this.#status.querySelector('.status-text');
    if (txt) txt.textContent = label;
  }

  async #loadShellInfo() {
    try {
      const r = await fetch('/api/shell-info');
      if (!r.ok) return;
      const d = await r.json();
      if (this.#shellLabel) {
        this.#shellLabel.textContent = `[${d.shell?.label ?? d.shell?.platform ?? ''}]`;
      }
    } catch { /* silencioso */ }
  }

  async #logout() {
    await fetch('/logout', { method: 'POST' });
    window.location.href = '/login';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new IrisTerminalClient().init());
} else {
  new IrisTerminalClient().init();
}
