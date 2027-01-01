# Docker - Guia Completo

> Deploy da Íris em contêineres Docker para servidores, garantindo isolamento, portabilidade e fácil atualização.

## Sumário

1. [Quando Usar Docker](#quando-usar-docker)
2. [Pré-requisitos](#pré-requisitos)
3. [Docker Compose (padrão)](#docker-compose-padrão)
4. [Docker Swarm (cluster)](#docker-swarm-cluster)
5. [Portainer - Interface Visual](#portainer---interface-visual)
6. [Build Local](#build-local)
7. [Volumes e Persistência](#volumes-e-persistência)
8. [Segurança](#segurança)
9. [Solução de Problemas](#solução-de-problemas)

---

## Quando Usar Docker

| Cenário | Docker? |
|---------|---------|
| Servidor VPS / Cloud | Recomendado |
| Múltiplos serviços no mesmo servidor | Recomendado |
| Desenvolvimento local | Opcional |
| Celular (Termux) | Não aplicável |

---

## Pré-requisitos

### Instalar o Docker (Ubuntu 22.04 / 24.04)

```bash
# Remover versões antigas
for pkg in docker.io docker-doc docker-compose docker-compose-v2 podman-docker containerd runc; do
    sudo apt-get remove $pkg
done

# Adicionar repositório oficial
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# Instalar
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Verificar
sudo docker run hello-world
```

### Usar Docker sem `sudo` (opcional)

```bash
sudo usermod -aG docker $USER
# Faça logout e login novamente para aplicar
```

---

## Docker Compose (padrão)

### 1. Copiar o arquivo de exemplo

```bash
cp docs/wiki/docker/docker-compose.example.yml docker-compose.yml
```

O arquivo de exemplo tem este conteúdo:

```yaml
# Exemplo de Docker Compose para a Íris 2.2.0.
# Copie para a raiz do projeto como docker-compose.yml e rode: docker compose up -d
services:
  iris:
    build: .
    image: iris:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      # config.json, bancos SQLite, sessão do WhatsApp (databases/sessions)
      # e backups (databases/backups) ficam todos nesta pasta.
      - ./databases:/app/databases
    environment:
      - NODE_ENV=production
```

### 2. Configurar

```bash
# Criar config.json antes de iniciar
cp databases/config.example.json databases/config.json
nano databases/config.json   # defina yourName, secretKey e owner
```

### 3. Iniciar

```bash
docker compose up -d

# Ver logs em tempo real
docker compose logs -f iris

# Parar
docker compose down
```

### 4. Acessar o Terminal Web

Após inicializar, acesse: `http://SEU_IP:3000`

---

## Docker Swarm (cluster)

Para deploy em cluster com alta disponibilidade:

### Inicializar o Swarm

```bash
sudo docker swarm init
```

### Deploy

```bash
docker stack deploy -c docs/wiki/docker/docker-compose-swarm.example.yml iris
```

Stack completa para Swarm:

```yaml
# Exemplo de stack para Docker Swarm.
# Construa a imagem antes (docker build -t iris:latest .) e rode:
# docker stack deploy -c docs/wiki/docker/docker-compose-swarm.example.yml iris
services:
  iris:
    image: iris:latest
    deploy:
      replicas: 1   # a sessão do WhatsApp é exclusiva por número
      restart_policy:
        condition: on-failure
        delay: 5s
        max_attempts: 3
    volumes:
      - iris_data:/app/databases
    networks:
      - iris_network
    ports:
      - "3000:3000"

volumes:
  iris_data:

networks:
  iris_network:
    driver: overlay
```

### Gerenciar o Swarm

```bash
# Ver serviços
docker service ls

# Logs
docker service logs iris_iris -f

# Escalar (não recomendado para a Íris)
docker service scale iris_iris=1

# Atualizar imagem
docker service update --image iris:latest iris_iris
```

> **Mantenha `replicas: 1`** - a sessão WhatsApp é exclusiva por número de telefone. Múltiplas réplicas causariam conflito de sessão.

---

## Portainer - Interface Visual

O Portainer facilita o gerenciamento de contêineres via interface web.

### Instalar o Portainer no Swarm

```bash
# Criar rede overlay
docker network create --driver overlay --attachable minha_rede

# Baixar e implantar Portainer
curl -L https://downloads.portainer.io/ce2-21/portainer-agent-stack.yml -o portainer-agent-stack.yml
docker stack deploy -c portainer-agent-stack.yml portainer
```

### Acessar

```
https://localhost:9443
```

Crie usuário admin e senha (mínimo 12 caracteres).

### Implantar a Íris pelo Portainer

1. Acesse **Stacks → Add Stack**
2. Nomeie como `iris`
3. Cole o conteúdo do `docker-compose.yml`
4. Clique **Deploy the stack**
5. Acesse os logs clicando no serviço para ver o QR Code

---

## Build Local

Se quiser construir a imagem você mesmo:

```bash
# Build
docker build -t iris:local .

# Executar
docker run -d \
  --name iris \
  -p 3000:3000 \
  -v $(pwd)/databases:/app/databases \
  iris:local

# Logs
docker logs -f iris
```

---

## Volumes e Persistência

| Volume | Conteúdo | Por que persistir |
|--------|----------|-------------------|
| `databases/` (bind ou volume em `/app/databases`) | `config.json`, bancos SQLite (usuários, XP, grupos), sessão do WhatsApp (`sessions/`) e backups (`backups/`) | Não perder dados nem precisar de novo QR Code ao reiniciar |

> Nunca delete os volumes sem antes fazer backup!

### Fazer backup manual dos volumes

```bash
docker run --rm \
  -v iris_databases:/data \
  -v $(pwd):/backup \
  alpine tar czf /backup/iris-backup-$(date +%Y%m%d).tar.gz /data
```

---

## Segurança

- **Nunca exponha a porta 3000 diretamente na internet** sem um proxy reverso (Nginx, Caddy, Traefik)
- Configure TLS no proxy reverso, não no contêiner
- Use Docker Secrets para a `secretKey` em produção:

```bash
echo "minha-senha-ultra-segura" | docker secret create iris_secret_key -
```

### Exemplo básico de proxy reverso com Nginx

```nginx
server {
    listen 443 ssl;
    server_name iris.seudominio.com;

    ssl_certificate     /etc/letsencrypt/live/iris.seudominio.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/iris.seudominio.com/privkey.pem;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

---

## Solução de Problemas

**Contêiner para imediatamente após iniciar**

```bash
docker logs iris   # ver o erro
```

**Sessão WhatsApp pedindo novo QR após reiniciar**

Verifique se `/app/databases` está mapeado em um volume ou pasta persistente no `docker-compose.yml`, pois a sessão fica em `databases/sessions`.

**Porta 3000 já em uso**

```bash
# Ver qual processo está usando
sudo lsof -i :3000

# Mudar a porta no docker-compose.yml
ports:
  - "3001:3000"   # porta externa 3001 → interna 3000
```

**Atualizar para nova versão da imagem**

```bash
docker compose pull
docker compose up -d
# ou no Swarm:
docker service update --image iris:latest iris_iris
```

> Problemas não resolvidos? Veja o [[Troubleshooting|Troubleshooting]] ou entre no [Discord](https://discord.gg/ZtN9UH7XZu).

---

*Tutorial Docker Swarm originalmente contribuído por [@hypegg](https://github.com/hypegg) na PR [#621](https://github.com/KillovSky/Iris/pull/621).*
