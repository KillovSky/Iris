<!-- Na penumbra eterna, onde o eco sussurra sombras sinistras,
A chama agoniza em um lamento enlouquecedor,
Destinos indecisos e histórias perdidas se entrelaçam,
No reino esquecido, além da lógica, onde almas vagam desprovidas de luz.

Alimentada por murmúrios de trevas, a sombra renasce,
Nos confins do esquecimento, sua história macabra se forma,
Onde a luz desiste de brilhar, e a alma se divide em agonia,
No vazio etéreo, sombras e luz selaram um pacto de desespero.

A chama, extinta em sua forma física, ecoa nas almas corrompidas,
Que foram arrastadas entre as dimensões desprovidas de luz,
Na obscuridade, uma presença se mantém, desafiando a esperança,
Pois nem toda escuridão é desprovida de uma centelha de tormento e clareza.

Sua lembrança persiste, e sua chama silenciosa dança,
Em um ciclo eterno onde destinos se entrelaçam na desolação,
A dualidade da escuridão e da luz desafia vossa razão,
E na fronteira entre terror e renascimento, uma pergunta sempre ecoa:

"Inaceso, a chama da vida que possuis ainda cintila digna de
conduzir-te a um ciclo inatingível?" -->

<p align="center">
  <img src=".github/Banner.png" width="512" height="288" alt="Banner da Íris">
</p>
<p align="center">
  <a href="https://linktr.ee/killovsky">Banner por KillovSky</a>
</p>

<h1 align="center">Projeto Íris - Core v2.2.0 <em>Skybridge</em></h1>

<p align="center">

**Português** · [English](docs/i18n/README.en.md) · [Español](docs/i18n/README.es.md) · [हिन्दी](docs/i18n/README.hi.md) · [Bahasa Indonesia](docs/i18n/README.id.md) · [العربية](docs/i18n/README.ar.md) · [বাংলা](docs/i18n/README.bn.md) · [اردو](docs/i18n/README.ur.md) · [Русский](docs/i18n/README.ru.md) · [Deutsch](docs/i18n/README.de.md) · [Français](docs/i18n/README.fr.md) · [Italiano](docs/i18n/README.it.md) · [Türkçe](docs/i18n/README.tr.md)

</p>

<p align="center">
  <a href="https://github.com/KillovSky/Iris/blob/main/LICENSE"><img alt="Licença MIT" src="https://img.shields.io/github/license/KillovSky/Iris?color=blue&label=Licença&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris"><img alt="Tamanho do repositório" src="https://img.shields.io/github/repo-size/KillovSky/Iris?label=Tamanho&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/blob/main/CHANGELOG.md"><img alt="Versão" src="https://img.shields.io/github/package-json/v/KillovSky/Iris?label=Versão&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/KillovSky/Iris/ci.yml?label=CI&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/commits/main"><img alt="Commits" src="https://img.shields.io/github/commit-activity/y/KillovSky/Iris?label=Commits&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/KillovSky/Iris?label=Stars&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/network/members"><img alt="Forks" src="https://img.shields.io/github/forks/KillovSky/Iris?label=Forks&style=flat-square"></a>
</p>

## Sumário

