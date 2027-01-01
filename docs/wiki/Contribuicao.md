# Guia de Contribuição

> Obrigado por querer melhorar a Íris! Este guia explica como contribuir de forma eficaz.

## Sumário

1. [Como Posso Ajudar?](#como-posso-ajudar)
2. [Configurar o Ambiente](#configurar-o-ambiente)
3. [Convenções Obrigatórias](#convenções-obrigatórias)
4. [Abrindo uma Issue](#abrindo-uma-issue)
5. [Criando um Pull Request](#criando-um-pull-request)
6. [Padrões de Código](#padrões-de-código)
7. [Testes](#testes)
8. [O que Não Aceitamos](#o-que-não-aceitamos)

---

## Como Posso Ajudar?

Há várias formas de contribuir:

| Contribuição | Como fazer |
|-------------|------------|
| Reportar bug | Abrir uma [issue de bug](https://github.com/KillovSky/Iris/issues/new?template=bug_report.yml) |
| Sugerir funcionalidade | Abrir uma [issue de feature](https://github.com/KillovSky/Iris/issues/new?template=feature_request.yml) |
| Melhorar documentação | Editar os arquivos em `docs/wiki/` |
| Criar comando/plugin | Seguir o [[Guia de Desenvolvimento|Desenvolvimento]] e abrir PR |
| Adicionar tradução | Criar/editar `locales/IDIOMA.json` |
| Melhorar Docker | Editar os arquivos em `docs/wiki/docker/` |
| Guia de instalação | Criar guia para SO não coberto (macOS, BSD, etc) |

> **Vulnerabilidades de segurança** não devem ser reportadas publicamente. Veja [[Segurança|Seguranca]].

---

## Configurar o Ambiente

### Requisitos

- Node.js ≥ 22.13.0
- npm ≥ 10.0.0
- Git

### Passos

```bash
# 1. Fork o repositório no GitHub
# 2. Clonar o seu fork
git clone https://github.com/SEU-USUARIO/Iris.git
cd Iris

# 3. Adicionar o repositório original como upstream
git remote add upstream https://github.com/KillovSky/Iris.git

# 4. Instalar dependências
npm install

# 5. Verificar que tudo está funcionando
npm run typecheck
npm run lint
npm test

# 6. Iniciar em modo desenvolvimento
npm start
```

---

## Convenções Obrigatórias

### A Regra dos 3 Idiomas

Esta é a convenção mais importante do projeto. **Sem exceções.**

| Camada | Idioma | Exemplos |
|--------|--------|---------|
| Código-fonte | **EN-US** | Variáveis, funções, classes, tipos, nomes de arquivo |
| Texto ao usuário | **Chaves i18n** | Logs, mensagens, erros - NUNCA strings literais |
| Documentação | **PT-BR** | Comentários `.ts`, arquivos `.md`, docstrings |

```typescript
// Correto
/**
 * Verifica se o usuário tem permissão de administrador.
 * Lança um erro se o chat não for um grupo.
 */
async function checkAdminPermission(ctx: CommandContext): Promise<boolean> {
  const isAdmin = await permissions.isAdmin(ctx.message.sender.jid);
  if (!isAdmin) {
    await ctx.session.reply(message, ctx.i18n.t('error.not_admin'));
    return false;
  }
  return true;
}

// Errado - tudo misturado
// Checks if user is admin  ← comentário em inglês
async function verificarAdmin(ctx: CommandContext) {  // nome em português
  if (!isAdmin) {
    await ctx.session.reply(message, 'Você não é administrador!');  // string hardcoded em português
  }
}
```

### Chaves i18n

```
domínio.funcionalidade.estado

command.ban.success
command.ban.not_admin
command.ping.reply
error.io.file_not_found
system.start.ok
```

---

## Abrindo uma Issue

### Reportar Bug

Inclua obrigatoriamente:

1. **Versão da Íris** (`node -e "console.log(require('./package.json').version)"`)
2. **Sistema Operacional** e versão
3. **Versão do Node.js** (`node -v`)
4. **Passos para reproduzir** - detalhados, passo a passo
5. **Comportamento esperado** vs **comportamento atual**
6. **Logs de erro** (sem dados sensíveis)

### Sugerir Feature

Antes de implementar, abra uma issue explicando:

1. O problema que a feature resolve
2. A solução proposta
3. Alternativas consideradas
4. Impacto na arquitetura (se houver)

Sugestões que **contradizem a arquitetura de camadas** serão fechadas com explicação - não é rejeição pessoal, é proteção da coerência do projeto.

---

## Criando um Pull Request

### Fluxo de trabalho

```bash
# 1. Sincronizar com o repositório original
git fetch upstream
git checkout main
git merge upstream/main

# 2. Criar branch para sua contribuição
git checkout -b feat/meu-novo-comando
# ou
git checkout -b fix/corrigir-bug-no-sticker

# 3. Fazer as alterações

# 4. Verificar qualidade
npm run typecheck   # TypeScript sem erros
npm run lint        # ESLint sem warnings
npm test            # Testes passando

# 5. Commit com mensagem descritiva
git add .
git commit -m "feat(commands): adicionar comando /dice para jogos de dado"

# 6. Push e abrir PR
git push origin feat/meu-novo-comando
```

### Padrão de commits

```
tipo(escopo): descrição curta em PT-BR

feat(commands): adicionar comando /dice para rolar dados
fix(terminal): corrigir rate limiting não resetando após janela
docs(wiki): adicionar guia de instalação macOS
refactor(indexer): extrair CircuitBreaker para classe separada
test(leveling): adicionar testes de progressão de XP
```

### Checklist do PR

Antes de abrir:

- [ ] `npm run typecheck` sem erros
- [ ] `npm run lint` sem erros
- [ ] `npm test` passando
- [ ] Código segue a Regra dos 3 Idiomas
- [ ] Chaves i18n adicionadas em `locales/pt-BR.json` e `locales/en-US.json`
- [ ] Sem `import` direto entre módulos de lógica (usa Indexer)
- [ ] Sem strings hardcoded visíveis ao usuário
- [ ] Documentação atualizada se necessário

---

## Padrões de Código

### TypeScript

```typescript
// Preferir tipos explícitos em funções públicas
export async function handleCommand(ctx: CommandContext): Promise<void> { ... }

// Usar campos privados com #
class MeuPlugin extends BasePlugin {
  #estado: string = '';
}

// Null coalescing e optional chaining
const nome = ctx.message.sender.displayName ?? 'usuário';
const level = user?.level ?? 0;

// Evitar `any`
const dados: any = { ... };  // use tipos precisos
```

### Comentários

```typescript
/**
 * Calcula o XP necessário para atingir o próximo nível.
 * Usa fórmula quadrática para progressão balanceada.
 *
 * @param level - Nível atual do usuário
 * @returns XP total necessário para o próximo nível
 */
function calculateRequiredXp(level: number): number {
  return Math.floor(100 * Math.pow(level, 1.5));
}
```

---

## Testes

A Íris usa o **Node Test Runner** nativo (sem dependências extras):

```bash
# Rodar todos os testes
npm test

# Rodar testes específicos
node --test tests/leveling.test.ts
```

### Escrever testes

```typescript
// tests/meu-comando.test.ts
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

describe('Comando ping', () => {
  test('deve retornar latência válida', async () => {
    // arrange
    const mockCtx = createMockContext();

    // act
    await handler(mockCtx);

    // assert
    assert.ok(mockCtx.replies.length === 1);
    assert.match(mockCtx.replies[0], /Pong!/);
  });
});
```

---

## O que Não Aceitamos

| Contribuição | Motivo |
|-------------|--------|
| Import direto entre módulos de lógica | Viola a arquitetura de camadas |
| Strings hardcoded visíveis ao usuário | Viola o sistema i18n |
| Português no código (variáveis, funções) | Viola a Regra dos 3 Idiomas |
| Features sem issue prévia (se complexas) | Risco de trabalho em vão |
| PRs com `npm run typecheck` falhando | Qualidade mínima obrigatória |
| Dependências novas no core | O Kernel e o EventBus não têm dependências externas e devem continuar assim |

---

## Dúvidas?

- [Discord](https://discord.gg/ZtN9UH7XZu) - canal `#desenvolvimento`
- [Telegram](https://t.me/PROJETOIRIS)
- [Issues](https://github.com/KillovSky/Iris/issues)

Toda contribuição é bem-vinda - desde correções de typo na documentação até novos plugins complexos. O importante é seguir as convenções e manter a qualidade que torna o projeto sustentável.

Obrigado por fazer parte da Íris! 
