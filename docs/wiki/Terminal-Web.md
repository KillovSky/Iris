# Terminal Web

> Controle a Íris remotamente pelo navegador - execute comandos, monitore logs e edite configurações em tempo real.

## Sumário

1. [O que é o Terminal Web?](#o-que-é-o-terminal-web)
2. [Acessando o Terminal](#acessando-o-terminal)
3. [Páginas Disponíveis](#páginas-disponíveis)
4. [Funcionalidades](#funcionalidades)
5. [Modos de Execução](#modos-de-execução)
6. [Sistema de Rate Limiting Progressivo](#sistema-de-rate-limiting-progressivo)
7. [API REST](#api-rest)
8. [TLS - HTTPS Seguro](#tls---https-seguro)
9. [Segurança e Boas Práticas](#segurança-e-boas-práticas)

---

## O que é o Terminal Web?

O **Terminal Web** (`iris/terminal`) é um servidor HTTP/HTTPS embutido que oferece:

- **Terminal interativo** no navegador com execução de comandos em tempo real
- **Painel de logs** com os últimos 500 eventos do sistema
- **Editor de configuração** com edição ao vivo do `config.json`
- **Estatísticas do sistema** em tempo real (uptime, memória, comandos)
- **Gerador de comandos dinâmicos** - crie comandos sem escrever código
- **API REST** para integração com sistemas externos
- **Autenticação HMAC** com vinculação por IP
- **Rate limiting progressivo** com páginas especiais para invasores

---

## Acessando o Terminal

### Acesso local

```
http://localhost:3000
```

### Acesso remoto (na sua rede)

```
http://IP_DO_SERVIDOR:3000
```

> Para acesso seguro pela internet, use um proxy reverso com TLS. Nunca exponha a porta 3000 diretamente.

### Login

Use as credenciais definidas no `config.json`:

- **Usuário:** valor de `yourName` (ou `plugins.iris/terminal.operatorUser`)
- **Senha:** valor de `secretKey` (ou `plugins.iris/terminal.operatorPass`)

---

## Páginas Disponíveis

| Rota | Descrição | Autenticação |
|------|-----------|-------------|
| `/` | Homepage - visão geral do sistema e links rápidos | Não |
| `/login` | Página de autenticação | Não |
| `/terminal` | Terminal interativo em tempo real | Sim |
| `/logs` | Visualizador de logs do processo | Sim |
| `/stats` | Estatísticas e métricas do sistema | Sim |
| `/config` | Editor de configurações do `config.json` | Sim |
| `/command-generator` | Gerador visual de comandos dinâmicos | Sim |
| `/legacy` | Página clássica da Íris, não mais mantida | Não |
| `/blocked` | Página de acesso bloqueado (rate limit) | Não |
| `/hacked` | Página exibida após exceder tentativas | Não |

---

## Funcionalidades

### Terminal Interativo

Execute qualquer comando diretamente no servidor:

```javascript
// Exemplos de comandos Node.js (modo node)
config.owner.value         // ver donos atuais
config.prefix.value        // ver prefixo

// Adicionar número como dono
config.owner.value.push('5511999887766@s.whatsapp.net');

// Salvar alterações permanentemente
fs.writeFileSync(
  path.normalize(irisPath + '/databases/config.json'),
  JSON.stringify(config, null, 4)
);
```

```bash
# Exemplos de comandos shell (modo shell)
ls -la
pm2 status
cat databases/config.json
```

### Painel de Logs

Histórico em tempo real de todos os eventos do sistema - inicialização, conexão, erros, comandos recebidos e mais. Disponível em `/logs`.

### Estatísticas do Sistema (`/stats`)

Métricas em tempo real atualizadas a cada segundo:

- **Uptime** - tempo de funcionamento contínuo do processo
- **Uso de memória** - RSS, heap usado e heap total (Node.js)
- **CPU** - percentual de uso desde o último ciclo
- **Comandos executados** - contador acumulado desde o boot
- **Conexões WebSocket ativas** - sessões abertas no terminal

### Editor de Configuração

Edite o `config.json` visualmente pelo painel em `/config`, com salvamento direto e validação de schema.

### Gerador de Comandos Dinâmicos (`/command-generator`)

Crie comandos para o plugin `iris/dynamic-commands` sem escrever código TypeScript:

1. Preencha o nome do comando e aliases opcionais
2. Configure texto de resposta com variáveis: `{{user}}`, `{{group}}`, `{{sender}}`
3. Adicione mídia opcional (imagem, vídeo, áudio ou documento)
4. Defina permissões: `adminOnly`, `groupOnly`
5. Exporte o JSON gerado diretamente para `databases/dynamic-commands.json`

> Os comandos criados pelo gerador entram em vigor assim que o plugin recarregar (padrão: 30 segundos, ou imediatamente via reload manual).

### Monitoramento de IPs

API para listar e gerenciar IPs bloqueados pelo rate limiting.

---

## Modos de Execução

O terminal suporta três modos:

| Modo | Descrição | Uso |
|------|-----------|-----|
| `node` | REPL JavaScript no contexto da Íris | Interagir com objetos internos, configurações |
| `shell` | Executa comandos do sistema operacional | Bash (Linux/Mac) ou cmd/pwsh (Windows) |
| `repl` | Spawn de qualquer interpretador | Python, Ruby, Lua, qualquer CLI |

### Exemplos práticos no modo `node`

```javascript
// Ver configurações atuais
config

// Mudar o prefixo
config.prefix.value = '!';

// Verificar plugins registrados
kernel.plugins.map(p => p.meta.id)

// Acessar banco de dados
const sql = indexer.service('iris/sql');
sql.db.prepare('SELECT COUNT(*) as total FROM users').get()
```

### Executando outros interpretadores

```javascript
// Python
Indexer('bash').bash('python3 -c "print(42)"').value;

// Ver arquivos
Indexer('bash').bash('ls -la').value;
```

---

## Sistema de Rate Limiting Progressivo

O Terminal Web possui um sistema progressivo de proteção contra força bruta:

```
Tentativas de login falhas:

< 6  tentativas  →  🟢 Normal   → Login permitido
≥ 6  tentativas  →  🟡 Blocked  → Página /blocked
≥ 10 tentativas  →  🔴 Hacked   → Página /hacked
≥ 15 tentativas  →  😈 Prank    → Redirecionado para prankUrl
```

Por padrão, o `prankUrl` é um **Rick Roll** - mas você pode configurar qualquer URL 

```json
"prankUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
```

### Desbloquear um IP manualmente

```bash
# Via API REST
curl -X DELETE http://localhost:3000/api/ips/1.2.3.4 \
  -H "Authorization: Bearer SEU_TOKEN"
```

### Configurar o rate limiting

```json
{
  "plugins": {
    "iris/terminal": {
      "rateWindowMs": 60000,
      "maxAttempts": 6,
      "lockMs": 600000,
      "hackedAttempts": 10,
      "prankAttempts": 15
    }
  }
}
```

---

## API REST

O terminal expõe uma API REST para automações externas:

| Endpoint | Método | Descrição |
|----------|--------|-----------|
| `/api/ips` | `GET` | Lista IPs monitorados e seus estágios |
| `/api/ips/:ip` | `DELETE` | Remove bloqueio de um IP específico |
| `/api/config` | `GET` | Retorna configurações do terminal |
| `/api/config` | `PUT` | Atualiza configurações do terminal |
| `/api/iris-config` | `GET` | Retorna o `config.json` da Íris |
| `/api/iris-config` | `PUT` | Atualiza o `config.json` da Íris |
| `/send` | `POST` | Compatibilidade com integração legada |

### Exemplo de uso da API

```bash
# Listar IPs monitorados
curl http://localhost:3000/api/ips \
  -H "Authorization: Bearer SEU_TOKEN"

# Ver configuração
curl http://localhost:3000/api/iris-config \
  -H "Authorization: Bearer SEU_TOKEN"
```

---

## Eventos em tempo real pelo terminal

O cookie de sessão se chama `terminal_sid`, e o nome precisa ir completo:

```bash
COOKIE=$(curl -s -i -X POST http://localhost:3000/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"SEU_USUARIO","password":"SUA_SENHA"}' \
  | grep -oi 'terminal_sid=[^;]*' | head -n 1)
```

### Mensagens e comandos (`/messages`)

WebSocket nativo, sem protocolo extra. Envia `connected` ao conectar e depois
um JSON por mensagem ou comando. Não envia os logs do sistema.

```bash
websocat --header="Cookie: $COOKIE" "ws://localhost:3000/messages"
```

### Tudo, inclusive logs (`/socket.io`)

O Socket.IO tem protocolo próprio. No `websocat`, depois de receber `0{...}`,
digite `40` e tecle Enter. A cada `2` recebido, responda `3`.

```bash
websocat --header="Cookie: $COOKIE" "ws://localhost:3000/socket.io/?EIO=4&transport=websocket"
```

### Mensagens do próprio número

Elas aparecem nos dois canais. Para que a Íris também **execute** comandos
enviados pelo próprio número, defina `"botCommands": true` no `config.json`.

---

## TLS - HTTPS Seguro

Para habilitar HTTPS, você precisa de um certificado TLS:

### Usando Let's Encrypt (domínio real)

```bash
# Instalar Certbot
sudo apt install certbot

# Gerar certificado
sudo certbot certonly --standalone -d seu.dominio.com

# Configurar no config.json
```

```json
{
  "plugins": {
    "iris/terminal": {
      "httpsPort": 3443,
      "tlsKeyPath": "/etc/letsencrypt/live/seu.dominio.com/privkey.pem",
      "tlsCertPath": "/etc/letsencrypt/live/seu.dominio.com/fullchain.pem"
    }
  }
}
```

### Certificado auto-assinado (desenvolvimento)

```bash
openssl req -x509 -newkey rsa:4096 \
  -keyout server.key -out server.crt \
  -days 365 -nodes \
  -subj "/CN=localhost"
```

```json
{
  "tlsKeyPath": "server.key",
  "tlsCertPath": "server.crt"
}
```

> Certificados auto-assinados causam avisos no navegador - use apenas em desenvolvimento local.

---

## Segurança e Boas Práticas

1. **Use uma senha forte** - nunca o padrão `IrisBOT@Root#123`.

2. **Não exponha a porta 3000 diretamente na internet.** Use Nginx ou Caddy como proxy reverso com TLS.

3. **Ative `trustProxy: true`** apenas se usar proxy reverso - caso contrário, o IP real dos clientes fica oculto.

4. O terminal web executa código no servidor. Trate o acesso a ele como acesso root.

5. **Cookies são `HttpOnly; SameSite=Strict`** - inacessíveis via JavaScript.

6. **Todos os eventos são auditados** - logins, execuções de comandos e tentativas bloqueadas ficam no log.

7. **IP Binding** - por padrão, a sessão é vinculada ao IP de origem. Para IPs dinâmicos, ative `disableIpBinding: true`.

---

> Próximo: [[Lista de Comandos|Comandos]] - veja tudo que a Íris sabe fazer.
