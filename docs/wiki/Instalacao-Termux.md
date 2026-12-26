# Instalação no Termux (Android)

> Execute a Íris diretamente no seu celular Android. Sem precisar de PC ou servidor.

## Sumário

1. [O que é o Termux?](#o-que-é-o-termux)
2. [Pré-requisitos de Hardware](#pré-requisitos-de-hardware)
3. [Preparar o Termux](#preparar-o-termux)
4. [Instalando a Íris](#instalando-a-íris)
5. [Configuração](#configuração)
6. [Etapas Finais e Conexão](#etapas-finais-e-conexão)
7. [Manter Rodando Automaticamente](#manter-rodando-automaticamente)
8. [Atualizando](#atualizando)
9. [Solução de Problemas](#solução-de-problemas)

---

## O que é o Termux?

Termux é um emulador de terminal para Android que fornece um ambiente Linux completo diretamente no seu celular. Com ele, é possível instalar Node.js, rodar servidores e executar a Íris sem precisar de um computador.

---

## Pré-requisitos de Hardware

### Básico - Testes / 1 grupo

> Exige customizações (ROOT, Custom ROM) para funcionar bem.

| Componente | Mínimo |
|------------|--------|
| Android | 7.1.2+ ARM64 |
| RAM | 3 GB LPDDR3 |
| CPU | Quad-Core 1.4 GHz |
| Disco | 4 GB livres |
| Internet | 4G / Wi-Fi 80 Mbps |

Exemplo: Samsung Galaxy J6 Plus

### Normal - Até 10 grupos

| Componente | Mínimo |
|------------|--------|
| RAM | 4 GB LPDDR4 |
| CPU | Octa-Core 1.8 GHz |
| Disco | 5 GB livres |
| Internet | Wi-Fi 5 GHz / 120 Mbps |

### Ultimate - Alta intensidade

| Componente | Mínimo |
|------------|--------|
| RAM | 6–8 GB LPDDR5 |
| CPU | Octa-Core 2 GHz+ |
| Disco | 6 GB livres |
| Internet | Wi-Fi 5/6 GHz / 250 Mbps |

Exemplo testado: **Xiaomi Poco F3** (Custom ROM, Root, sem GApps) - roda tudo!

---

## Preparar o Termux

> **Importante:** Instale o Termux pelo **F-Droid**, não pela Play Store. A versão da Play Store está desatualizada e não recebe mais atualizações.

**Apps necessários:**
- [Termux (F-Droid)](https://f-droid.org/pt_BR/packages/com.termux/)

**Opcional (para editar arquivos pelo gerenciador):**
- [Termux:API (F-Droid)](https://f-droid.org/packages/com.termux.api/)

Após instalar, abra o Termux e execute:

```bash
# Atualizar pacotes
pkg update && pkg upgrade -y

# Instalar dependências
pkg install -y nodejs git python make clang

# Verificar versão do Node
node -v  # deve mostrar v22.x.x ou superior
```

---

## Instalando a Íris

```bash
# Clonar o repositório
git clone https://github.com/KillovSky/Iris.git
cd Iris

# Instalar dependências (pode demorar - aguarde)
npm install
```

> O `npm install` pode demorar 5–15 minutos em celulares mais simples. Deixe a tela ativa e o Termux aberto.

---

## Configuração

```bash
# Criar arquivo de configuração
cp databases/config.example.json databases/config.json
```

### Método 1 - Via linha de comando (mais rápido)

```bash
# Substituir o número padrão pelo seu (DDI+DDD+Número)
sed -i 's/MyNumber/55119987654321/g' databases/config.json

# Trocar a senha padrão
sed -i 's/IrisBOT@Root#123/SuaSenhaAqui/g' databases/config.json

# Ativar pareamento por código (recomendado no celular)
sed -i 's/"pairingCode": false/"pairingCode": true/' databases/config.json
```

### Método 2 - Usando o nano (editor de texto no terminal)

```bash
nano databases/config.json
```

Navegue usando as setas do teclado do Termux. Quando terminar:
- `Ctrl + O` para salvar
- `Ctrl + X` para sair

### Método 3 - Usando o gerenciador de arquivos

1. Execute `termux-setup-storage` e conceda a permissão
2. Abra o **gerenciador de arquivos** do seu celular
3. Navegue até `Armazenamento Interno → Android → data → com.termux → files → home → Iris → databases`
4. Abra `config.json` com um editor de código (ex: [Acode](https://play.google.com/store/apps/details?id=com.foxdebug.acodefree))

---

## Etapas Finais e Conexão

```bash
cd ~/Iris
npm start
```

Você terá algumas formas de conectar o WhatsApp:

### Usando código de pareamento (recomendado)

Com `pairingCode: true` no config, um **código de 8 dígitos** será exibido.

1. No WhatsApp: **Dispositivos Vinculados → Conectar um Aparelho → Conectar usando Número**
2. Digite o código exibido no terminal
3. Aguarde a conexão

### Usando outro celular para escanear o QR

1. Com o QR Code visível no Termux, tire uma foto com outro celular
2. No WhatsApp do celular principal: **Dispositivos Vinculados → Escanear QR**
3. Use a foto para escanear

### Usando tela dividida (modo ninja)

1. Reduza a fonte do Termux com gesto de pinça
2. Ative o **modo tela dividida**: Termux + WhatsApp
3. Escaneie o QR diretamente da tela do Termux com a câmera do WhatsApp

---

## Manter Rodando Automaticamente

Para iniciar a Íris automaticamente quando o celular ligar:

1. Instale o [Termux:Boot (F-Droid)](https://github.com/termux/termux-boot/releases)
2. Abra o Termux:Boot uma vez para ativar
3. Crie o script de inicialização:

```bash
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/iris.sh << 'EOF'
#!/data/data/com.termux/files/usr/bin/sh
cd ~/Iris
npm start &
EOF
chmod +x ~/.termux/boot/iris.sh
```

---

## Atualizando

```bash
cd ~/Iris

# Salvar alterações locais (se houver)
git stash

# Baixar atualizações
git pull

# Reaplicar alterações
git stash pop

# Reinstalar dependências se necessário
npm install
```

### Recomeçando do zero

```bash
git reset --hard HEAD
git clean -fdx
git pull
npm install
```

---

## Solução de Problemas

**`canvas` falha ao compilar**

```bash
pkg install -y libjpeg-turbo libpng
npm rebuild canvas
# Se ainda falhar:
npm install sharp@0.30.7
```

**Espaço em disco insuficiente**

```bash
df -h               # verificar espaço
npm cache clean --force
```

**Termux encerrando sozinho**

Vá nas configurações do Android → Bateria → Íris/Termux → Desative "Otimização de bateria". Em alguns celulares, o Android mata processos em segundo plano agressivamente.

**`node: command not found` após reiniciar**

```bash
pkg install nodejs
```

> Problema não resolvido? Veja o [[Troubleshooting|Troubleshooting]] ou entre no [Discord](https://discord.gg/ZtN9UH7XZu).

---

## Dicas

- Use `npm run cli` para um menu interativo com ferramentas de manutenção.
- **Nunca dê acesso de dono a pessoas não confiáveis** - a Íris pode executar comandos do sistema.
- Em conexões móveis (4G/5G), a sessão pode cair eventualmente. Configure o PM2 ou Termux:Boot para reinicialização automática.
