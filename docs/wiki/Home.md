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
  <img src="https://raw.githubusercontent.com/KillovSky/Iris/main/.github/Banner.png" width="512" height="288" alt="Banner da Íris">
</p>

<h1 align="center">Projeto Íris - Core v2.2.0 <em>Skybridge</em></h1>

**Português** · [English](Guide-en) · [Español](Guide-es) · [हिन्दी](Guide-hi) · [Bahasa Indonesia](Guide-id) · [العربية](Guide-ar) · [বাংলা](Guide-bn) · [اردو](Guide-ur) · [Русский](Guide-ru) · [Deutsch](Guide-de) · [Français](Guide-fr) · [Italiano](Guide-it) · [Türkçe](Guide-tr)

<p align="center">
  <a href="https://github.com/KillovSky/Iris/blob/main/LICENSE"><img alt="Licença MIT" src="https://img.shields.io/github/license/KillovSky/Iris?color=blue&label=Licença&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/blob/main/CHANGELOG.md"><img alt="Versão" src="https://img.shields.io/github/package-json/v/KillovSky/Iris?label=Versão&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/KillovSky/Iris/ci.yml?label=CI&style=flat-square"></a>
  <a href="https://github.com/KillovSky/Iris/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/KillovSky/Iris?label=Stars&style=flat-square"></a>
  <a href="https://discord.gg/ZtN9UH7XZu"><img alt="Discord" src="https://img.shields.io/badge/Discord-Comunidade-5865F2?style=flat-square&logo=discord"></a>
</p>

## O que é a Íris

A Íris é uma bot de WhatsApp de código aberto, escrita em TypeScript e
organizado em plugins. A conexão usa o Baileys, e o núcleo (`Kernel` e
`EventBus`) é pequeno: comandos, painel web, banco de dados e demais recursos
são plugins carregados na inicialização. Os módulos não se importam entre si;
eles se encontram pelo plugin `iris/indexer`.

O projeto também serve como base para quem quer criar o próprio bot: a
estrutura é documentada e há [exemplos de comandos e plugins](https://github.com/KillovSky/Iris/tree/main/Tutorial).

## O que há na versão 2.0.0

| Recurso | Descrição |
|---------|-----------|
| Comandos | 136 comandos em 13 categorias, de jogos e economia a moderação e mídia |
| Painel web | Terminal, dashboard de conversas, logs, estatísticas e configurações |
| Comandos dinâmicos | Respostas criadas em um arquivo JSON, sem código |
| Idiomas | `pt-BR` e `en-US`, com scripts para sincronizar e traduzir |
| Segurança do painel | Sessões com HMAC e IP, limite de tentativas e TLS |
| Banco de dados | SQLite via `node:sqlite` ou `better-sqlite3` |
| Qualidade | TypeScript em modo estrito e CI com typecheck, testes e CodeQL |

## Índice da Wiki

### Instalação

| Plataforma | Guia |
|------------|------|
| Qualquer sistema | [Instalação Universal](Instalacao-Universal) |
| Linux (PC ou VPS) | [Instalar no Linux](Instalacao-Linux) |
| Android (Termux) | [Instalar no Termux](Instalacao-Termux) |
| Windows | [Instalar no Windows](Instalacao-Windows) |
| Docker | [Docker](Docker) |

### Configuração e uso

| Tópico | Guia |
|--------|------|
| Configuração inicial | [Configuração](Configuracao) |
| Terminal web | [Terminal Web](Terminal-Web) |
| Lista de comandos | [Lista de Comandos](Comandos) |
| Comandos dinâmicos | [Comandos Dinâmicos](Comandos-Dinamicos) |
| IA (texto e imagens) | [IA: texto e imagens](IA) |
| Tradução | [Tradução (i18n)](Traducao) |
| Atualização | [Como Atualizar](Atualizando) |

### Desenvolvimento

| Tópico | Guia |
|--------|------|
| Criando comandos e plugins | [Guia de Desenvolvimento](Desenvolvimento) |
| Arquitetura | [Arquitetura do Projeto](Arquitetura) |
| Estrutura de pastas | [Estrutura do Projeto](Estrutura) |

### Comunidade

| Tópico | Guia |
|--------|------|
| Como contribuir | [Guia de Contribuição](Contribuicao) |
| Código de Conduta | [Código de Conduta](Codigo-de-Conduta) |
| Segurança | [Segurança](Seguranca) |
| Perguntas frequentes | [FAQ](FAQ) |
| Resolução de problemas | [Resolução de Problemas](Troubleshooting) |
| Changelog | [Changelog](Changelog) |

## Instalação rápida

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
npm install
cp databases/config.example.json databases/config.json
# edite o config.json: yourName, owner e secretKey
npm start
```

Na primeira execução, escaneie o QR Code que aparece no terminal em
**Dispositivos conectados > Conectar dispositivo**, no WhatsApp.

## Comunidade e suporte

| Canal | Link |
|-------|------|
| Discord | [discord.gg/ZtN9UH7XZu](https://discord.gg/ZtN9UH7XZu) |
| Telegram | [t.me/PROJETOIRIS](https://t.me/PROJETOIRIS) |
| Issues | [github.com/KillovSky/Iris/issues](https://github.com/KillovSky/Iris/issues) |
| Ko-fi | [ko-fi.com/killovsky](https://ko-fi.com/killovsky) |
| NPM | [npmjs.com/~killovsky](https://www.npmjs.com/~killovsky) |

O suporte não é prestado pelo WhatsApp. Use o Discord, o Telegram ou as Issues.

## Apoie o projeto

A Íris é gratuita e de código aberto. Se ela é útil para você, considere apoiar
o desenvolvimento pelo [Ko-fi](https://ko-fi.com/killovsky) ou por
[outras formas](https://github.com/killovsky#-fundings).

<p align="center">Por <a href="https://github.com/KillovSky">KillovSky</a> e <a href="https://github.com/KillovSky/Iris/graphs/contributors">colaboradores</a> · Licença MIT</p>
