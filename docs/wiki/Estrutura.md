# Estrutura do Projeto

> Mapa completo de arquivos e pastas do repositório Íris Core v2.0.0.

## Raiz do Repositório

```
Iris/
├── src/                    ← Código-fonte TypeScript
├── databases/              ← Dados persistentes e configuração
├── locales/                ← Arquivos de internacionalização
├── scripts/                ← Ferramentas de linha de comando
├── Tutorial/               ← Templates para desenvolvedores
├── docs/                   ← Documentação técnica e wiki
├── tests/                  ← Suite de testes
├── dist/                   ← Build compilado (gerado pelo tsc)
├── package.json            ← Dependências e scripts npm
├── tsconfig.json           ← Configuração TypeScript (ESM)
├── tsconfig.cjs.json       ← Configuração TypeScript (CJS)
├── tsconfig.test.json      ← Configuração TypeScript para testes
├── eslint.config.ts        ← Regras de linting
├── Dockerfile              ← Imagem Docker
├── README.md               ← Página inicial do repositório
├── CHANGELOG.md            ← Histórico de versões
├── CONTRIBUTING.md         ← Guia de contribuição
├── SECURITY.md             ← Política de segurança
└── CODE_OF_CONDUCT.md      ← Código de conduta
```

---

## src/ - Código-Fonte

```
src/
├── bootstrap.ts            ← Orquestra a inicialização de todos os plugins
├── index.ts                ← API pública (exports)
├── iris.ts                 ← Inicia a Íris (npm start)
│
├── contracts/              ← INTERFACES PURAS (zero implementação)
│   ├── index.ts            ← Re-exporta tudo
│   ├── cache.ts            ← ICacheProvider
│   ├── config.ts           ← IConfig
│   ├── database.ts         ← IDatabase
│   ├── event-bus.ts        ← IEventBus
│   ├── i18n.ts             ← I18nProvider
│   ├── logger.ts           ← ILogger
│   └── plugin.ts           ← IPlugin, PluginContext
│
├── core/                   ← Kernel e EventBus (sem dependências externas)
│   ├── index.ts
│   ├── kernel.ts           ← Orquestração de plugins (Kahn sort)
│   ├── event-bus.ts        ← EventBus em memória
│   └── errors.ts           ← Tipos de erro padronizados
│
├── infrastructure/         ← IMPLEMENTAÇÕES CONCRETAS
│   ├── cache/
│   │   └── memory.adapter.ts  ← Cache em memória (padrão)
│   ├── logger/
│   │   └── console.adapter.ts ← Logger de console (padrão)
│   └── database/
│       ├── sqlite.adapter.ts   ← Wrapper better-sqlite3
│       └── node-sqlite.adapter.ts ← Wrapper node:sqlite nativo (Node ≥ 22.5)
│
├── plugins/                ← PLUGINS COM CICLO DE VIDA
│   ├── base-plugin.ts      ← Classe base com lifecycle hooks
│   ├── index.ts            ← Re-exporta todos os plugins
│   │   ├── antispam/           ← Flood control por JID
│   ├── autopilot/          ← Ações automáticas por grupo (opt-in)
│   ├── backup/             ← Backups automáticos SQLite
│   ├── cep/                ← Plugin do motor de processamento de eventos
│   ├── connection/         ← Reconexão e QR code
│   ├── dialogue/           ← Respostas automáticas tipadas
│   ├── dynamic-commands/   ← Comandos via JSON (hot-reload)
│   ├── events/             ← Sistema de raridades e eventos aleatórios
│   ├── game-listener/      ← Delegação de eventos de jogo (tictactoe, chess…)
│   ├── groups/             ← Metadados e eventos de grupo
│   ├── health/             ← Heartbeat e métricas
│   ├── indexer/            ← Gateway Universal (LRU + CircuitBreaker)
│   ├── launcher/           ← Bootstrap e entry point
│   ├── leveling/           ← Sistema de XP e rank
│   ├── media/              ← Processamento de mídias
│   ├── message-guard/      ← Filtro de mensagens (tipo, mídia, blocklist)
│   ├── messaging/          ← Dispatcher de comandos
│   ├── permissions/        ← Controle de acesso por JID
│   ├── reload/             ← Recarga em runtime
│   ├── safe-boot/          ← Detecta desligamentos abruptos
│   ├── scheduler/          ← Tarefas periódicas
│   ├── session/            ← Conexão WhatsApp via Baileys
│   ├── sql/                ← Repositórios SQLite (leveling, bank, etc.)
│   ├── shell/              ← Execução de shell com allowlist
│   ├── terminal/           ← Terminal web (HTTP + Socket.IO + TLS)
│   ├── update-checker/     ← Verifica novas versões no GitHub
│   └── watchdog/           ← Monitoramento de saúde do processo
│
├── modules/
│   └── commands/           ← COMANDOS DE USUÁRIO
│       ├── contracts.ts    ← Tipos compartilhados dos comandos
│       ├── registry.ts     ← Junta os registros por categoria
│       ├── registry/       ← Módulo, aliases e categoria de cada comando
│       ├── category-meta.ts ← Emoji e nome de cada categoria
│       └── <nome>/         ← Um módulo por comando (136 pastas, ex.: ping/, chess/, banco/)
│
├── utils/
│   └── modules/            ← UTILITÁRIOS SÍNCRONOS PRÉ-CARREGADOS
│       ├── arrays.ts       ← Manipulação de arrays
│       ├── colors.ts       ← Manipulação de cores
│       ├── leveling.ts     ← Fórmulas de XP e progressão
│       ├── numbers.ts      ← Formatação de números
│       ├── others.ts       ← Utilitários diversos
│       ├── profile.ts      ← Formatação de perfis
│       ├── regex.ts        ← Padrões regex comuns
│       └── strings.ts      ← Manipulação de strings
│
├── config/
│   ├── schema.ts           ← Schema e validação do config.json
│   ├── index.ts
│   └── service.ts          ← Acesso tipado à configuração
│
└── types/                  ← Tipos globais da aplicação
```

