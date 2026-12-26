# Arquitetura do Projeto

> Documentação técnica da arquitetura Íris Core 2.0.0 *Coffee*.

## Sumário

1. [Princípio Central](#princípio-central)
2. [Camadas do Sistema](#camadas-do-sistema)
3. [Diagrama de Dependências](#diagrama-de-dependências)
4. [Gateway Universal Indexer](#gateway-universal-indexer)
5. [Plugins Registrados](#plugins-registrados)
6. [Sistema de Eventos](#sistema-de-eventos)
7. [Ciclo de Vida dos Plugins](#ciclo-de-vida-dos-plugins)
8. [Modos do Terminal](#modos-do-terminal)
9. [Rate Limiting do Terminal](#rate-limiting-do-terminal)
10. [Comandos Dinâmicos](#comandos-dinâmicos)

---

## Princípio Central

> **Todo módulo de lógica acessa outros módulos exclusivamente através do `IUniversalIndexer`.**

Nenhum `import` direto de lógica entre módulos é permitido fora do kernel/core. Com isso:

- os módulos ficam desacoplados, já que só conhecem contratos;
- qualquer módulo pode ser substituído por um mock nos testes;
- novas funcionalidades entram sem alterar o código existente.

Os plugins rodam no mesmo processo do núcleo. A separação é de organização do
código, não um isolamento de segurança.

---

## Camadas do Sistema

```
┌─────────────────────────────────────────────────────────┐
│  modules/commands/   (comandos de usuário)              │
├─────────────────────────────────────────────────────────┤
│  plugins/            (funcionalidades com ciclo)        │
│    └── indexer/      (gateway universal)                │
├─────────────────────────────────────────────────────────┤
│  infrastructure/     (implementações concretas)         │
├─────────────────────────────────────────────────────────┤
│  contracts/          (interfaces puras, zero impl.)     │
├─────────────────────────────────────────────────────────┤
│  core/               (Kernel + EventBus)                │
└─────────────────────────────────────────────────────────┘
```

**A seta é sempre para baixo.** Nenhuma camada importa de camadas acima dela.

### Responsabilidades de cada camada

| Camada | Responsabilidade | Dependências externas |
|--------|-----------------|----------------------|
| `core/` | Kernel, EventBus, tipos de erro | **Nenhuma** |
| `contracts/` | Interfaces, tipos, contratos | Nenhuma |
| `infrastructure/` | SQLite, logger, cache em memória | `better-sqlite3` |
| `plugins/` | Funcionalidades com ciclo de vida | Via contratos |
| `modules/commands/` | Comandos de usuário | Via Indexer |
| `utils/modules/` | Utilitários síncronos pré-carregados | Nenhuma |

---

## Diagrama de Dependências

```
Kernel
  └── IndexerPlugin (iris/indexer)          ← gateway universal
        ├── load(name)   → comandos (async, LRU + CircuitBreaker)
        ├── service<T>() → outros plugins (sync, ServiceRegistry)
        └── util<T>()    → utilitários pré-carregados (sync)
```

### Inicialização (Algoritmo de Kahn)

O Kernel resolve dependências via **topological sort (Kahn)**:

1. Cada plugin declara suas `dependencies` no `meta`
2. O Kernel constrói o grafo de dependências
3. Plugins são inicializados na ordem correta
4. Ciclos de dependência são detectados e rejeitados com erro claro

---

## Gateway Universal Indexer

O `iris/indexer` é o coração da arquitetura. Ele oferece três métodos:

### `indexer.load(name)` - Assíncrono

Carrega comandos com:
- **LRU Cache** - módulos recentes ficam em memória
- **CircuitBreaker** - falhas repetidas abrem o circuito, evitando cascata
- **Lazy loading** - módulo só é carregado quando necessário

```typescript
const chess = await ctx.indexer.load('chess');
await chess.handler(ctx);
```

### `indexer.service<T>(id)` - Síncrono

Acessa plugins registrados no `ServiceRegistry`:

```typescript
const sql     = ctx.indexer.service<ISql>('iris/sql');
const session = ctx.indexer.service<ISession>('iris/session');
const perms   = ctx.indexer.service<IPermissions>('iris/permissions');
```

### `indexer.util<T>(name)` - Síncrono

Acessa utilitários pré-carregados (sem I/O):

```typescript
const arrays  = ctx.indexer.util<ArraysModule>('arrays');
const numbers = ctx.indexer.util<NumbersModule>('numbers');
const strings = ctx.indexer.util<StringsModule>('strings');
```

---

## Plugins Registrados

| Plugin | Dependências | Papel |
|--------|-------------|-------|
| `iris/launcher` | - | Bootstrap e entry point |
| `iris/health` | - | Heartbeat e métricas |
| `iris/update-checker` | - | Verifica novas versões no GitHub |
| `iris/safe-boot` | - | Detecta desligamentos abruptos |
| `iris/watchdog` | - | Heartbeat, alertas e reinício sob supervisor |
| `iris/sql` | - | Wrapper SQLite com repositórios tipados |
| `iris/indexer` | `iris/sql` | Gateway universal (LRU + CircuitBreaker) |
| `iris/dynamic-commands` | - | Comandos via JSON (hot-reload 30s) |
| `iris/permissions` | `iris/sql` | Controle de acesso por JID |
| `iris/session` | `iris/indexer` | Conexão WhatsApp via Baileys |
| `iris/connection` | `iris/session` | Reconexão e QR code |
| `iris/antispam` | `iris/session`, `iris/sql` | Flood control por JID |
| `iris/leveling` | `iris/sql` | Sistema de XP e rank |
| `iris/groups` | `iris/session`, `iris/sql` | Metadados e eventos de grupo |
| `iris/messaging` | `iris/session`, `iris/indexer` | Dispatcher de comandos |
| `iris/shell` | - | Execução de shell com allowlist |
| `iris/terminal` | `iris/shell` | Terminal web (HTTP + Socket.IO + TLS) |
| `iris/reload` | `iris/indexer` | Recarga de plugins em runtime |
| `iris/scheduler` | - | Tarefas periódicas |
| `iris/backup` | `iris/sql` | Backups automáticos SQLite |
| `iris/dialogue` | `iris/sql` | Respostas automáticas tipadas |
| `iris/media` | `iris/session` | Processamento de mídias |
| `iris/ai` | - | IA de texto e imagem (provedores de nuvem e locais) |

---

## Sistema de Eventos

O `EventBus` é o mecanismo de comunicação entre plugins:

```typescript
// Emitir evento
ctx.eventBus.emit('iris/leveling.level_up', {
  userId: 'jid@s.whatsapp.net',
  newLevel: 10,
});

// Escutar evento
const sub = ctx.eventBus.on('iris/session.message', (event) => {
  // processar mensagem
});

// Cancelar no onStop - obrigatório!
sub.unsubscribe();
```

### Eventos principais do sistema

| Evento | Quando |
|--------|--------|
| `iris/system.ready` | Todos os plugins iniciados |
| `iris/system.shutdown` | Antes do desligamento |
| `iris/session.message` | Nova mensagem recebida |
| `iris/session.connected` | Conexão WhatsApp estabelecida |
| `iris/session.disconnected` | Desconexão detectada |
| `iris/leveling.level_up` | Usuário subiu de nível |
| `iris/antispam.blocked` | Usuário bloqueado por spam |
| `iris/terminal.login` | Login no terminal web |

---

## Ciclo de Vida dos Plugins

```
BOOT
  │
  ▼
onInit()    → Registrar no ServiceRegistry, validar config
  │
  ▼
onStart()   → Iniciar timers, subscriptions, conexões
  │
  ▼
[OPERAÇÃO NORMAL]
  │
  ▼
onStop()    → Parar timers, fazer flush, cancelar subscriptions
  │
  ▼
onDispose() → Liberar recursos (conexões, file handles)
```

**Regras do ciclo:**
- `onInit` - síncrono conceptualmente: registrar, validar, nunca processar
- `onStart` - iniciar processamento ativo
- `onStop` - flush e cleanup, sem falhar (mesmo que o plugin tenha erros)
- `onDispose` - limpeza final, deve ser idempotente

---

## Modos do Terminal

O `CommandExecutionService` suporta três modos:

```
CommandExecutionService
  ├── mode: shell   → auto-detecta SO (bash / git-bash / pwsh / cmd)
  ├── mode: node    → vm.Script no contexto da Íris (REPL persistente)
  └── mode: repl    → spawn de qualquer interpretador (python3, ruby, lua…)
```

---

## Rate Limiting do Terminal

```
Tentativas de login fracassadas (dentro da janela rateWindowMs):

< maxAttempts (6)     → stage: ok      → login normal
≥ maxAttempts (6)     → stage: blocked → HTTP 302 → /blocked
≥ hackedAttempts (10) → stage: hacked  → HTTP 302 → /hacked
≥ prankAttempts (15)  → stage: prank   → HTTP 302 → prankUrl
```

O redirecionamento via `HTTP 302` garante que o contador continue crescendo - em versões anteriores, o `HTTP 429` fazia o cliente parar de tentar, impedindo a escalada.

---

## Comandos Dinâmicos

O plugin `iris/dynamic-commands` lê `databases/dynamic-commands.json` e registra comandos de resposta simples sem TypeScript:

```json
[
  {
    "command": "oi",
    "aliases": ["hey", "olá"],
    "reply": "Olá, {{user}}! 👋",
    "enabled": true
  }
]
```

O arquivo é relido automaticamente a cada **30 segundos** - hot-reload sem reiniciar.

---

## Estrutura Completa de Pastas

```
iris/
├── src/
│   ├── bootstrap.ts          ← Ponto de entrada da inicialização
│   ├── index.ts              ← API pública (exports)
│   ├── iris.ts               ← Inicia a Íris (npm start)
│   ├── contracts/            ← Interfaces e tipos (zero implementação)
│   ├── core/                 ← Kernel + EventBus (sem deps externas)
│   ├── infrastructure/       ← SQLite, console logger, memory cache
│   ├── plugins/              ← Todos os plugins com ciclo de vida
│   │   ├── indexer/          ← Gateway universal
│   │   ├── session/          ← Conexão Baileys/WhatsApp
│   │   ├── terminal/         ← Terminal web
│   │   └── ...
│   ├── modules/
│   │   └── commands/         ← Comandos de usuário
│   ├── utils/
│   │   └── modules/          ← Utilitários síncronos (arrays, strings...)
│   ├── config/               ← Schema e validação de configuração
│   └── types/                ← Tipos globais
├── databases/                ← Dados persistentes (SQLite, config, etc)
├── locales/                  ← Arquivos i18n (pt-BR.json, en-US.json)
├── scripts/                  ← Ferramentas de linha de comando (bash) e i18n (python)
├── Tutorial/                 ← Templates para desenvolvedores
├── docs/                     ← Documentação técnica
│   ├── architecture/         ← Referência técnica (core, CEP, plugin terminal)
│   └── wiki/                 ← Fonte desta Wiki
└── tests/                    ← Suite de testes
```

---

> Pronto para construir? Veja o [[Guia de Desenvolvimento|Desenvolvimento]].
