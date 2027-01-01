# Instalação no Windows

> Guia completo para instalar a Íris no Windows 10 ou 11.

## Sumário

1. [Pré-requisitos de Hardware](#pré-requisitos-de-hardware)
2. [Programas Necessários](#programas-necessários)
3. [Instalando a Íris](#instalando-a-íris)
4. [Configuração](#configuração)
5. [Etapas Finais](#etapas-finais)
6. [Atualizando](#atualizando)
7. [Solução de Problemas](#solução-de-problemas)

---

## Pré-requisitos de Hardware

### Básico - Testes / uso mínimo

| Componente | Mínimo |
|------------|--------|
| SO | Windows 10 64-bit |
| RAM | 4 GB DDR3 |
| CPU | Dual-Core 2.0 GHz |
| Disco | 5 GB livres |
| Internet | 50 Mbps |

### Normal - Uso moderado

| Componente | Mínimo |
|------------|--------|
| RAM | 8 GB DDR4 |
| CPU | Quad-Core 2.5 GHz |
| Disco | 6 GB livres (SSD recomendado) |
| Internet | 100 Mbps |

### Ultimate - Alta intensidade

| Componente | Mínimo |
|------------|--------|
| RAM | 16 GB DDR4+ |
| CPU | Hexa-Core 3.0 GHz+ |
| Disco | SSD NVMe 10 GB+ |
| Internet | 250 Mbps+ |

---

## Programas Necessários

### 1. Node.js 22.13 ou superior

> A Íris 2.2.0 exige Node.js 22.13 ou superior. As versões 1.x (ESM) pediam o Node 20.19.0 no Windows por causa dos pacotes `canvas` e `sharp`; na 2.0 o `canvas` é opcional e o projeto usa `@napi-rs/canvas`.

1. Acesse [nodejs.org/en/download](https://nodejs.org/en/download)
2. Baixe o instalador `.msi` da versão **LTS** mais recente (22.13 ou superior) para Windows 64-bit
3. Execute o instalador e marque **"Add to PATH"** e **"Install necessary tools"**

Verifique:

```cmd
node -v   # deve exibir v22.13.0 ou superior
npm -v    # deve exibir 10.x.x
```

### 2. Git (obrigatório)

1. Acesse [git-scm.com/download/win](https://git-scm.com/download/win)
2. Baixe e instale com as opções padrão
3. Marque **"Git Bash Here"** (adiciona opção no menu de contexto)

Verifique:

```bash
git --version
```

### 3. Python 3 (necessário para compilar pacotes nativos)

1. Acesse [python.org/downloads/windows](https://www.python.org/downloads/windows/)
2. Baixe e instale a versão mais recente do Python 3
3. **Marque "Add Python to PATH"** durante a instalação

### 4. Visual C++ Build Tools (necessário para compilar)

Execute no PowerShell como Administrador:

```powershell
npm install -g windows-build-tools
```

Ou baixe diretamente do site da Microsoft: [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)

---

## Instalando a Íris

> **Use sempre o Git Bash** (não o CMD nem o PowerShell) para os comandos abaixo.

Abra o **Git Bash** e execute:

```bash
# Navegar para o diretório desejado (sem espaços no caminho!)
# Bom:  cd /c/Projetos/
# Ruim: cd "/c/Users/Meu Nome/Projetos"

# Clonar o repositório
git clone https://github.com/KillovSky/Iris.git
cd Iris

# Instalar dependências
npm install
```

> O `npm install` pode demorar vários minutos no Windows. Aguarde a conclusão.

---

## Configuração

```bash
# Criar o arquivo de configuração
cp databases/config.example.json databases/config.json
```

Abra `databases/config.json` com o **VS Code**, **Bloco de Notas** ou qualquer editor e configure:

| Campo | Descrição |
|-------|-----------|
| `yourName` | Seu nome de usuário para o terminal web |
| `secretKey` | Senha - **troque o padrão antes de usar!** |
| `prefix` | Prefixo dos comandos (ex: `/`, `!`, `.`) |
| `owner` | Seu número no formato `["5511999887766@s.whatsapp.net"]` |

### Método rápido via Git Bash

```bash
# Definir seu número como dono
sed -i 's/MyNumber/55119987654321/g' databases/config.json

# Definir senha
sed -i 's/IrisBOT@Root#123/SuaSenhaSegura/g' databases/config.json
```

---

## Etapas Finais

No **Git Bash**, dentro da pasta `Iris`:

```bash
npm start
```

Um QR Code será exibido no terminal. Escaneie com o WhatsApp:

1. Abra o WhatsApp
2. **Dispositivos Vinculados → Vincular dispositivo**
3. Escaneie o QR Code

A Íris está pronta! 

---

## Atualizando

```bash
cd Iris

# Salvar alterações locais
git stash

# Baixar atualizações
git pull

# Reaplicar alterações
git stash pop

# Reinstalar dependências
npm install
```

### Descartando alterações (recomeçar do zero)

```bash
git reset --hard HEAD
git clean -fdx
git pull
npm install
```

---

## Solução de Problemas

**`canvas` ou `sharp` falham ao instalar**

Confirme que o Node.js é 22.13 ou superior. Se persistir:

```bash
npm install --ignore-scripts
npm rebuild
```

**`EACCES` - Permissão negada**

Execute o **Git Bash como Administrador** (clique com botão direito no ícone → "Executar como administrador").

**`python` não encontrado**

Reinstale o Python 3 marcando **"Add Python to PATH"** ou execute:

```bash
npm config set python python3
```

**Caminho com espaços ou caracteres especiais**

Clone em um diretório sem acentos ou espaços:

```bash
# Correto
cd /c/iris
git clone https://github.com/KillovSky/Iris.git

# Incorreto
cd "/c/Users/João Silva/Meus Projetos"
```

**Antivírus bloqueando arquivos**

Alguns antivírus (especialmente o Windows Defender) podem bloquear a instalação de módulos nativos. Adicione a pasta da Íris às exclusões temporariamente durante a instalação.

**Porta 3000 já em uso**

Edite `databases/config.json` e altere `httpPort` para outro valor (ex: `3001`).

> Problema não resolvido? Veja o [[Troubleshooting|Troubleshooting]] ou entre no [Discord](https://discord.gg/ZtN9UH7XZu).

---

## Dicas

- Use `npm run cli` no Git Bash para um menu interativo com ferramentas de manutenção.
- Para manter a Íris rodando mesmo após fechar o terminal, considere usar o **PM2** (instale com `npm install -g pm2`) ou configure como serviço do Windows.
- Nunca dê permissão de dono para pessoas não confiáveis - a Íris pode executar comandos do sistema.