---

## databases/ - Dados Persistentes

```
databases/
├── config.example.json     ← Template de configuração (todos os campos)
├── config.json             ← Sua configuração (só o que difere dos padrões)
├── dynamic-commands.json   ← Comandos dinâmicos sem TypeScript
├── symlinks.json           ← Cache de aliases dos comandos
├── general.db              ← SQLite principal (criado automaticamente)
├── dialogues.db            ← Respostas do bot por idioma (criado automaticamente)
├── extras.db               ← Dados extras dos comandos (criado automaticamente)
└── backups/                ← Backups automáticos (plugin backup)
```

> **Nunca faça commit do `config.json` com credenciais reais!** Adicione ao `.gitignore`.

---

## locales/ - Internacionalização

```
locales/
├── pt-BR.json              ← Textos em Português Brasileiro
└── en-US.json              ← Textos em Inglês (fallback)
```

---

## docs/ - Documentação Técnica

```
docs/
├── README.md               ← Índice da documentação
├── architecture/
│   ├── core.md             ← Arquitetura detalhada (referência técnica)
│   ├── cep.md              ← Detalhes do plugin de CEP
│   └── terminal-plugin.md  ← Documentação do plugin terminal
└── wiki/                   ← Fonte da Wiki (uma página .md por assunto)
    ├── Home.md, _Sidebar.md
    ├── Instalacao-Linux.md, Instalacao-Windows.md,
    │   Instalacao-Termux.md, Instalacao-Universal.md
    ├── Configuracao.md, Comandos.md, Terminal-Web.md, Docker.md
    ├── Arquitetura.md, Estrutura.md, Desenvolvimento.md, Traducao.md, Comandos-Dinamicos.md
    ├── Seguranca.md, FAQ.md, Troubleshooting.md, Atualizando.md
    └── Contribuicao.md, Codigo-de-Conduta.md
    (Changelog.md é gerado a partir do CHANGELOG.md pelo workflow de sync)
```

---

## scripts/ - Ferramentas de Linha de Comando

```
scripts/
├── Toolbox.sh              ← Menu de gerenciamento (usa os scripts de options/)
├── options/                ← Uma opção por arquivo: start, stop, build, doctor...
├── others/                 ← hosts.sh, menu.sh e plugins.sh
├── diagnostics/            ← registry-doctor.ts
├── i18n/                   ← sync_locales.py e translate_locales.py (catálogos de idioma)
├── migrate-legacy-sql.ts   ← Migra os bancos da Íris ESM (1.x)
├── migrate-dialogues.py    ← Importa diálogos de um CSV para o dialogues.db
└── reconcile-user-identities.ts, validate-identity-*.ts  ← Manutenção de identidades
```

Execute com:

```bash
npm run cli    # menu interativo
bash scripts/Toolbox.sh --list    # lista as opções
```

---

## Tutorial/ - Templates para Desenvolvedores

```
Tutorial/
├── meu-comando/            ← Template de comando
├── meu-plugin/             ← Template de plugin
└── minha-funcao/           ← Template de função utilitária
```

---

> Para entender como cada camada se relaciona: [[Arquitetura do Projeto|Arquitetura]]
