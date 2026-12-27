# Terminal Plugin - Documentação

Plugin de terminal web remoto para controlar a Íris via navegador.

## Visão Geral

O plugin `iris/terminal` sobe um servidor HTTP/HTTPS embutido que serve:
- **Página de login** com autenticação por usuário/senha
- **Terminal interativo** com execução de comandos em tempo real via Socket.IO
- **Painel de logs** com histórico dos últimos 500 eventos
- **Painel de configuração** com edição em tempo real do `config.json`
- **API REST** para integração com sistemas externos

## Configuração (`config.json`)

```json
{
  "plugins": {
    "iris/terminal": {
      "enabled":          true,
      "host":             "0.0.0.0",
      "httpPort":         3000,
      "httpsPort":        3443,
      "tlsKeyPath":       "server.key",
      "tlsCertPath":      "server.crt",
      "operatorUser":     "admin",
      "operatorPass":     "senha-forte-aqui",
      "grantTtlMs":       3600000,
      "rateWindowMs":     60000,
      "maxAttempts":      6,
      "lockMs":           600000,
      "hackedAttempts":   10,
      "prankAttempts":    15,
      "prankUrl":         "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "commandTimeoutMs": 30000,
      "legacyCompat":     true,
      "trustProxy":       false,
      "disableIpBinding": false,
      "irisConfigPath":   "databases/config.json"
    }
  }
}
```

### Campos

| Campo              | Padrão          | Descrição                                                          |
|--------------------|-----------------|--------------------------------------------------------------------|
| `enabled`          | `true`          | Liga/desliga o plugin                                              |
| `host`             | `0.0.0.0`       | Interface de rede                                                  |
| `httpPort`         | `3000`          | Porta HTTP                                                         |
| `httpsPort`        | `3443`          | Porta HTTPS (requer certificados)                                  |
| `tlsKeyPath`       | `server.key`    | Caminho da chave privada TLS                                       |
| `tlsCertPath`      | `server.crt`    | Caminho do certificado TLS                                         |
| `operatorUser`     | `yourName`      | Usuário do operador (herda do config raiz se vazio)                |
| `operatorPass`     | `secretKey`     | Senha (herda do config raiz se vazio; gera UUID se ambos vazios)   |
| `signingKey`       | `secretKey`     | Chave HMAC para assinar sessões (herda do config raiz se vazio)    |
| `grantTtlMs`       | `3600000`       | TTL da sessão em ms (padrão: 1 hora)                               |
| `rateWindowMs`     | `60000`         | Janela de contagem de tentativas em ms (padrão: 1 minuto)          |
| `maxAttempts`      | `6`             | Tentativas antes de redirecionar para `/blocked`                   |
| `lockMs`           | `600000`        | Duração do cooldown interno por IP em ms (padrão: 10 minutos)      |
| `hackedAttempts`   | `10`            | Tentativas antes de redirecionar para `/hacked`                    |
| `prankAttempts`    | `15`            | Tentativas antes de redirecionar para `prankUrl`                   |
| `prankUrl`         | rick-roll       | URL de redirect para IPs que excedem `prankAttempts`               |
| `commandTimeoutMs` | `30000`         | Timeout de execução de comando em ms                               |
| `maxOutputBytes`   | `512000`        | Limite de bytes de saída por comando                               |
| `legacyCompat`     | `true`          | Habilita rota `/send` para integração com a Íris legada            |
| `trustProxy`       | `true`          | Confiar em `X-Forwarded-For` de proxies reversos                   |
| `disableIpBinding` | `false`         | Desabilitar vinculação de sessão ao IP (necessário em IPs dinâmicos)|
| `irisConfigPath`   | `databases/config.json` | Caminho do config.json da Íris para edição via painel      |

## Sistema de Rate Limiting Progressivo

O terminal implementa uma progressão de estágios baseada **exclusivamente na
contagem de tentativas de login fracassadas** dentro da janela `rateWindowMs`.

```
tentativas < maxAttempts (6)     → stage ok      → login normal
tentativas ≥ maxAttempts (6)     → stage blocked → redirect /blocked
tentativas ≥ hackedAttempts (10) → stage hacked  → redirect /hacked
tentativas ≥ prankAttempts (15)  → stage prank   → redirect prankUrl
```

### Por que não há mais HTTP 429?

Em versões anteriores, o servidor retornava `HTTP 429 JSON` quando o IP
estava bloqueado. O cliente tratava isso como erro e parava de tentar,
impedindo que o contador crescesse o suficiente para ativar as páginas
especiais.

Agora, ao atingir cada threshold, o servidor redireciona via `HTTP 302`
diretamente para a página correspondente - o cliente segue o redirect e
as tentativas continuam se acumulando normalmente.

O campo `lockMs` ainda existe como **back-pressure interna**: após atingir
`maxAttempts`, um cooldown é aplicado para reduzir a frequência de requests
ao servidor, mas não impede a escalada de estágios.

### Desbloquear um IP manualmente

Via API autenticada (requer sessão válida com permissão `admin_config`):

```bash
# Desbloquear IP específico
curl -X DELETE http://localhost:3000/api/ips/1.2.3.4 \
  -H "Authorization: Bearer <session-id>"

# Desbloquear todos os IPs
curl -X DELETE http://localhost:3000/api/ips \
  -H "Authorization: Bearer <session-id>"

# Listar IPs rastreados
curl http://localhost:3000/api/ips \
  -H "Authorization: Bearer <session-id>"
```

## Endpoints HTTP

### Públicos

