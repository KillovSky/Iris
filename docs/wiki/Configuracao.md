# Configuração

> Referência completa de todos os parâmetros do `databases/config.json`.

## Sumário

1. [Estrutura do config.json](#estrutura-do-configjson)
2. [Campos Obrigatórios](#campos-obrigatórios)
3. [Configurações do Bot](#configurações-do-bot)
4. [Configurações do Terminal Web](#configurações-do-terminal-web)
5. [Comandos Dinâmicos](#comandos-dinâmicos)
6. [Plugins](#plugins)
7. [Dicas de Segurança](#dicas-de-segurança)

---

## Estrutura do config.json

O arquivo de configuração principal fica em `databases/config.json`. Ele é criado a partir do template:

```bash
cp databases/config.example.json databases/config.json
```

> **Nunca edite o `config.example.json` diretamente.** Ele é o template de referência e pode ser sobrescrito em atualizações.

---

## Campos Obrigatórios

Estes campos **devem** ser definidos antes de iniciar a Íris:

| Campo | Tipo | Padrão | Descrição |
|-------|------|--------|-----------|
| `yourName` | string | `"yourName"` | Seu nome de usuário para o Terminal Web |
| `secretKey` | string | `"IrisBOT@Root#123"` | Senha de acesso ao Terminal Web - **mude antes de usar!** |
| `owner` | array | `["MyNumber@s.whatsapp.net"]` | Números dos donos do bot no formato `551199988776@s.whatsapp.net` |

### Como gerar uma senha segura

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Configurações do Bot

```json
{
  "prefixes": ["!"],
  "language": "pt-BR",
  "pairingCode": false,
  "owner": ["5511999887766@s.whatsapp.net"]
}
```

| Campo | Descrição | Exemplo |
|-------|-----------|---------|
| `prefixes` | Prefixos aceitos nos comandos (lista) | `["!"]`, `["!", "."]` |
| `language` | Idioma padrão das respostas | `"pt-BR"` ou `"en-US"` |
| `pairingCode` | Usar código de pareamento em vez de QR. O número vem de `plugins["iris/session"].phoneNumber` ou, se ausente, do primeiro `owner` | `true` ou `false` |
| `owner` | Array de donos com permissão total | `["55119...@s.whatsapp.net"]` |

### Adicionando múltiplos donos

```json
{
  "owner": [
    "5511999887766@s.whatsapp.net",
    "5521988776655@s.whatsapp.net"
  ]
}
```

---

## Configurações do Terminal Web

```json
{
  "plugins": {
    "iris/terminal": {
      "enabled": true,
      "host": "0.0.0.0",
      "httpPort": 3000,
      "httpsPort": 3443,
      "operatorUser": "admin",
      "operatorPass": "sua-senha-aqui",
      "grantTtlMs": 3600000,
      "maxAttempts": 6,
      "hackedAttempts": 10,
      "prankAttempts": 15,
      "prankUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "commandTimeoutMs": 30000,
      "trustProxy": false,
      "disableIpBinding": false
    }
  }
}
```

| Campo | Padrão | Descrição |
|-------|--------|-----------|
| `enabled` | `true` | Liga/desliga o terminal web |
| `host` | `0.0.0.0` | Interface de rede (use `127.0.0.1` para acesso apenas local) |
| `httpPort` | `3000` | Porta HTTP |
| `httpsPort` | `3443` | Porta HTTPS (requer certificados TLS) |
| `operatorUser` | herda `yourName` | Usuário do terminal |
| `operatorPass` | herda `secretKey` | Senha do terminal |
| `grantTtlMs` | `3600000` | Duração da sessão em ms (1 hora) |
| `maxAttempts` | `6` | Tentativas antes de bloquear o IP |
| `hackedAttempts` | `10` | Tentativas antes de mostrar página "hacked" |
| `prankAttempts` | `15` | Tentativas antes de redirecionar para `prankUrl` |
| `prankUrl` | Rick Roll  | URL para onde IPs persistentes são redirecionados |
| `commandTimeoutMs` | `30000` | Timeout de execução de comandos (30s) |
| `trustProxy` | `false` | Habilitar se estiver atrás de proxy reverso (Nginx/Caddy) |
| `disableIpBinding` | `false` | Desabilitar se o IP do cliente muda frequentemente |

> Para mais detalhes sobre o Terminal Web, veja: [[Terminal Web|Terminal-Web]]

---

## Comandos Dinâmicos

A Íris suporta comandos simples sem necessidade de código TypeScript, configurados em `databases/dynamic-commands.json`:

```json
[
  {
    "command": "oi",
    "aliases": ["olá", "hey", "hello"],
    "reply": "Olá, {{user}}! 👋 Como posso ajudar?",
    "enabled": true
  },
  {
    "command": "site",
    "aliases": ["website"],
    "reply": "🌐 Nosso site: https://killovsky.github.io/Iris",
    "enabled": true
  }
]
```

| Campo | Descrição |
|-------|-----------|
| `command` | Nome do comando (sem o prefixo) |
| `aliases` | Outros nomes que ativam o comando |
| `reply` | Resposta enviada. Use `{{user}}` para mencionar o usuário |
| `enabled` | `true` para ativo, `false` para desativado |

O arquivo é relido automaticamente a cada 30 segundos - sem precisar reiniciar.

---

## Plugins

Cada plugin pode ser ativado/desativado individualmente:

```json
{
  "plugins": {
    "iris/antispam": {
      "enabled": true,
      "maxMessages": 5,
      "windowMs": 5000
    },
    "iris/leveling": {
      "enabled": true,
      "xpPerMessage": 10,
      "xpCooldownMs": 60000
    },
    "iris/backup": {
      "enabled": true,
      "intervalMs": 86400000
    }
  }
}
```

| Plugin | Função |
|--------|--------|
| `iris/antispam` | Flood control - bloqueia mensagens em excesso por usuário |
| `iris/leveling` | Sistema de XP e rank por atividade |
| `iris/groups` | Gerenciamento de metadados e eventos de grupos |
| `iris/permissions` | Controle de acesso por JID e nível |
| `iris/backup` | Backups automáticos do banco SQLite |
| `iris/terminal` | Terminal web remoto |
| `iris/dynamic-commands` | Comandos simples via JSON sem código |
| `iris/scheduler` | Tarefas agendadas periódicas |
| `iris/ai` | IA de texto e imagem, com vários provedores (veja [IA](IA)) |
| `iris/update-checker` | Avisa no log quando há versão nova no GitHub (uma requisição GET por hora; `enabled: false` desliga) |
| `iris/watchdog` | Heartbeat, alerta de memória e de ociosidade, e reinício após ficar desconectado |
| `iris/safe-boot` | Detecta se o desligamento anterior foi abrupto |

### Quais blocos de `plugins` têm efeito hoje

> **Limitação conhecida.** O Kernel entrega a cada plugin as chaves `<id>.*`, mas o `config.json`
> guarda as opções em `plugins.<id>.*`. Por isso os blocos abaixo, que leem o caminho `plugins`
> por conta própria, **funcionam**: `iris/ai`, `iris/update-checker`, `iris/watchdog` e
> `iris/dialogue`. Nos demais plugins (`iris/session`, `iris/messaging`, `iris/leveling`,
> `iris/antispam`, `iris/terminal`...) o bloco **ainda é ignorado** e valem os padrões do
> código. Não é seguro simplesmente consertar isso: vários padrões do código diferem dos
> valores do `config.example.json` (por exemplo, a pasta da sessão e a curva de XP), e a
> mudança alteraria sessões e níveis já existentes.

`iris/watchdog` só encerra o processo (para o PM2, systemd ou Docker subir de novo) quando
detecta um supervisor; sem ele, apenas registra o problema. `"autoRestart": true` força o
reinício e `false` nunca reinicia. `iris/dialogue` só conversa sozinho com `"autoRespond": true`.

---

## Dicas de Segurança

1. **Nunca use a senha padrão `IrisBOT@Root#123`** em ambiente real.

2. **Não exponha a porta 3000 diretamente na internet** sem proxy reverso. Use Nginx/Caddy com TLS.

3. **Restrinja o `host` para acesso local** se não precisar de acesso remoto:
   ```json
   "host": "127.0.0.1"
   ```

4. **Use o rate limiting** - os valores padrão já são razoáveis, mas ajuste conforme sua necessidade.

5. **`trustProxy: true`** só deve ser ativado se você estiver atrás de um proxy reverso confiável (Nginx, Caddy). Caso contrário, o IP real dos clientes fica oculto.

6. **Guarde o `config.json` em local seguro** e nunca faça commit com credenciais reais no Git. Adicione ao `.gitignore`:
   ```
   databases/config.json
   ```

---

> Próximo: [[Terminal Web|Terminal-Web]] - controle a Íris pelo navegador.
