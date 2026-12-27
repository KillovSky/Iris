/** Íris Terminal - Login Client */

'use strict';

// Constantes

/** Tempo máximo para detectar o IP externo antes de continuar sem ele. */
const IP_DETECT_TIMEOUT_MS = 10000;

/** URL do serviço de IP externo - chamado pelo browser, nunca pelo servidor. */
const IPIFY_URL = 'https://api.ipify.org/?format=json';

// Cliente de Login

class IrisLoginClient {
  /** @type {HTMLInputElement|null} */
  #username = null;
  /** @type {HTMLInputElement|null} */
  #password = null;
  /** @type {HTMLButtonElement|null} */
  #toggle = null;
  /** @type {HTMLButtonElement|null} */
  #submit = null;
  /** @type {HTMLButtonElement|null} */
  #forgot = null;
  /** @type {HTMLElement|null} */
  #error = null;
  /** @type {HTMLElement|null} */
  #ipStatus = null;

  /** IP externo detectado pelo browser via ipify.org. */
  #clientIp = '';
  /** Indica se a detecção de IP já foi tentada. */
  #ipResolved = false;

  init() {
    this.#username = /** @type {HTMLInputElement} */ (document.getElementById('username'));
    this.#password = /** @type {HTMLInputElement} */ (document.getElementById('password'));
    this.#toggle   = /** @type {HTMLButtonElement} */ (document.getElementById('toggle-password'));
    this.#submit   = /** @type {HTMLButtonElement} */ (document.getElementById('login-submit'));
    this.#forgot   = /** @type {HTMLButtonElement} */ (document.getElementById('forgot-password'));
    this.#error    = document.getElementById('login-error');
    this.#ipStatus = document.getElementById('ip-status');

    if (!this.#username || !this.#password || !this.#submit) {
      console.error('[IrisLogin] Elementos obrigatórios não encontrados no DOM.');
      return;
    }

    this.#toggle?.addEventListener('click', () => this.#togglePassword());
    this.#submit.addEventListener('click',  () => void this.#handleSubmit());
    this.#forgot?.addEventListener('click', () => this.#showForgot());

    // Enter na senha submete o formulário
    this.#password.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void this.#handleSubmit();
      }
    });

    // Detectar IP externo em background assim que a página carrega.
    // O browser acessa ipify.org diretamente - a Íris nunca faz essa chamada.
    void this.#detectExternalIp();
  }

  // Detecção de IP (browser → ipify.org, nunca servidor → ipify)

  async #detectExternalIp() {
    this.#updateIpStatus('detecting');
    try {
      const controller = new AbortController();
      const timer      = setTimeout(() => controller.abort(), IP_DETECT_TIMEOUT_MS);

      const res  = await fetch(IPIFY_URL, { signal: controller.signal });
      clearTimeout(timer);

      if (res.ok) {
        const data = /** @type {{ ip?: string }} */ (await res.json());
        if (typeof data.ip === 'string' && data.ip.length > 0) {
          this.#clientIp = data.ip;
          this.#updateIpStatus('ok', data.ip);
        }
      }
    } catch {
      // Timeout ou erro de rede - continuar sem IP binding
      // O servidor usará o IP que ele enxerga (pode ser IP do proxy)
      this.#updateIpStatus('unavailable');
    } finally {
      this.#ipResolved = true;
    }
  }

  /** @param {'detecting'|'ok'|'unavailable'} state @param {string} [ip] */
  #updateIpStatus(state, ip) {
    if (!this.#ipStatus) return;
    const msgs = {
      detecting:   '🔍 Detectando IP externo…',
      ok:          `✅ IP detectado: ${ip ?? ''}`,
      unavailable: '⚠️ IP não detectado - sessão pode ser menos estável',
    };
    this.#ipStatus.textContent = msgs[state] ?? '';
    this.#ipStatus.className   = `ip-status ip-status-${state}`;
  }

  // Submit

  async #handleSubmit() {
    const username = this.#username?.value.trim() ?? '';
    const password = this.#password?.value ?? '';

    if (!username || !password) {
      this.#showError('Preencha usuário e senha.');
      return;
    }

    // Aguardar detecção de IP se ainda não concluiu (máx 1s extra)
    if (!this.#ipResolved) {
      await new Promise(r => setTimeout(r, Math.min(1000, IP_DETECT_TIMEOUT_MS)));
    }

    this.#setLoading(true);
    this.#hideError();

    try {
      const response = await fetch('/login', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        // Enviamos o clientIp detectado pelo browser para IP binding correto.
        // Se vazio, o servidor usa o IP que ele enxerga na conexão.
        body:    JSON.stringify({ username, password, clientIp: this.#clientIp }),
        // redirect: 'manual' garante que não seguimos redirects 302 silenciosamente.
        // O servidor retorna JSON com { stage } e o cliente faz o redirect.
        redirect: 'manual',
      });

      // Opaque response (redirect manual) - o servidor não deve mais enviar 302
      // para este endpoint, mas mantemos o fallback por segurança
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        const loc = response.headers.get('location') ?? '/blocked';
        window.location.href = loc;
        return;
      }

      // Tentar parsear JSON - pode falhar se a resposta for HTML (edge case)
      let data = /** @type {{ ok?: boolean, stage?: string, remaining?: number, error?: string }} */ ({});
      try {
        data = await response.json();
      } catch {
        this.#showError('Resposta inesperada do servidor. Tente novamente.');
        return;
      }

      if (response.ok) {
        // Login bem-sucedido - redirecionar para o terminal
        const params   = new URLSearchParams(window.location.search);
        const returnTo = params.get('returnTo');
        // Só aceita destino na mesma origem ("//host" e "/\\host" apontam para fora).
        const target = new URL(returnTo ?? '/terminal', window.location.origin);
        window.location.href = target.origin === window.location.origin ? target.href : '/terminal';
        return;
      }

      // Progressão de estágios - redirecionar no cliente
      // O servidor retorna { stage } no body 401/429.
      // Fazemos o redirect aqui para garantir que o contador de tentativas
      // continue crescendo mesmo que o fetch intercepte redirects HTTP 302.
      if (data.stage === 'prank') {
        // Redirecionar para URL externa de prank (configurável no servidor)
        // Tentamos obter a prankUrl do header Location se vier, senão YouTube
        const prankUrl = response.headers.get('x-prank-url') ?? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
        window.location.href = prankUrl;
        return;
      }
      if (data.stage === 'hacked') {
        window.location.href = '/hacked';
        return;
      }
      if (data.stage === 'blocked') {
        window.location.href = '/blocked';
        return;
      }

      // Login incorreto - exibir tentativas restantes
      const remaining = typeof data.remaining === 'number' ? data.remaining : '?';
      if (remaining === 0 || remaining === '?') {
        this.#showError('Login incorreto. Você será redirecionado em breve…');
        setTimeout(() => { window.location.href = '/blocked'; }, 1500);
      } else {
        this.#showError(`Login incorreto. Tentativas restantes antes do bloqueio: ${remaining}`);
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      this.#showError(isAbort ? 'Tempo esgotado. Verifique a conexão.' : 'Erro de rede. Verifique a conexão.');
    } finally {
      this.#setLoading(false);
    }
  }

  // Utilitários

  #togglePassword() {
    if (!this.#password || !this.#toggle) return;
    const visible            = this.#password.type === 'text';
    this.#password.type      = visible ? 'password' : 'text';
    this.#toggle.textContent = visible ? '👁' : '🙈';
  }

  #showForgot() {
    alert(
      'Se você esqueceu a senha, verifique o arquivo databases/config.json\n' +
      'ou o terminal do servidor onde a Íris está rodando.\n\n' +
      'Campo: secretKey',
    );
  }

  /** @param {string} msg */
  #showError(msg) {
    if (!this.#error) return;
    this.#error.textContent = msg;
    this.#error.hidden      = false;
  }

  #hideError() {
    if (!this.#error) return;
    this.#error.hidden = true;
  }

  /** @param {boolean} loading */
  #setLoading(loading) {
    if (!this.#submit) return;
    this.#submit.disabled    = loading;
    this.#submit.textContent = loading ? 'Aguarde…' : 'Entrar';
  }
}

// Inicializar quando o DOM estiver pronto
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new IrisLoginClient().init());
} else {
  new IrisLoginClient().init();
}