| Método | Path          | Descrição                              |
|--------|---------------|----------------------------------------|
| `GET`  | `/`           | Página inicial                         |
| `GET`  | `/login`      | Formulário de login                    |
| `GET`  | `/health`     | Health check (`{ ok: true }`)          |
| `GET`  | `/blocked`    | Página de acesso bloqueado             |
| `GET`  | `/hacked`     | Página de animação "hacker"            |
| `GET`  | `/api/my-ip`  | Retorna o IP do cliente (para binding) |
| `POST` | `/login`      | Autenticação (JSON)                    |
| `POST` | `/logout`     | Encerrar sessão                        |

### Autenticados

Requerem cookie `terminal_sid` ou header `Authorization: Bearer <session-id>`.

| Método   | Path                 | Permissão      | Descrição                          |
|----------|----------------------|----------------|------------------------------------|
| `GET`    | `/terminal`          | sessão válida  | Interface do terminal              |
| `GET`    | `/logs`              | sessão válida  | Painel de logs                     |
| `GET`    | `/config`            | sessão válida  | Painel de configuração             |
| `POST`   | `/exec`              | `exec_shell`   | Executar comando (REST)            |
| `GET`    | `/api/logs`          | `read_logs`    | Últimos 500 logs (JSON)            |
| `GET`    | `/api/config`        | `admin_config` | Configuração atual (sem senhas)    |
| `PUT`    | `/api/config`        | `admin_config` | Atualizar config em runtime        |
| `GET`    | `/api/iris-config`   | `admin_config` | Ler config.json da Íris            |
| `PUT`    | `/api/iris-config`   | `admin_config` | Salvar config.json da Íris         |
| `GET`    | `/api/ips`           | `admin_config` | Listar IPs rastreados              |
| `DELETE` | `/api/ips[/:ip]`     | `admin_config` | Desbloquear IP ou todos            |
| `POST`   | `/send`              | legado         | Enviar mensagem WhatsApp (legado)  |

## Socket.IO

```javascript
const socket = io({ path: '/socket.io' });
// ou com auth explícito:
const socket = io({
  path: '/socket.io',
  auth: { sessionId: 'seu-session-id' },
});

// Executar comando
socket.emit('command', { command: 'ls -la', cwd: '/tmp', timeoutMs: 5000 });

// Receber resultado
socket.on('result', ({ ok, stdout, stderr, exitCode }) => { /* ... */ });

// Logs em tempo real
socket.on('log', (line) => { /* ... */ });

// Histórico ao conectar
socket.on('history', (lines) => { /* ... */ });
```

### Clientes sem a biblioteca Socket.IO

Ferramentas como o `websocat` precisam enviar `40` para entrar no namespace e
responder `3` a cada `2` (ping) recebido. Sem isso, o servidor envia apenas o
pacote de abertura `0{...}`. Para somente acompanhar mensagens e comandos, use o
WebSocket nativo em `/messages`, descrito em [Terminal Web](../wiki/Terminal-Web.md).

## Segurança

| Recurso | Descrição |
|---------|-----------|
| HMAC + IP-binding | Sessões assinadas com SHA-256; vinculadas ao IP do cliente |
| Rate limiting progressivo | Escalada por tentativas: ok → blocked → hacked → prank |
| TLS moderno | TLSv1.2+, ECDHE + AES-256-GCM / ChaCha20 com `honorCipherOrder` |
| Cookies seguros | `HttpOnly; SameSite=Strict` - inacessíveis via JavaScript |
| Timing-safe auth | `crypto.timingSafeEqual` - resistente a timing attacks |
| Auditoria | Todos os eventos registrados via EventBus |
| Path guard | Acesso a arquivos estáticos validado contra traversal (`../`) |

## Estrutura de Arquivos

```
src/plugins/terminal/
├── index.ts                          ← entry point do plugin
├── config.ts                         ← parseTerminalConfig()
├── contracts.ts                      ← TerminalSession, tipos
├── security/
│   ├── auth.service.ts               ← AuthService (timing-safe)
│   ├── rate-limit.service.ts         ← RateLimitService (4 estágios)
│   └── session-grant.service.ts      ← SessionGrantService (TTL)
├── execution/
│   └── command-execution.service.ts  ← CommandExecutionService
├── observability/
│   ├── audit.service.ts              ← AuditService (via EventBus)
│   └── log-interceptor.ts            ← console.* e logger → Socket.IO
├── transports/
│   ├── http-server.ts                ← TerminalHttpServer
│   ├── socket-io.gateway.ts          ← SocketIoGateway
│   └── websocket.gateway.ts          ← WebSocketGateway (WS nativo)
├── infrastructure/static-files/
│   ├── contract.ts                   ← IStaticFileProvider
│   └── filesystem-provider.ts        ← FilesystemStaticProvider
├── legacy-compat/
│   └── legacy-routes.ts              ← compatibilidade rota /send
├── security/certificates/            ← certificados TLS
│   ├── server.key
│   ├── server.crt
│   └── RootCA.crt
└── public/                           ← assets servidos (não compilados)
    ├── pages/
    │   ├── home.html
    │   ├── login.html
    │   ├── terminal.html
    │   ├── logs.html
    │   ├── config.html
    │   ├── blocked.html              ← página de bloqueio (stage blocked)
    │   ├── hacked.html               ← animação "hacker" (stage hacked)
    │   └── ...
    ├── legacy/                       ← página clássica, servida em sandbox
    └── assets/
        ├── css/
        │   ├── login.css
        │   └── terminal.css
        └── js/
            ├── login.js
            ├── terminal.js
            ├── logs.js
            └── config.js
```