- [Sobre](#sobre)
- [Recursos](#recursos)
- [Requisitos](#requisitos)
- [Instalação](#instalação)
  - [Toolbox](#toolbox)
- [Configuração](#configuração)
- [Modo ponte](#modo-ponte)
- [Usando a Íris](#usando-a-íris)
- [Painel web](#painel-web)
- [Comandos dinâmicos](#comandos-dinâmicos)
- [Idiomas](#idiomas)
- [Arquitetura](#arquitetura)
- [Plugins](#plugins)
- [Desenvolvimento](#desenvolvimento)
- [Docker](#docker)
- [Contribuindo](#contribuindo)
- [Uso de IA](#uso-de-ia)
- [Comunidade](#comunidade)
- [Licença](#licença)

## Sobre

A Íris é uma bot de WhatsApp de código aberto escrita em TypeScript. A conexão
com o WhatsApp usa o [Baileys](https://github.com/WhiskeySockets/Baileys), e
todas as funcionalidades, de comandos a painel web, são plugins carregados por
um núcleo pequeno (`Kernel` e `EventBus`).

A versão 2.0.0 (*Coffee*) é uma reescrita completa da Íris. A lista de mudanças
está no [CHANGELOG](CHANGELOG.md) e a documentação completa fica na
[Wiki](https://github.com/KillovSky/Iris/wiki).

## Recursos

- 136 comandos em 13 categorias: utilidades, jogos, economia, moderação,
  mídia, memes, níveis e XP, entre outras. Use `!ajuda` para listar.
- Painel web com terminal, dashboard de conversas no estilo do WhatsApp Web,
  logs ao vivo, estatísticas, edição de configurações e documentação da API.
- [Comandos dinâmicos](docs/wiki/Comandos-Dinamicos.md): respostas fixas criadas
  em um arquivo JSON, sem escrever código.
- Catálogos de idioma em `pt-BR` e `en-US`, com scripts para sincronizar e
  traduzir novos idiomas.
- Banco SQLite via `node:sqlite`, com `better-sqlite3` como alternativa.
- Permissões por nível, antispam, níveis e XP, boas-vindas de grupo, backups e agendador.
- [Modo ponte](#modo-ponte): só a sessão do WhatsApp e a API.
- Imagem Docker e testes automatizados no CI.

## Requisitos

- Node.js 22.13 ou superior
- npm 10 ou superior
- Python 3.10 ou superior (opcional, só para os scripts de idioma)

Os pacotes com binários nativos (`sharp`, `canvas`, `better-sqlite3`, ffmpeg e
yt-dlp) são opcionais. Onde um deles não instala, a Íris usa o SQLite do Node e o
ffmpeg do sistema; os comandos que dependem dos demais falham, e o resto funciona.

## Instalação

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
```

Edite o `databases/config.json` (veja [Configuração](#configuração)) e inicie:

```bash
npm start
```

Na primeira execução, o QR Code para parear o WhatsApp aparece no terminal.

Guias por plataforma na Wiki:
[Linux](docs/wiki/Instalacao-Linux.md),
[Windows](docs/wiki/Instalacao-Windows.md),
[Termux](docs/wiki/Instalacao-Termux.md) e
[instalação universal](docs/wiki/Instalacao-Universal.md).

### Toolbox

O projeto inclui um menu de gerenciamento em shell:

```bash
npm run cli              # menu interativo
npm run cli -- --list    # lista as opções
npm run cli -- doctor    # executa uma opção pelo nome
```

## Configuração

O arquivo principal é o `databases/config.json`. Os campos mais usados:

```json
{
  "yourName": "Seu nome",
  "owner": ["5511999999999@s.whatsapp.net", "1234567890@lid"],
  "secretKey": "uma-senha-longa",
  "prefixes": ["!"],
  "language": "pt-BR"
}
```

| Campo | Descrição |
|-------|-----------|
| `yourName` | Seu nome. Também é o usuário de login do painel web |
| `owner` | JIDs com acesso total, nos formatos `@s.whatsapp.net` e `@lid` |
| `secretKey` | Senha de login do painel web e chave de assinatura das sessões |
| `prefixes` | Prefixos que acionam comandos |
| `language` | Idioma das respostas (`pt-BR` ou `en-US`) |

Cada plugin tem sua própria seção em `plugins`, por exemplo `iris/terminal`.
Todas as opções estão em `databases/config.example.json` e na página
[Configuração](docs/wiki/Configuracao.md) da Wiki.

O `config.json` está no `.gitignore`. Não o envie para o repositório.

## Modo ponte

A Íris mantém a sessão do WhatsApp e serve a API (REST, Socket.IO e WebSocket)
e o painel web. Exibe as mensagens no console e conta as estatísticas.
Não executa comandos, não roda automações, não envia mensagens por conta própria
e não marca mensagens como lidas. Use quando a lógica fica em outro programa,
como um dos plugins satélites.

```bash
npm run bridge
```

Também é ativado por `"bridgeMode": true` no `config.json` ou `IRIS_BRIDGE=1`.

O modo ponte não inicia com a senha de exemplo, e `/exec` recusa os modos `node`
e `repl`. O modo `shell` segue a política do `iris/shell`.

Com o projeto compilado (`npm run build`), a instalação sem pacotes opcionais
basta:

```bash
npm ci --omit=dev --omit=optional
IRIS_SECRET_KEY='uma-senha-longa' node dist/iris.js --bridge
```

### Variáveis de ambiente

| Variável | Efeito |
|----------|--------|
| `IRIS_BRIDGE` | `1` ativa o modo ponte |
| `IRIS_SECRET_KEY` | Substitui `secretKey` |
| `IRIS_USER` | Substitui `yourName`, o usuário da API (no modo ponte, `User` se ausente) |
| `IRIS_HOST` | Endereço de escuta |
| `IRIS_HTTP_PORT` | Porta HTTP. No modo ponte, `PORT` também vale |
| `IRIS_CONFIG_PATH` | Caminho do `config.json` |

No modo ponte o `config.json` pode não existir.

## Usando a Íris

Envie `!ajuda` em uma conversa para ver as categorias. `!ajuda <categoria>`
lista os comandos de uma categoria e `!ajuda <comando>` mostra os detalhes de
um comando. A lista completa está em [Comandos](docs/wiki/Comandos.md).

## Painel web

O plugin `iris/terminal` publica um servidor HTTP (porta 3000 por padrão):

| Endereço | Conteúdo |
|----------|----------|
| `/` | Página inicial |
| `/login` | Autenticação (usuário `yourName`, senha `secretKey`) |
| `/dashboard` | Conversas, grupos, mensagens e envio |
| `/terminal` | Shell e REPL em tempo real |
| `/logs` e `/stats` | Logs ao vivo e métricas do processo |
| `/config` | Edição das configurações |
| `/api-docs` | Documentação da API REST |
| `/command-generator` | Gerador de comandos (TypeScript e JSON dinâmico) |

Segurança do painel:

- sessões assinadas com HMAC e vinculadas ao IP do cliente;
- limite progressivo de tentativas de login (`ok`, `blocked`, `hacked` e
  `prank`);
- TLS 1.2 ou superior quando há certificado configurado;
- cookies `HttpOnly` e `SameSite=Strict`;
- registro de auditoria de todas as tentativas.

Se o painel ficar exposto na internet, use HTTPS e uma `secretKey` forte. Mais
detalhes em [Terminal Web](docs/wiki/Terminal-Web.md) e
[docs/architecture/terminal-plugin.md](docs/architecture/terminal-plugin.md).

## Comandos dinâmicos

Respostas fixas podem ser criadas no `databases/dynamic-commands.json`:

```json
[
  {
    "command": "regras",
    "aliases": ["rules"],
    "reply": "Oi, {{user}}! Leia as regras do grupo.",
    "groupOnly": true
  }
]
```

O arquivo é relido automaticamente. Há opções de mídia, restrição a
administradores e variáveis; veja [Comandos dinâmicos](docs/wiki/Comandos-Dinamicos.md).

## Idiomas

Os textos ficam em `locales/<idioma>.json`, e o `pt-BR` é a referência. Dois
scripts em `scripts/i18n/` mantêm os demais idiomas em dia:

```bash
npm run i18n:sync                    # alinha as chaves ao pt-BR
npm run i18n:translate -- en-US      # traduz o que estiver pendente
npm run i18n:check                   # confere se está tudo sincronizado
```

Instruções completas na página [Tradução](docs/wiki/Traducao.md).

## Arquitetura

O código é dividido em camadas, e cada uma só depende das anteriores:

```
contracts/         interfaces, sem implementação
core/              Kernel e EventBus
infrastructure/    implementações concretas (SQLite, console, cache, i18n)
plugins/           funcionalidades com ciclo de vida gerenciado
modules/commands/  comandos de usuário
utils/             utilitários
```

Os módulos não se importam diretamente: eles se comunicam pelo plugin
`iris/indexer`, que carrega comandos e serviços sob demanda.

```typescript
const sql   = indexer.service<ISql>('iris/sql');
const nums  = indexer.util<NumbersModule>('numbers');
const chess = await indexer.load('chess');
```

Detalhes em [docs/architecture/core.md](docs/architecture/core.md).

## Plugins

| Plugin | Função |
|--------|--------|
| `iris/launcher` | Verificação de pré-requisitos e banner de inicialização |
| `iris/health` | Monitoramento de saúde do sistema |
| `iris/sql` | Banco SQLite com repositórios tipados |
| `iris/cep` | Motor de processamento de eventos (janelas, correlação e pipelines), usado pelo antispam e pelo leveling |
| `iris/indexer` | Gateway universal de comandos, serviços e utilitários |
| `iris/permissions` | Permissões por nível de usuário |
| `iris/session` | Conexão com o WhatsApp (Baileys) |
| `iris/connection` | Reconexão automática e exibição do QR Code |
| `iris/terminal` | Painel web remoto (HTTP/HTTPS, Socket.IO e WebSocket) |
| `iris/antispam` | Detecção de spam por janela deslizante |
| `iris/leveling` | XP e ranking |
| `iris/groups` | Boas-vindas, despedidas e antilink |
| `iris/dialogue` | Respostas naturais em vários idiomas, armazenadas no SQLite |
| `iris/game-listener` | Respostas de jogos sem prefixo |
| `iris/dynamic-commands` | Comandos definidos em JSON |
| `iris/messaging` | Pipeline de mensagens e despacho de comandos |
| `iris/reload` | Recarga de módulos quando os arquivos mudam |
| `iris/media` | Processamento de imagens, figurinhas e buffers de URL |
| `iris/ai` | IA de texto e imagem, com vários provedores (nuvem e locais) e fallback |
| `iris/shell` | Execução de comandos shell com lista de permitidos e timeout |
| `iris/backup` | Backups automáticos com rotação |
| `iris/scheduler` | Agendamento de ações, com persistência |
| `iris/autopilot` | Recursos automáticos opcionais, como alertas e sugestões de jogos e eventos |
| `iris/events` | Eventos de raridade com multiplicadores de recursos |

## Desenvolvimento

```bash
npm run dev          # inicia com recarga automática
npm run typecheck    # verificação de tipos
npm run lint         # ESLint
npm test             # testes em TypeScript
npm run test:i18n    # testes dos scripts de idioma
npm run build:all    # compila para dist/
```

O guia de criação de comandos e plugins está em
[Desenvolvimento](docs/wiki/Desenvolvimento.md), com exemplos na pasta
[`Tutorial/`](Tutorial/README.md). O CI executa typecheck, testes e CodeQL em
Node.js 22 e 24 a cada push e pull request.

## Docker

```bash
docker build -t iris .
```

Ou com Docker Compose, a partir do exemplo:

```bash
cp docs/wiki/docker/docker-compose.example.yml docker-compose.yml
docker compose up -d
```

Configuração completa em [Docker](docs/wiki/Docker.md).

## Contribuindo

Leia o [CONTRIBUTING.md](CONTRIBUTING.md) antes de abrir um pull request. Em
resumo: faça um fork, crie uma branch, rode `npm run typecheck && npm test` e
abra o PR preenchendo o template. Vulnerabilidades devem ser reportadas como
descrito em [SECURITY.md](SECURITY.md).

## Uso de IA

Este projeto contou com ajuda de IA na programação e nas traduções. As IAs
utilizadas foram as integradas ao [Codis](https://github.com/KillovSky/Codis),
outro projeto do KillovSky.

## Comunidade

| Canal | Link |
|-------|------|
| Discord | [discord.gg/ZtN9UH7XZu](https://discord.gg/ZtN9UH7XZu) |
| Telegram | [t.me/PROJETOIRIS](https://t.me/PROJETOIRIS) |
| Issues | [github.com/KillovSky/Iris/issues](https://github.com/KillovSky/Iris/issues) |
| NPM | [npmjs.com/~killovsky](https://npmjs.com/~killovsky) |
| Links | [linktr.ee/killovsky](https://linktr.ee/killovsky) |

O suporte não é prestado pelo WhatsApp.

## Licença

Distribuído sob a licença [MIT](LICENSE). Desenvolvido por
[KillovSky](https://github.com/KillovSky), com o objetivo de manter o acesso e o
compartilhamento livres. O projeto é aberto e sem fins lucrativos.
