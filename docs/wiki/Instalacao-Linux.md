# Instalação no Linux

> Este guia funciona na maioria das distribuições baseadas em Debian/Ubuntu. Para Arch, Fedora e outras distros, consulte a seção de [gerenciadores de pacotes alternativos](#via-gerenciador-de-pacotes-da-distro).

## Sumário

1. [Pré-requisitos de Hardware](#pré-requisitos-de-hardware)
2. [Instalando o Node.js](#instalando-o-nodejs)
3. [Instalando a Íris](#instalando-a-íris)
4. [Configuração](#configuração)
5. [Executar em Segundo Plano](#executar-em-segundo-plano-pm2)
6. [Atualizando](#atualizando)
7. [Solução de Problemas](#solução-de-problemas)

---

## Pré-requisitos de Hardware

Escolha o perfil adequado ao seu uso:

### Básico - Testes ou uso mínimo

> Para 1 grupo com pouquíssimas mensagens. Exige conhecimento de Linux CLI.

| Componente | Mínimo |
|------------|--------|
| RAM | 512 MB DDR2 |
| CPU | Single-Core 1.8 GHz (ex: AMD Athlon 64) |
| Disco | 3 GB |
| Conexão | 50 Mbps |

### Normal - Uso moderado

> Até 10 grupos com volume comum de mensagens. Ideal para iniciantes.

| Componente | Mínimo |
|------------|--------|
| RAM | 2 GB DDR3 |
| CPU | Dual-Core 1.4 GHz (ex: Intel Celeron) |
| Disco | 4 GB |
| Conexão | 75 Mbps |

### Ultimate - Alta intensidade

> 10+ grupos com alto volume de mensagens.

| Componente | Mínimo |
|------------|--------|
| RAM | 4–8 GB DDR3 1600 MHz+ |
| CPU | Quad-Core 2.4 GHz+ (ex: Intel Core i3+) |
| Disco | 6 GB (SSD recomendado) |
| Conexão | 250 Mbps |

> A Íris é bem otimizada, mas não espere milagres em máquinas muito limitadas com dezenas de grupos ativos.

---

## Instalando o Node.js

### Via NodeSource (recomendado - Ubuntu/Debian)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v  # deve exibir v22.x.x
```

### Via nvm (qualquer distro - recomendado para VPS)

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install 22
nvm use 22
node -v
```

### Via gerenciador de pacotes da distro

```bash
# Arch Linux / Manjaro
sudo pacman -S nodejs npm

# Fedora / RHEL
sudo dnf install nodejs npm

# openSUSE
sudo zypper install nodejs npm
```

---

## Instalando a Íris

Execute os comandos abaixo em sequência. Você pode colar tudo de uma vez no terminal:

```bash
# Instalar dependências de sistema necessárias
sudo apt update && sudo apt upgrade -y
sudo apt install -y git build-essential python3 sqlite3 zip unzip

# Clonar o repositório
git clone https://github.com/KillovSky/Iris.git

# Entrar na pasta
cd Iris

# Instalar dependências Node.js
npm install
```

> **Erro no `canvas` ou `sharp`?** Veja a seção de [solução de problemas](#solução-de-problemas) abaixo.

---

## Configuração

```bash
# Criar o arquivo de configuração
cp databases/config.example.json databases/config.json

# Editar com nano (ou qualquer editor de sua preferência)
nano databases/config.json
```

### Método rápido via linha de comando

```bash
# Definir seu número como dono (formato: DDI+DDD+Número)
sed -i 's/MyNumber/55119987654321/g' databases/config.json

# Definir nova senha
sed -i 's/IrisBOT@Root#123/SuaSenhaSegura/g' databases/config.json

# Ativar pareamento por código (opcional)
sed -i 's/"pairingCode": false/"pairingCode": true/' databases/config.json
```

### Método visual

O `config.json` também pode ser editado pelo painel `/config` do Terminal Web (veja [[Terminal Web|Terminal-Web]]).


### Iniciar

```bash
npm start
```

Escaneie o QR Code com o WhatsApp ou use o código de pareamento se o habilitou.

---

## Executar em Segundo Plano (PM2)

```bash
# Instalar PM2
npm install -g pm2

# Iniciar a Íris
pm2 start npm --name iris -- start
pm2 save
pm2 startup   # siga as instruções para reinício automático no boot
```

```bash
# Gerenciamento
pm2 status          # ver status
pm2 logs iris       # logs em tempo real
pm2 restart iris    # reiniciar
pm2 stop iris       # parar
```

---

## Atualizando

```bash
cd Iris

# Guardar suas alterações locais (se houver)
git stash

# Baixar atualizações
git pull

# Reaplicar suas alterações
git stash pop

# Reinstalar dependências (caso tenha mudanças)
npm install

# Reiniciar
pm2 restart iris
```

### Descartando alterações locais (recomeçar do zero)

```bash
git reset --hard HEAD
git clean -fdx
git pull
npm install
```

> Este método apaga **todas** as alterações locais. Faça backup antes!

---

## Solução de Problemas

**`better-sqlite3` falha ao compilar**

```bash
sudo apt-get install -y build-essential python3
npm rebuild better-sqlite3
```

**`canvas` ou `sharp` com erros**

```bash
sudo apt-get install -y libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev
npm rebuild canvas
# Se ainda falhar, tente:
npm install sharp@0.30.7
```

**Permissão negada na porta 3000**

```bash
# Usar porta > 1024 (já é o padrão - apenas garanta que httpPort em config.json é 3000+)
# Alternativa: dar permissão ao Node
sudo setcap cap_net_bind_service=+ep $(which node)
```

**`python2` não encontrado**

```bash
sudo apt install -y python-is-python3
```

> Problemas não listados aqui? Consulte o [[Troubleshooting|Troubleshooting]] completo ou o [Discord](https://discord.gg/ZtN9UH7XZu).

---

## Dicas

- Use `npm run cli` para um menu interativo com dezenas de ferramentas: atualizar, reinstalar, configurar e mais.
- **Nunca dê permissão de dono para pessoas não confiáveis** - a Íris pode executar comandos de terminal via WhatsApp.
- Em VPS, prefira usar PM2 ou `systemd` para manter o bot rodando 24h.
