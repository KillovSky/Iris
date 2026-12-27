# Instalação Universal

> **Recomendado para iniciantes.** Este é o ponto de partida para qualquer sistema operacional.

## Sumário

1. [Pré-requisitos](#pré-requisitos)
2. [Instalação Passo a Passo](#instalação-passo-a-passo)
3. [Configuração](#3-configurar)
4. [Primeira Execução](#primeira-execução)
5. [Mantendo Rodando](#mantendo-rodando)
6. [Próximos Passos](#próximos-passos)

---

## Pré-requisitos

Antes de começar, verifique se você tem instalado:

```bash
node -v   # deve exibir v22.12.0 ou superior
npm -v    # deve exibir v10.0.0 ou superior
git --version
```

Caso não tenha o Node.js, baixe em [nodejs.org](https://nodejs.org) - use sempre a versão **LTS** mais recente.

> **Windows:** veja [[Instalar no Windows|Instalacao-Windows]] para os detalhes da instalação.

---

## Instalação Passo a Passo

### 1. Clonar o repositório

Abra o terminal na pasta onde deseja instalar a Íris e execute:

```bash
git clone https://github.com/KillovSky/Iris.git
cd Iris
```

> **Dica:** Escolha um diretório sem espaços ou caracteres especiais no caminho.
> -  `C:\Projetos\Iris` ou `/home/usuario/iris`
> -  `C:\Meus Projetos\Íris` (espaços e acentos podem causar problemas)

### 2. Instalar as dependências

```bash
npm install
```

Este passo pode demorar alguns minutos na primeira vez - são baixados todos os módulos necessários.

### 3. Configurar

```bash
# Criar o arquivo de configuração a partir do exemplo
cp databases/config.example.json databases/config.json
```

Abra `databases/config.json` em qualquer editor de texto e ajuste os campos obrigatórios:

| Campo | Descrição | Exemplo |
|-------|-----------|---------|
| `yourName` | Seu nome de usuário no terminal web | `"admin"` |
| `secretKey` | Senha de acesso - **nunca use o padrão em produção** | `"minha-senha-forte"` |
| `prefix` | Prefixo dos comandos no WhatsApp | `"/"` |
| `language` | Idioma padrão das respostas | `"pt-BR"` |
| `owner` | Seu número no formato internacional | `["5511999887766@s.whatsapp.net"]` |

> **Gere uma senha segura:**
> ```bash
> node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
> ```

### 4. Iniciar

```bash
npm start
```

---

## Primeira Execução

Na primeira inicialização, a Íris exibirá um **QR Code** no terminal.

**Para conectar:**

1. Abra o WhatsApp no seu celular
2. Vá em **Dispositivos Vinculados → Vincular dispositivo**
3. Escaneie o QR Code exibido no terminal

> **Prefere código de pareamento?** Edite `config.json` e defina `"pairingCode": true`. Um código de 8 dígitos será exibido - insira-o no WhatsApp em vez de escanear.

Após conectar, você verá a mensagem de inicialização no terminal e a Íris estará pronta para uso.

---

## Mantendo Rodando

Para manter a Íris ativa mesmo após fechar o terminal, use o **PM2**:

```bash
# Instalar PM2 globalmente
npm install -g pm2

# Iniciar a Íris com PM2
pm2 start npm --name iris -- start

# Salvar configuração (reinicia automaticamente após reboot)
pm2 save
pm2 startup  # siga as instruções exibidas
```

Comandos úteis do PM2:

```bash
pm2 status          # ver status dos processos
pm2 logs iris       # ver logs em tempo real
pm2 restart iris    # reiniciar
pm2 stop iris       # parar
```

---

## Variáveis de Ambiente

Para uso em servidores ou CI/CD, sobrescreva configurações via variáveis de ambiente:

```bash
IRIS_SECRET_KEY="minha-senha" \
IRIS_LANGUAGE="pt-BR" \
npm start
```

---

## Próximos Passos

- [[Configuração completa|Configuracao]] - ajuste fino de todos os parâmetros
- [[Terminal Web|Terminal-Web]] - gerencie a Íris pelo navegador
- [[Comandos disponíveis|Comandos]] - veja o que a Íris sabe fazer
- [[Guia de Desenvolvimento|Desenvolvimento]] - crie seus próprios comandos

---

> Encontrou algum problema? Consulte o [[Troubleshooting|Troubleshooting]] ou abra uma [issue](https://github.com/KillovSky/Iris/issues).
