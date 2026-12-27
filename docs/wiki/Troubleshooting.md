# Resolução de Problemas (Troubleshooting)

> Guia de diagnóstico e solução para os problemas mais comuns da Íris.

## Categorias

- [Instalação](#instalação)
- [Inicialização](#inicialização)
- [Conexão com WhatsApp](#conexão-com-whatsapp)
- [Comandos](#comandos)
- [Terminal Web](#terminal-web)
- [Performance](#performance)
- [Banco de Dados](#banco-de-dados)
- [Docker](#docker)

---

## Instalação

### `npm install` falha ou demora muito

```bash
# Limpar cache e tentar novamente
npm cache clean --force
rm -rf node_modules package-lock.json
npm install
```

Se ainda falhar, verifique a versão do Node:

```bash
node -v   # deve ser v22.12.0 ou superior
```

---

### `better-sqlite3` - falha ao compilar

**Linux/macOS:**

```bash
sudo apt-get install -y build-essential python3  # Ubuntu/Debian
# ou
sudo yum install -y gcc-c++ python3             # CentOS/RHEL

npm rebuild better-sqlite3
```

**Windows:**

```bash
# Como administrador no PowerShell
npm install -g windows-build-tools
npm rebuild better-sqlite3
```

---

### `canvas` - falha ao compilar

**Linux:**

```bash
sudo apt-get install -y libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev
npm rebuild canvas
```

**Termux:**

```bash
pkg install -y libjpeg-turbo libpng
npm rebuild canvas
```

**Solução alternativa (todos os SO):**

```bash
# Se canvas ainda falhar, use versão compatível do sharp (teste outras também)
npm install sharp@0.30.7
```

---

### `python` não encontrado

```bash
# Ubuntu/Debian
sudo apt install -y python-is-python3
```

---

## Inicialização

### `Error: Cannot find module '...'`

```bash
# Reinstalar dependências
rm -rf node_modules
npm install
```

---

### `Error: EADDRINUSE - port 3000 already in use`

```bash
# Linux/macOS - ver qual processo usa a porta
lsof -ti:3000 | xargs kill -9

# Windows
netstat -ano | findstr :3000
taskkill /PID NUMERO /F
```

Ou altere a porta no `databases/config.json`:

```json
{ "plugins": { "iris/terminal": { "httpPort": 3001 } } }
```

---

### `Error: config.json not found`

```bash
cp databases/config.example.json databases/config.json
```

---

### `SyntaxError` no `config.json`

O arquivo JSON tem erro de sintaxe. Valide:

```bash
node -e "JSON.parse(require('fs').readFileSync('databases/config.json', 'utf8'))"
```

Se retornar erro, o problema está na linha indicada. Verifique vírgulas, aspas e chaves.

---

### A Íris inicia mas para imediatamente

Veja os logs completos:

```bash
npm start 2>&1 | tee iris.log
```

Procure por `Error:` ou `FATAL:` nos logs.

---

## Conexão com WhatsApp

### QR Code expira antes de escanear

O QR Code dura ~20 segundos. Se expirar:

1. Reinicie a Íris - um novo QR será gerado
2. Prefira o **código de pareamento** (mais tempo para digitar):

```json
{ "pairingCode": true }
```

---

### `Session closed / Connection lost`

A sessão caiu. Causas comuns:

- Abriu o WhatsApp no celular com o mesmo número
- Conexão de internet instável
- WhatsApp detectou atividade suspeita

**Solução:**

```bash
# Reconectar (geralmente basta reiniciar)
npm start

# Se pedir novo QR, sua sessão foi invalidada
# Isso é normal - escaneie novamente
```

---

### Sessão pede QR toda vez que reinicia

Os arquivos de sessão não estão sendo persistidos. Verifique se a pasta `sessions/` existe e tem permissão de escrita:

```bash
ls -la sessions/
chmod 755 sessions/
```

No Docker, verifique se `/app/databases` está mapeado em um volume persistente (a sessão fica em `databases/sessions`).

---

### `Error: rate-overlimit`

O WhatsApp bloqueou temporariamente por excesso de mensagens. Aguarde alguns minutos antes de reiniciar.

Configure o **antispam** para reduzir o risco:

```json
{
  "plugins": {
    "iris/antispam": {
      "maxMessages": 5,
      "windowMs": 10000
    }
  }
}
```

---

## Comandos

### Comandos não respondem

1. Verifique se está usando o prefixo correto (o `config.json` fornecido usa `!`)
2. Confirme que a Íris está realmente conectada (sessão ativa)
3. Teste com `/ping` - se não responder, há problema de conexão
4. Verifique os logs para erros

---

### `Você não tem permissão` em comando próprio

Seu número não está configurado como dono:

```bash
# Verificar dono atual
cat databases/config.json | grep owner

# Adicionar número (formato internacional sem +)
# Ex: 5511999887766
sed -i 's/MyNumber/5511999887766/g' databases/config.json
```

---

### Comando de grupo não funciona no PV

Comandos com `groupOnly: true` só funcionam em grupos. Use-os em um grupo onde a Íris é membro.

---

### Sticker não cria / Canvas com erro

```bash
# Verificar se canvas está instalado
node -e "require('canvas')"

# Se falhar, reinstalar com dependências nativas
sudo apt-get install -y libcairo2-dev libpango1.0-dev libjpeg-dev
npm rebuild canvas
```

---

## Terminal Web

### Não consigo acessar o terminal

1. **Confirme que a Íris está rodando**
2. **IP correto:**
   - Acesso local: `http://localhost:3000`
   - Rede local: `http://192.168.x.x:3000` (veja o IP nos logs de inicialização)
3. **Firewall:** verifique se a porta 3000 não está bloqueada
4. **Credenciais:** confira `yourName` e `secretKey` no `config.json`

---

### Fui redirecionado para `/blocked` ou `/hacked`

Seu IP foi bloqueado por tentativas de login. Soluções:

```bash
# Via API (se conseguir autenticar de outro IP)
curl -X DELETE http://localhost:3000/api/ips/SEU_IP \
  -H "Authorization: Bearer TOKEN"

# Reiniciar a Íris reseta o rate limiting
pm2 restart iris
```

---

### Login mostra "IP não disponível" ou "IP não detectado"

O navegador detecta o IP externo do cliente via `api.ipify.org` antes do login para fazer IP-binding correto da sessão. Se a detecção falhar, a sessão continua funcionando normalmente - apenas o binding fica menos preciso.

**Diagnóstico:**

```bash
# Verificar se o navegador consegue acessar ipify.org
# (abre o DevTools → Network e observa a chamada a api.ipify.org)

# Testar manualmente no terminal do servidor
curl https://api.ipify.org/?format=json
```

**Causas e soluções:**

| Causa | Solução |
|-------|---------|
| Servidor sem saída para internet | Normal em ambientes fechados - não é um erro |
| Firewall bloqueando `api.ipify.org` | Libere egress para `api.ipify.org:443` ou ignore (funcional) |
| CSP header ausente | Atualizado na 2.0.0 Coffee - headers CSP corretos são enviados automaticamente |
| Timeout de rede (> 10s) | Ambiente com alta latência - aumentar `IP_DETECT_TIMEOUT_MS` no `login.js` se necessário |

> O login funciona normalmente mesmo sem IP detectado. O servidor usará o IP que enxerga na conexão TCP para o rate limiting.

---
### Terminal Web retorna erro 502 atrás de Nginx

Verifique se o Nginx está passando o header de upgrade corretamente para Socket.IO:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

E ative `trustProxy` no config:

```json
{ "plugins": { "iris/terminal": { "trustProxy": true } } }
```

---

## Performance

### Memória crescendo sem parar

1. Verifique se há memory leak em plugins personalizados (subscriptions não canceladas)
2. Reinicie periodicamente com PM2:

```bash
# Reiniciar automaticamente se usar mais de 500 MB
pm2 start npm --name iris -- start --max-memory-restart 500M
```

---

### Respostas lentas em grupos com muitas mensagens

Ative o **antispam** com janela menor para reduzir processamento:

```json
{
  "plugins": {
    "iris/antispam": {
      "enabled": true,
      "maxMessages": 3,
      "windowMs": 5000
    }
  }
}
```

---

## Banco de Dados

### `Error: database is locked`

O SQLite não suporta múltiplos writers simultâneos. Causas:

- Múltiplas instâncias da Íris apontando para o mesmo banco
- Processo anterior não encerrou corretamente

```bash
# Matar processos Node.js
pkill -f "node.*iris"

# Verificar lock files
ls databases/*.db-wal databases/*.db-shm
# Se existirem e a Íris não estiver rodando, remova-os
```

---

### Banco corrompido

```bash
# Fazer backup
cp databases/iris.db databases/iris.db.backup

# Verificar integridade
sqlite3 databases/iris.db "PRAGMA integrity_check;"

# Se corrompido, restaurar backup (se existir)
ls databases/backups/
cp databases/backups/ULTIMO_BACKUP.db databases/iris.db
```

---

## Docker

### Contêiner para imediatamente após iniciar

```bash
# Ver logs do contêiner
docker logs iris

# Para Stack Swarm
docker service logs iris_iris --tail 50
```

---

### QR Code não aparece nos logs do Docker

```bash
# Docker Compose
docker compose logs -f iris

# Docker direto
docker logs -f iris
```

---

### Sessão perde após reiniciar o contêiner

A pasta `databases` não está persistida. Verifique o `docker-compose.yml`:

```yaml
volumes:
  - ./databases:/app/databases  # a sessão fica em databases/sessions
```

---

## Ainda com problemas?

Se nenhuma solução acima resolver:

1. Colete os logs completos: `npm start 2>&1 | tee iris-debug.log`
2. Prepare as informações:
   - Versão da Íris (`cat package.json | grep version`)
   - SO e versão
   - Versão do Node.js (`node -v`)
   - Mensagem de erro completa
3. Busque por issues similares: [github.com/KillovSky/Iris/issues](https://github.com/KillovSky/Iris/issues)
4. Abra uma issue ou entre em contato:
   - [Discord](https://discord.gg/ZtN9UH7XZu)
   - [Telegram](https://t.me/PROJETOIRIS)
