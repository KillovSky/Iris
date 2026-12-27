# Perguntas Frequentes (FAQ)

## Categorias

- [Instalação e Requisitos](#instalação-e-requisitos)
- [Configuração e Uso](#configuração-e-uso)
- [WhatsApp e Conexão](#whatsapp-e-conexão)
- [Comandos](#comandos)
- [Terminal Web](#terminal-web)
- [Desenvolvimento](#desenvolvimento)
- [Erros Comuns](#erros-comuns)

---

## Instalação e Requisitos

** Qual versão do Node.js devo usar?**

- **Todos os sistemas:** Node.js 22.12 ou superior (LTS mais recente)

---

** Preciso de um servidor para rodar a Íris?**

Não necessariamente. A Íris funciona em:
- Computador pessoal (Linux, Windows, macOS)
- Celular Android via Termux
- VPS / servidor em nuvem
- Contêiner Docker

Para uso contínuo 24/7, um servidor VPS ou celular sempre ligado é recomendado.

---

** A Íris funciona no macOS?**

Sim! O guia oficial ainda não cobre macOS, mas siga o [[Guia Universal|Instalacao-Universal]] - os comandos são praticamente os mesmos do Linux. Instale o Node.js via `nvm` ou Homebrew.

---

** Quanto de RAM a Íris consome?**

A Íris consome em torno de **100–300 MB** de RAM em uso normal, dependendo do número de grupos e volume de mensagens. O núcleo sozinho fica bem abaixo de 50 MB.

---

** Posso rodar múltiplas instâncias da Íris?**

Cada instância precisa de seu próprio número de WhatsApp. Você pode rodar múltiplas instâncias em máquinas diferentes ou como contêineres Docker separados (cada um com sua própria sessão).

---

## Configuração e Uso

** Onde fica o arquivo de configuração?**

Em `databases/config.json`. Crie-o a partir do template:

```bash
cp databases/config.example.json databases/config.json
```

---

** Como adicionar múltiplos donos?**

Edite `databases/config.json`:

```json
{
  "owner": [
    "5511999887766@s.whatsapp.net",
    "5521988776655@s.whatsapp.net"
  ]
}
```

---

** Como mudar o prefixo dos comandos?**

No `config.json`, altere o campo `prefixes` (lista de prefixos aceitos):

```json
{ "prefixes": ["!"] }
```

---

** Como criar comandos simples sem programar?**

Use os **comandos dinâmicos** em `databases/dynamic-commands.json`:

```json
[{ "command": "site", "reply": "🌐 https://killovsky.github.io/Iris", "enabled": true }]
```

O arquivo é relido automaticamente a cada 30 segundos.

---

** O que é o `npm run cli`?**

Um menu interativo com ferramentas de manutenção: atualizar, reinstalar dependências, configurar, fazer backup e muito mais. Execute:

```bash
npm run cli
```

---

## WhatsApp e Conexão

** A sessão cai com frequência. O que fazer?**

1. Verifique a qualidade da conexão à internet
2. Certifique-se de que não há outra sessão ativa com o mesmo número
3. Não use o WhatsApp no celular principal enquanto a Íris estiver conectada com aquele número
4. Configure PM2 ou Termux:Boot para reinicialização automática

---

** Posso usar meu número pessoal?**

Tecnicamente sim, mas **não é recomendado**. Usar um número dedicado evita:
- Perda do histórico de mensagens pessoais
- Confusão entre mensagens pessoais e do bot
- Risco de ban do número caso a Íris seja usada indevidamente

---

** O QR Code expirou antes de eu escanear. O que fazer?**

Reinicie a Íris com `npm start`. Um novo QR Code será gerado. Você tem cerca de 20 segundos para escanear.

Para mais tempo, ative o **código de pareamento** em vez do QR:

```json
{ "pairingCode": true }
```

---

** A Íris pode ser banida pelo WhatsApp?**

Sim, como qualquer bot que automatiza o WhatsApp. Para reduzir o risco:
- Não envie mensagens em massa não solicitadas (spam)
- Respeite os limites de mensagens por minuto
- Use o **antispam** integrado para evitar flood
- Não automatize grupos sem consentimento dos membros

---

** A Íris funciona com múltiplos grupos simultaneamente?**

Sim! A Íris gerencia múltiplos grupos sem problemas. O desempenho depende do hardware - veja os [[requisitos de hardware|Instalacao-Linux#pré-requisitos-de-hardware]].

---

## Comandos

** Como ver todos os comandos disponíveis?**

Envie `!ajuda` ou `!menu` no WhatsApp, ou consulte a [[Lista de Comandos|Comandos]] na Wiki.

---

** Um comando não funciona. O que verifico?**

1. Verifique se está usando o prefixo correto (o `config.json` fornecido usa `!`)
2. Confirme se tem as permissões necessárias (dono, admin, etc.)
3. Verifique se o comando precisa de argumento (`/yt Nome da Música`)
4. Consulte o [[Troubleshooting|Troubleshooting]] para erros específicos

---

** Como desativar um comando específico?**

Atualmente, a desativação granular de comandos built-in requer editar o código. Para comandos dinâmicos, basta definir `"enabled": false` no JSON.

---

## Terminal Web

** Não consigo acessar o Terminal Web. O que fazer?**

1. Confirme que a Íris está rodando
2. Use o IP correto: local (`localhost:3000`) ou da rede (`192.168.x.x:3000`)
3. Verifique se não há firewall bloqueando a porta 3000
4. Confira as credenciais em `databases/config.json`

---

** O login exibe "IP não disponível" ou "IP não detectado". É um problema?**

Não é um erro crítico - a Íris ainda funciona normalmente. O IP externo é detectado pelo **navegador** via `api.ipify.org` para fazer IP-binding da sessão (vincular o cookie ao IP correto mesmo atrás de proxy reverso).

Causas comuns:
- O servidor bloqueia conexões de saída para `api.ipify.org` - o navegador ainda tenta acessar diretamente
- Timeout de rede excedido (padrão: 10 segundos)
- Bloqueio de CORS em ambientes muito restritivos

Impacto: sem IP binding externo, a sessão fica vinculada ao IP que o servidor enxerga na conexão (pode ser o IP do proxy reverso). O login e todas as funcionalidades continuam operando normalmente.

---

** Meu IP foi bloqueado no Terminal Web. Como desbloquear?**

```bash
# Via API REST
curl -X DELETE http://localhost:3000/api/ips/SEU_IP \
  -H "Authorization: Bearer SEU_TOKEN"
```

Ou reinicie a Íris - o rate limiting é resetado ao reiniciar.

---

** O Terminal Web é seguro para expor na internet?**

Com as devidas precauções, sim:
- Use um proxy reverso (Nginx/Caddy) com TLS
- Use uma senha forte e única
- Ative o rate limiting (já vem habilitado por padrão)
- Nunca exponha a porta 3000 diretamente

---

** Como criar comandos sem escrever código TypeScript?**

Use o **Gerador de Comandos** em `/command-generator` no Terminal Web. Ele permite criar comandos dinâmicos via interface visual e exportar direto para `databases/dynamic-commands.json`. O plugin `iris/dynamic-commands` recarrega o arquivo automaticamente a cada 30 segundos (configurável).

---

** Como ver o uso de memória e CPU da Íris em tempo real?**

Acesse `/stats` no Terminal Web após fazer login. A página exibe uptime, uso de memória RSS/heap, CPU, total de comandos executados e conexões WebSocket ativas, tudo atualizado a cada segundo.

---


## Desenvolvimento

** Preciso saber TypeScript para criar comandos?**

Para comandos simples, você pode usar os **comandos dinâmicos** (JSON puro, sem código). Para comandos avançados, TypeScript é necessário - o [[Guia de Desenvolvimento|Desenvolvimento]] explica tudo do zero.

---

** Meu PR foi recusado. Por quê?**

As razões mais comuns:
- Strings hardcoded (use chaves i18n)
- Código em português (use EN-US)
- Import direto entre módulos (use o Indexer)
- TypeScript com erros

Leia o [[Guia de Contribuição|Contribuicao]] antes de abrir um PR.

---

## Erros Comuns

**`Error: Cannot find module 'better-sqlite3'`**

```bash
npm rebuild better-sqlite3
# Se falhar:
npm install better-sqlite3 --build-from-source
```

**`Error: Session not found`**

Exclua a pasta de sessões e reconecte:

```bash
rm -rf sessions/
npm start
```

**`Port 3000 already in use`**

Algum processo já está usando a porta. Mude `httpPort` no config ou encerre o processo:

```bash
# Linux/Mac
lsof -ti:3000 | xargs kill -9

# Windows
netstat -ano | findstr :3000
taskkill /PID NUMERO_DO_PID /F
```

**`canvas` falha ao instalar**

No Linux:
```bash
sudo apt-get install -y libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev
npm rebuild canvas
```


---

> Não encontrou sua resposta? Veja o [[Troubleshooting|Troubleshooting]] completo ou pergunte no [Discord](https://discord.gg/ZtN9UH7XZu).
