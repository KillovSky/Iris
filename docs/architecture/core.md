# Íris Core - Arquitetura v2.0 (Coffee)

## Princípio Central: Gateway Universal via Indexer

Todo módulo de lógica (comandos, plugins auxiliares) acessa outros módulos
**exclusivamente** através do `IUniversalIndexer`. Nenhum `import` direto
de lógica entre módulos é permitido fora do kernel/core.

```
Kernel
  └── IndexerPlugin (iris/indexer)          ← gateway universal
        ├── load(name)   → comandos (async, LRU + CircuitBreaker)
        ├── service<T>() → outros plugins (sync, via ServiceRegistry)
        └── util<T>()    → utilitários pré-carregados (sync, sem I/O)
```

## Camadas

```
contracts/          → interfaces puras (zero implementação)
core/               → Kernel + EventBus (sem deps externas)
infrastructure/     → implementações concretas (SQLite, console, etc.)
plugins/            → funcionalidades (indexer, sql, session, groups…)
  └── indexer/      → gateway universal + LRU cache + CircuitBreaker
modules/commands/   → comandos de usuário (carregados pelo indexer)
utils/modules/      → utilitários pré-carregados (colors, arrays, etc.)
scripts/            → ferramentas de linha de comando (bash)
Tutorial/           → templates e guias para desenvolvedores
```

## Diagrama de Dependências

```
┌─────────────────────────────────────────────────────────┐
│ commands/ (módulos de usuário)                          │
├─────────────────────────────────────────────────────────┤
│ plugins/ (funcionalidades: terminal, session, groups…)  │
├─────────────────────────────────────────────────────────┤
│ infrastructure/ (SQLite, ConsoleLogger, MemoryCache…)   │
├─────────────────────────────────────────────────────────┤
│ contracts/ (ILogger, IDatabase, ICache, IPlugin…)       │
├─────────────────────────────────────────────────────────┤
│ core/ (Kernel, EventBus - sem deps externas)            │
└─────────────────────────────────────────────────────────┘
```

A seta é sempre para baixo. Nenhuma camada importa de camadas acima dela.

## Plugins Registrados

| Plugin                  | Dependências                             | Papel                                    |
|-------------------------|------------------------------------------|------------------------------------------|
| `iris/launcher`         | -                                        | Bootstrap e entry point                  |
| `iris/health`           | -                                        | Heartbeat e métricas                     |
| `iris/update-checker`   | -                                        | Verificação de novas versões no GitHub   |
| `iris/safe-boot`        | -                                        | Detecta desligamentos abruptos           |
| `iris/watchdog`         | -                                        | Monitoramento de saúde do processo       |
| `iris/sql`              | -                                        | Repositórios SQLite (leveling, bank…)   |
| `iris/indexer`          | `iris/sql`                               | Gateway universal (LRU + CircuitBreaker) |
| `iris/dynamic-commands` | -                                        | Comandos dirigidos por JSON (hot-reload) |
| `iris/permissions`      | `iris/sql`                               | Controle de acesso por JID               |
| `iris/session`          | `iris/indexer`                           | Conexão WhatsApp via Baileys             |
| `iris/connection`       | `iris/session`                           | Reconexão e QR code                      |
| `iris/antispam`         | `iris/session`, `iris/sql`               | Flood control por JID                    |
| `iris/message-guard`    | `iris/session`                           | Filtro de mensagens (tipo, mídia…)       |
| `iris/leveling`         | `iris/sql`                               | Sistema de XP e rank                     |
| `iris/groups`           | `iris/session`, `iris/sql`               | Metadados e eventos de grupo             |
| `iris/backup`           | `iris/sql`                               | Backups automáticos do banco SQLite      |
| `iris/cep`              | -                                        | Motor de processamento de eventos (CEP)  |
| `iris/dialogue`         | `iris/sql`                               | Respostas automáticas por padrão de texto|
| `iris/events`           | `iris/sql`                               | Sistema de raridades e eventos aleatórios|
| `iris/game-listener`    | `iris/session`                           | Delegação de eventos de jogo             |
| `iris/media`            | -                                        | Processamento de mídias via sharp        |
| `iris/messaging`        | `iris/session`, `iris/indexer`           | Dispatcher de mensagens/comandos         |
| `iris/scheduler`        | `iris/sql`                               | Tarefas periódicas (lembretes, cron…)   |
| `iris/shell`            | -                                        | Execução de shell com allowlist          |
| `iris/terminal`         | `iris/shell`                             | Terminal web (HTTP + Socket.IO + modos)  |
| `iris/reload`           | `iris/indexer`                           | Recarga de plugins em runtime            |

## Modos de Execução do Terminal

```
CommandExecutionService
  ├── mode: shell   → auto-detecta SO (bash / git-bash / pwsh / cmd)
  ├── mode: node    → vm.Script no contexto da Íris (REPL persistente)
  └── mode: repl    → spawn de qualquer interpretador (python3, ruby, lua…)
```

## Comandos Dinâmicos (sem TypeScript)

O plugin `iris/dynamic-commands` lê `databases/dynamic-commands.json` e
registra automaticamente comandos de resposta simples. Relido a cada 30s.

```json
[{ "command": "oi", "aliases": ["hey"], "reply": "Olá, {{user}}! 👋", "enabled": true }]
```

## Rate Limiting Progressivo do Terminal

```
tentativas < maxAttempts (6)     → ok      → login normal
tentativas ≥ maxAttempts (6)     → blocked → redirect /blocked
tentativas ≥ hackedAttempts (10) → hacked  → redirect /hacked
tentativas ≥ prankAttempts (15)  → prank   → redirect prankUrl
```

## Estrutura da Pasta scripts/

```
scripts/
├── Toolbox.sh              ← menu interativo principal
├── options/
│   ├── start.sh            ← normal | dev | hide | pm2hide | pm2show | autoreboot
│   ├── stop.sh             ← node | pm2 (cross-platform)
│   ├── modules.sh          ← install | update | clean
│   ├── build.sh            ← compilação TypeScript
│   ├── typecheck.sh        ← verificação de tipos
│   ├── test.sh             ← execução de testes
│   ├── disconnect.sh       ← remove sessão WhatsApp
│   ├── reinstall.sh        ← git pull + npm install + build
│   ├── pm2.sh              ← instalar/gerenciar PM2
│   ├── requirements.sh     ← instruções por SO
│   └── custom.sh           ← executar comando personalizado
└── others/
    ├── plugins.sh           ← gerenciador de plugins (apt-like)
    ├── menu.sh              ← busca em documentação YAML
    └── hosts.sh             ← verificação de URLs em arquivo
```

## Tutorial/ - Templates para Iniciantes

```
Tutorial/
├── README.md               ← guia geral (explica Indexer, i18n, camadas)
├── meu-comando/            ← template de COMANDO WhatsApp
│   ├── index.ts            ← código com comentários didáticos
│   └── LEIAME.md           ← explicação linha por linha
├── meu-plugin/             ← template de PLUGIN (serviço interno)
│   ├── index.ts
│   └── LEIAME.md
└── minha-funcao/           ← template de UTILITÁRIO puro
    ├── index.ts
    └── LEIAME.md
```

## Convenções de Código

| Camada          | Idioma do código | Idioma dos comentários |
|-----------------|------------------|------------------------|
| Source (`.ts`)  | Inglês (EN-US)   | Português (PT-BR)      |
| Documentação    | -                | Português (PT-BR)      |
| Strings de UI   | via i18n keys    | -                      |
| Config keys     | Inglês (EN-US)   | -                      |
