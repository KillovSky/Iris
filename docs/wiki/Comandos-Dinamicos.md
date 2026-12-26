# Comandos Dinâmicos

> Crie comandos de resposta fixa editando um arquivo JSON, sem escrever TypeScript.

## Como funciona

A Íris lê `databases/dynamic-commands.json` ao iniciar e de novo sempre que o
arquivo muda (a cada 30 segundos, ajustável). Quando alguém usa um comando que
a Íris não conhece, ela procura nesse arquivo antes de sugerir um parecido.

Comandos internos têm prioridade. Se uma definição usa um nome que já existe, a
entrada é ignorada e o log mostra `dynamic-commands.shadowed`.

## Formato

O arquivo é uma lista. Veja `databases/dynamic-commands.example.json`.

```json
[
  {
    "command": "regras",
    "aliases": ["rules"],
    "reply": "Oi, {{user}}! Leia as regras do grupo {{group}}.",
    "groupOnly": true
  }
]
```

| Campo | Descrição |
|-------|-----------|
| `command` | Nome sem prefixo: letras, números, `_` e `-` (até 32) |
| `aliases` | Nomes alternativos |
| `reply` | Texto da resposta |
| `media` | Arquivo dentro do projeto, enviado junto (a resposta vira legenda) |
| `mediaType` | `image`, `video`, `audio` ou `document` |
| `adminOnly` | Só administradores do grupo ou o dono |
| `groupOnly` | Só em grupos |
| `enabled` | `false` desliga sem apagar |
| `code` | JavaScript opcional (veja abaixo) |

Pelo menos um entre `reply`, `media` e `code` é obrigatório. Entradas
inválidas são ignoradas, e o motivo aparece no log (`dynamic-commands.invalid`).

### Variáveis em `reply`

`{{user}}` (nome de quem enviou), `{{sender}}` (número), `{{group}}`,
`{{text}}` e `{{args}}` (texto depois do comando), `{{prefix}}` e `{{command}}`.

## Código opcional

Com `"dynamicCommands": { "allowCode": true }` no `config.json`, o campo `code`
passa a rodar. Ele é síncrono, tem 1 segundo de limite e recebe só uma cópia
dos dados em `ctx` (`sender`, `pushName`, `groupId`, `text`, `args`, `prefix`,
`command`, `isAdmin`, `isGroup`). Devolva o texto da resposta:

```json
{ "command": "contar", "code": "return ctx.args.length + ' palavra(s)';" }
```

Não há `require`, `process` nem `fetch`. Ainda assim, o `vm` do Node não é uma
barreira completa: deixe `allowCode` ligado apenas se somente o dono edita o
arquivo.

## Configuração

| Chave | Padrão | Descrição |
|-------|--------|-----------|
| `dynamicCommands.path` | `databases/dynamic-commands.json` | Caminho do arquivo |
| `dynamicCommands.allowCode` | `false` | Habilita o campo `code` |
| `dynamicCommands.reloadMs` | `30000` | Intervalo de releitura (mínimo 1000) |
