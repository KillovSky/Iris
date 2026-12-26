# Como Atualizar

> Mantenha sua Íris sempre com as últimas correções e funcionalidades.

## Sumário

1. [Atualização Simples (sem alterações locais)](#atualização-simples)
2. [Atualização Preservando Alterações](#atualização-preservando-alterações)
3. [Resolver Conflitos](#resolver-conflitos)
4. [Recomeçar do Zero](#recomeçar-do-zero)
5. [Atualização com Docker](#atualização-com-docker)
6. [Usando o Toolbox](#usando-o-toolbox)

---

## Atualização Simples

Se você **não fez alterações locais** no código:

```bash
cd Iris

# Baixar atualizações
git pull

# Reinstalar dependências (caso haja novas)
npm install

# Reiniciar
npm start
# ou com PM2:
pm2 restart iris
```

---

## Atualização Preservando Alterações

Se você **modificou arquivos** (config, comandos, plugins) e quer manter:

```bash
cd Iris

# 1. Guardar suas alterações temporariamente
git stash

# 2. Baixar atualizações
git pull

# 3. Reaplicar suas alterações
git stash pop

# 4. Reinstalar dependências
npm install

# 5. Reiniciar
pm2 restart iris
```

### O que é o `git stash`?

O stash é uma área temporária do Git que guarda suas alterações sem fazer commit. Comandos úteis:

| Comando | Descrição |
|---------|-----------|
| `git stash` | Guarda todas as alterações locais |
| `git stash list` | Lista stashes salvos |
| `git stash apply` | Restaura o stash mais recente (mantém no stash) |
| `git stash pop` | Restaura e remove o stash mais recente |
| `git stash drop` | Remove o stash mais recente sem restaurar |

---

## Resolver Conflitos

Se o `git stash pop` ou `git pull` apontar conflitos:

```
CONFLICT (content): Merge conflict in src/modules/commands/ping/index.ts
```

Você terá que resolver manualmente. O Git marca os conflitos assim:

```
<<<<<<< HEAD
// Seu código
=======
// Código novo do repositório
>>>>>>> origin/main
```

**Opções:**

1. **Editar e resolver manualmente** - abra o arquivo, escolha qual versão manter e remova as marcações `<<<<<<<`, `=======`, `>>>>>>>`.

2. **Aceitar a versão do repositório** (descarta suas alterações no arquivo):
   ```bash
   git checkout --theirs src/modules/commands/ping/index.ts
   ```

3. **Aceitar sua versão** (descarta a versão nova):
   ```bash
   git checkout --ours src/modules/commands/ping/index.ts
   ```

Após resolver:

```bash
git add .
git stash drop  # limpar o stash
npm install
pm2 restart iris
```

---

## Recomeçar do Zero

> **Atenção:** Este método apaga **todas** as alterações locais. Faça backup primeiro!

```bash
cd Iris

# Descartar todas as alterações locais
git reset --hard HEAD

# Remover arquivos não rastreados (gerados localmente)
git clean -fdx

# Baixar versão mais recente
git pull

# Reinstalar dependências
npm install

# Configurar novamente e iniciar
cp databases/config.example.json databases/config.json
nano databases/config.json  # configure seus dados
npm start
```

---

## Atualização com Docker

```bash
# Docker Compose
docker compose pull
docker compose up -d

# Docker Swarm
docker service update --image iris:latest iris_iris
```

---

## Usando o Toolbox

O `toolbox` é um menu interativo que simplifica manutenções:

```bash
npm run cli
```

Selecione a opção de atualização no menu. O toolbox cuida do `git pull`, `npm install` e reinicialização automaticamente.

---

## Como Saber se Há Atualizações

- **GitHub:** Acesse [github.com/KillovSky/Iris](https://github.com/KillovSky/Iris) e clique em **Watch → Releases** para receber notificações
- **Discord:** Anúncios de novas versões em [discord.gg/ZtN9UH7XZu](https://discord.gg/ZtN9UH7XZu)
- **Telegram:** [@PROJETOIRIS](https://t.me/PROJETOIRIS)
- **Plugin `iris/update-checker`:** A própria Íris verifica atualizações disponíveis no GitHub automaticamente

---

> Veja o que mudou em cada versão: [[Changelog|Changelog]]
