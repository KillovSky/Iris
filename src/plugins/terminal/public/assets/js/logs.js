'use strict';

const LOG_LEVEL_RE = /^\[(LOG|WARN|ERROR|INFO|DEBUG)\]/;
const LEVEL_CLASS  = { LOG:'lvl-out', INFO:'lvl-info', WARN:'lvl-warn', ERROR:'lvl-err', DEBUG:'lvl-debug' };

class IrisLogsClient {
  #output    = /** @type {HTMLPreElement|null} */ (null);
  #status    = /** @type {HTMLElement|null} */ (null);
  #count     = /** @type {HTMLElement|null} */ (null);
  #search    = /** @type {HTMLInputElement|null} */ (null);
  #lines     = /** @type {HTMLElement[]} */ ([]);
  #activeLevel = 'all';
  #searchVal   = '';

  init() {
    this.#output = /** @type {HTMLPreElement} */ (document.getElementById('logs-output'));
    this.#status = document.getElementById('logs-status');
    this.#count  = document.getElementById('logs-count');
    this.#search = /** @type {HTMLInputElement} */ (document.getElementById('filter-search'));

    document.getElementById('btn-refresh')?.addEventListener('click',    () => void this.#load());
    document.getElementById('btn-clear-view')?.addEventListener('click', () => this.#clearView());
    document.getElementById('btn-download')?.addEventListener('click',   () => this.#download());
    document.getElementById('btn-logout')?.addEventListener('click',     () => void this.#logout());

    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.#activeLevel = /** @type {HTMLElement} */ (btn).dataset['level'] ?? 'all';
        this.#applyFilters();
      });
    });

    this.#search?.addEventListener('input', () => {
      this.#searchVal = this.#search?.value.toLowerCase() ?? '';
      this.#applyFilters();
    });

    void this.#load();
  }

  async #load() {
    if (this.#status) { this.#status.style.display = 'block'; this.#status.textContent = 'Carregando…'; }
    try {
      const res  = await fetch('/api/logs');
      if (!res.ok) { this.#showError('Não autorizado. Faça login novamente.'); return; }
      const data = /** @type {{ ok:boolean, logs:string[] }} */ (await res.json());
      this.#render(data.logs ?? []);
    } catch {
      this.#showError('Erro de rede ao carregar logs.');
    }
  }

  #render(lines) {
    if (!this.#output) return;
    this.#output.textContent = '';
    this.#lines = [];
    if (this.#status) this.#status.style.display = 'none';

    for (const line of lines) {
      const el = document.createElement('span');
      el.className = 'log-line ' + this.#classFor(line);
      el.dataset['text'] = line.toLowerCase();
      el.textContent = line + '\n';
      this.#output.appendChild(el);
      this.#lines.push(el);
    }
    this.#applyFilters();
    this.#output.parentElement?.scrollTo(0, this.#output.parentElement.scrollHeight);
  }

  #classFor(line) {
    const m = LOG_LEVEL_RE.exec(line);
    return m ? (LEVEL_CLASS[m[1]] ?? 'lvl-out') : 'lvl-out';
  }

  #applyFilters() {
    let visible = 0;
    for (const el of this.#lines) {
      const cls     = el.className;
      const lvlOk   = this.#activeLevel === 'all'
        || (this.#activeLevel === 'info'  && (cls.includes('lvl-info')  || cls.includes('lvl-out')))
        || (this.#activeLevel === 'warn'  && cls.includes('lvl-warn'))
        || (this.#activeLevel === 'error' && cls.includes('lvl-err'))
        || (this.#activeLevel === 'debug' && cls.includes('lvl-debug'));
      const txtOk   = !this.#searchVal || (el.dataset['text'] ?? '').includes(this.#searchVal);
      const hide    = !lvlOk || !txtOk;
      el.classList.toggle('hidden', hide);
      if (!hide) visible++;
    }
    if (this.#count) this.#count.textContent = `${visible} / ${this.#lines.length} linhas`;
  }

  #clearView() {
    if (this.#output) this.#output.textContent = '';
    this.#lines = [];
    if (this.#count) this.#count.textContent = '0 linhas';
  }

  #download() {
    const text = this.#lines.map(el => el.textContent ?? '').join('');
    const blob = new Blob([text], { type: 'text/plain' });
    const a    = document.createElement('a');
    a.href     = URL.createObjectURL(blob);
    a.download = `iris-logs-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  #showError(msg) {
    if (this.#status) { this.#status.style.display = 'block'; this.#status.textContent = msg; }
  }

  async #logout() {
    try { await fetch('/logout', { method: 'POST' }); } catch { /* ignore */ }
    window.location.href = '/login';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => new IrisLogsClient().init());
} else {
  new IrisLogsClient().init();
}
