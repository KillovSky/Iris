# Contribuindo com o Projeto Íris

Obrigado por dedicar seu tempo a melhorar a Íris! Este guia explica como
contribuir de forma efetiva e em conformidade com as convenções do projeto.

## Índice

1. [Código de Conduta](#código-de-conduta)
2. [Como Contribuir](#como-contribuir)
3. [Configurar o Ambiente](#configurar-o-ambiente)
4. [Convenções Obrigatórias](#convenções-obrigatórias)
5. [Criando um Novo Comando](#criando-um-novo-comando)
6. [Criando um Novo Plugin](#criando-um-novo-plugin)
7. [Testes](#testes)
8. [Abrindo um Pull Request](#abrindo-um-pull-request)

---

## Código de Conduta

Este projeto adota o [Código de Conduta](./CODE_OF_CONDUCT.md).
Ao participar, você concorda em seguir suas diretrizes.

---

## Como Contribuir

### Reportar bugs

Abra uma [issue de bug](https://github.com/KillovSky/Iris/issues/new?template=bug_report.yml).
Não relate vulnerabilidades de segurança publicamente - veja [SECURITY.md](./SECURITY.md).

### Sugerir funcionalidades

Abra uma [issue de feature](https://github.com/KillovSky/Iris/issues/new?template=feature_request.yml)
antes de implementar. Sugestões que contradizem a arquitetura de camadas
serão fechadas com explicação.

### Enviar código

1. Fork o repositório
2. Crie uma branch: `git checkout -b feat/minha-feature` ou `fix/meu-bug`
3. Faça as alterações seguindo as [convenções](#convenções-obrigatórias)
4. Execute os checks: `npm run typecheck && npm run lint && npm test`
5. Abra um Pull Request

---

## Configurar o Ambiente

### Requisitos

- Node.js ≥ 22.13.0
- npm ≥ 10.0.0
- Git

### Passos

```bash
# 1. Fork e clone
git clone https://github.com/SEU-USUARIO/Iris.git
cd Iris

# 2. Instalar dependências
npm install

# 3. Verificar que tudo funciona
npm run typecheck
npm run lint
npm test

# 4. Iniciar em modo desenvolvimento
npm start
```

---

## Convenções Obrigatórias

### Regra das 3 Camadas de Idioma

| Camada | Idioma | Abrange |
|--------|--------|---------|
| Código-fonte | **EN-US** | Variáveis, funções, classes, tipos, arquivos |
| Texto ao usuário | **Chaves i18n** | Logs, erros, mensagens, UI |
| Documentação | **PT-BR** | Markdown, comentários, docstrings |

**Nunca misture idiomas dentro de um arquivo.** Comentários no `.ts` são
PT-BR. Código no `.ts` é EN-US. Strings de usuário são chaves como
`'terminal.login.failed'` - o texto real fica em `locales/pt-BR.json`.

### Estrutura de Chaves i18n

```
domínio.funcionalidade.estado

terminal.login.success
terminal.login.failed
system.start.ok
command.ping.reply
error.io.file_not_found
```

### Arquitetura de Camadas

```
core/ → contracts/ → infrastructure/ → plugins/ → modules/commands/
```

A seta é sempre **para baixo**. Nunca importe de camadas acima da sua.
Módulos de lógica (comandos, plugins) comunicam-se **exclusivamente**
através do `IUniversalIndexer` - nunca com import direto entre si.

### TypeScript

- Modo `strict: true` - sem exceções
- Sem `any` implícito
- Sem `// @ts-ignore` sem justificativa em comentário
- Use `readonly` onde o objeto não deve mudar
- Prefira `interface` para contratos, `type` para composição

---

## Criando um Novo Comando

Os comandos ficam em `src/modules/commands/<nome>/index.ts`.

### Estrutura mínima

```typescript
// src/modules/commands/meu-comando/index.ts
import type { CommandContext } from '../contracts.js';

/**
 * Comando de exemplo - demonstra a estrutura mínima.
 * Acessa utilitários e serviços exclusivamente via Indexer.
 */
export async function handler(ctx: CommandContext): Promise<void> {
  const { indexer, message, reply } = ctx;

  // Utilitários: acesso síncrono, sem I/O
  const strings = indexer.util<StringsModule>('strings');

  // Serviços: acesso síncrono via ServiceRegistry
  const sql = indexer.service<ISql>('iris/sql');

  // Outros comandos: acesso assíncrono com LRU + CircuitBreaker
  const ping = await indexer.load('ping');

  await reply(ctx.i18n.get('meu-comando.reply', { user: message.pushName }));
}

export const meta = {
  name:        'meu-comando',
  aliases:     ['mc', 'meucomando'],
  description: 'Exemplo de comando',
  category:    'util',
  minArgs:     0,
} as const;
```

### Adicionar ao registro

```typescript
// src/modules/commands/registry.ts
import { handler as meuComando, meta as meuComandoMeta } from './meu-comando/index.js';

export const commandRegistry = [
  // ... outros comandos
  { handler: meuComando, meta: meuComandoMeta },
];
```

### Adicionar chaves i18n

```json
// locales/pt-BR.json
{
  "meu-comando.reply": "Olá, {{user}}! Comando executado."
}
```

```json
// locales/en-US.json
{
  "meu-comando.reply": "Hello, {{user}}! Command executed."
}
```

---

## Criando um Novo Plugin

Plugins ficam em `src/plugins/<nome>/index.ts` e implementam o ciclo de vida
`init → start → stop → dispose`.

### Estrutura mínima

```typescript
// src/plugins/meu-plugin/index.ts
import { BasePlugin }       from '../base-plugin.js';
import type { PluginContext } from '../../contracts/plugin.js';

/**
 * Plugin de exemplo - demonstra o ciclo de vida mínimo.
 */
export class MeuPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/meu-plugin',
    version:      '2.2.0',
    description:  'Descrição do plugin',
    dependencies: [] as string[],
  } as const;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    // Registrar serviços e validar configuração
    ctx.services.register('iris/meu-plugin', this);
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    // Iniciar I/O, conexões, timers
    ctx.logger.info('meu-plugin.started');
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    // Parar I/O, fazer flush
  }

  protected override async onDispose(_ctx: PluginContext): Promise<void> {
    // Liberar recursos
  }
}
```

### Registrar no Kernel

```typescript
// src/bootstrap.ts
import { MeuPlugin } from './plugins/meu-plugin/index.js';

kernel.register(new MeuPlugin());
```

---

## Testes

O projeto usa o **Node Test Runner nativo** (sem Jest/Vitest).

### Executar testes

```bash
npm test                # todos os testes
npm test -- --watch     # modo watch
```

### Estrutura de teste

```typescript
// tests/plugins/meu-plugin.test.ts
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { MeuPlugin } from '../../src/plugins/meu-plugin/index.js';

describe('MeuPlugin', () => {
  it('deve inicializar sem erros', async () => {
    const plugin = new MeuPlugin();
    assert.equal(plugin.meta.id, 'iris/meu-plugin');
  });
});
```

### Cobertura mínima esperada

- Casos de sucesso (caminho feliz)
- Casos de erro conhecidos (inputs inválidos, dependências ausentes)
- Edge cases relevantes ao domínio

---

## Abrindo um Pull Request

1. Certifique-se de que todos os checks passam localmente:
   ```bash
   npm run typecheck && npm run lint && npm test && npm run build
   ```

2. Preencha o template de PR completamente - PRs sem checklist não serão revisados.

3. PRs pequenos e focados têm revisão mais rápida. Divida mudanças grandes
   em PRs menores quando possível.

4. Aguarde a revisão com paciência. O mantenedor revisa PRs no tempo livre.

---

Dúvidas? Acesse o [Discord](https://discord.gg/ZtN9UH7XZu) ou abra uma issue.
