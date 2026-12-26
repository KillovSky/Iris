# Guia de Desenvolvimento

> Aprenda a criar comandos e plugins para a Íris Core 2.0.0 *Coffee*.

## Sumário

1. [Conceitos Fundamentais](#conceitos-fundamentais)
2. [Criando um Comando](#criando-um-comando)
3. [Registrando o Comando](#registrando-o-comando)
4. [Sistema i18n](#sistema-i18n)
5. [Usando o Indexer](#usando-o-indexer)
6. [Criando um Plugin](#criando-um-plugin)
7. [Acessando o Banco de Dados](#acessando-o-banco-de-dados)
8. [Publicando Eventos](#publicando-eventos)
9. [Boas Práticas](#boas-práticas)

---

## Conceitos Fundamentais

### A Regra dos 3 Idiomas

Todo código na Íris segue esta convenção **obrigatória**:

| Camada | Idioma | Abrange |
|--------|--------|---------|
| Código-fonte | **EN-US** | Variáveis, funções, classes, tipos, arquivos |
| Texto ao usuário | **Chaves i18n** | Logs, mensagens, erros visíveis |
| Documentação | **PT-BR** | Comentários, Markdown, docstrings |

```typescript
// Correto - identificadores em inglês, string como chave i18n
async function handleBan(ctx: CommandContext): Promise<void> {
  // Busca o usuário alvo - lança erro se não encontrado
  const target = resolveTarget(ctx);
  await ctx.session.reply(message, ctx.i18n.t('command.ban.success', { user: target }));
}

// Errado - português no código, string hardcoded
async function executarBan(ctx: CommandContext) {
  await ctx.session.reply(message, 'Usuário banido com sucesso!');  // string hardcoded!
}
```

### O Gateway Universal Indexer

**Toda** comunicação entre módulos passa pelo `Indexer`. Nenhum módulo importa outro diretamente - isso é a regra mais importante da arquitetura.

```typescript
// Correto - acessa SQL via Indexer
const sql = ctx.indexer.service<ISql>('iris/sql');

// Errado - import direto cria acoplamento
import { SqlPlugin } from '../../plugins/sql/index.js';
```

---

## Criando um Comando

### Estrutura de arquivos

```
src/modules/commands/
  meu-comando/
    index.ts      ← implementação
```

### Código mínimo

```typescript
// src/modules/commands/meu-comando/index.ts

import type { CommandContext } from '../contracts.js';

/**
 * Comando de exemplo - responde com uma saudação personalizada.
 *
 * Demonstra: acesso ao i18n, reply ao usuário, metadados.
 */
export async function handler(ctx: CommandContext): Promise<void> {
  const name = ctx.message.sender.displayName ?? 'amigo';
  const text  = ctx.i18n.t('command.hello.reply', { name });

  await ctx.session.reply(message, text);
}

export const meta = {
  name:        'hello',
  aliases:     ['oi', 'saudacao', 'hi'],
  description: 'Envia uma saudação personalizada',
  category:    'fun',
  minArgs:     0,
  adminOnly:   false,
  groupOnly:   false,
} as const;
```

### Propriedades do `meta`

| Propriedade | Tipo | Descrição |
|-------------|------|-----------|
| `name` | `string` | Nome principal do comando |
| `aliases` | `string[]` | Outros nomes que acionam o comando |
| `description` | `string` | Descrição exibida no help |
| `category` | `string` | Categoria para agrupamento |
| `minArgs` | `number` | Mínimo de argumentos necessários |
| `adminOnly` | `boolean` | Somente admins do grupo |
| `groupOnly` | `boolean` | Somente em grupos |
| `ownerOnly` | `boolean` | Somente donos do bot |

---

## Registrando o Comando

Após criar o arquivo, registre no registry:

```typescript
// src/modules/commands/registry.ts

import { handler as hello, meta as helloMeta } from './meu-comando/index.js';
// ... outros imports

export const commandRegistry = [
  { handler: hello, meta: helloMeta },
  // ... outros comandos
];
```

---

## Sistema i18n

### Adicionar textos

```json
// locales/pt-BR.json
{
  "command.hello.reply": "Olá, {{name}}! 👋 Bem-vindo à Íris!",
  "command.hello.no_name": "Olá, visitante! 👋"
}
```

```json
// locales/en-US.json
{
  "command.hello.reply": "Hello, {{name}}! 👋 Welcome to Íris!",
  "command.hello.no_name": "Hello, visitor! 👋"
}
```

### Usar no código

```typescript
// Sem interpolação
const msg = ctx.i18n.t('command.ban.success');

// Com interpolação
const msg = ctx.i18n.t('command.ban.success', { user: '@51199...' });

// Com fallback
const msg = ctx.i18n.t('command.hello.reply', { name }) 
         ?? ctx.i18n.t('command.hello.no_name');
```

### Convenção de chaves

```
domínio.funcionalidade.estado

command.ban.success
command.ban.not_admin
command.ping.reply
error.io.file_not_found
system.start.ok
plugin.leveling.level_up
```

---

## Usando o Indexer

### Utilitários (síncronos, sem I/O)

```typescript
// Utilitários pré-carregados - acesso instantâneo
const arrays  = ctx.indexer.util<ArraysModule>('arrays');
const colors  = ctx.indexer.util<ColorsModule>('colors');
const numbers = ctx.indexer.util<NumbersModule>('numbers');
const strings = ctx.indexer.util<StringsModule>('strings');
const regex   = ctx.indexer.util<RegexModule>('regex');
const profile = ctx.indexer.util<ProfileModule>('profile');

// Exemplo de uso
const formatted = numbers.formatTime(Date.now() - start);
const shuffled  = arrays.shuffle(['a', 'b', 'c']);
```

### Serviços (síncronos, acessa plugins)

```typescript
// Plugins registrados - acesso por ID
const sql     = ctx.indexer.service<ISql>('iris/sql');
const session = ctx.indexer.service<ISession>('iris/session');
const perms   = ctx.indexer.service<IPermissions>('iris/permissions');

// Exemplo - verificar permissão
const isAdmin = await perms.isAdmin(ctx.message.sender.jid, ctx.message.chat);
```

### Outros comandos (assíncronos, com cache LRU)

```typescript
// Carrega comando com cache e CircuitBreaker
const chess = await ctx.indexer.load('chess');
await chess.handler(ctx);
```

---

## Criando um Plugin

Plugins têm um ciclo de vida gerenciado: `init → start → stop → dispose`.

```typescript
// src/plugins/meu-plugin/index.ts

import { BasePlugin }         from '../base-plugin.js';
import type { PluginContext }  from '../../contracts/plugin.js';

/**
 * Plugin de exemplo - demonstra o ciclo de vida completo.
 * Emite um evento periódico a cada minuto.
 */
export class MeuPlugin extends BasePlugin {
  readonly meta = {
    id:           'iris/meu-plugin',
    version:      '2.0.0',
    description:  'Plugin de exemplo',
    dependencies: ['iris/sql'] as string[],  // plugins que precisam estar prontos antes
  } as const;

  // Estado privado - use campos com # para encapsulamento
  #timer: NodeJS.Timeout | null = null;

  protected override async onInit(ctx: PluginContext): Promise<void> {
    // Registrar no ServiceRegistry para outros plugins acessarem
    ctx.services.register('iris/meu-plugin', this);

    // Validar configuração - falhe rápido se algo estiver errado
    const apiKey = ctx.config.get<string>('meuPlugin.apiKey');
    if (!apiKey) ctx.logger.warn('meu-plugin.no-api-key');
  }

  protected override async onStart(ctx: PluginContext): Promise<void> {
    ctx.logger.info('meu-plugin.started');

    // Iniciar timer periódico
    this.#timer = setInterval(() => {
      ctx.eventBus.emit('meu-plugin.tick', { at: Date.now() });
    }, 60_000);
  }

  protected override async onStop(_ctx: PluginContext): Promise<void> {
    // Parar timers - nunca deixe recursos vazando
    if (this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  protected override async onDispose(_ctx: PluginContext): Promise<void> {
    // Liberar conexões, handles de arquivo, etc.
  }

  // Método público - acessível via indexer.service<MeuPlugin>('iris/meu-plugin')
  processar(entrada: string): string {
    return entrada.toUpperCase();
  }
}
```

### Registrar no bootstrap

```typescript
// src/bootstrap.ts
import { MeuPlugin } from './plugins/meu-plugin/index.js';

kernel.register(new MeuPlugin());
```

---

## Acessando o Banco de Dados

```typescript
const sql = ctx.indexer.service<ISql>('iris/sql');

// Buscar usuário
const user = sql.users.get(userId);

// Atualizar XP
sql.leveling.update(userId, { xp: (user.xp ?? 0) + 10 });

// Buscar dados do grupo
const group = sql.groups.get(groupId);

// Query customizada (use com moderação - prefira repositórios tipados)
const rows = sql.db.prepare(
  'SELECT * FROM leveling WHERE group_id = ? ORDER BY xp DESC LIMIT 10'
).all(groupId);
```

---

## Publicando Eventos

```typescript
// Emitir (fire-and-forget)
ctx.eventBus.emit('meu-plugin.acao', { userId, acao: 'ban' });

// Escutar (no onInit ou onStart)
const sub = ctx.eventBus.on('iris/session.message', (evento) => {
  // processar evento de mensagem
  console.log(evento.from);
});

// Cancelar no onStop - obrigatório para evitar memory leaks!
sub.unsubscribe();
```

---

## Boas Práticas

### Faça

- Declare `dependencies` corretamente no `meta` do plugin
- Use `ctx.logger` para todos os logs (nunca `console.log`)
- Valide inputs antes de qualquer operação
- Cancele timers e subscriptions no `onStop`
- Documente funções públicas com comentários PT-BR
- Trate erros explicitamente - nunca deixe Promise sem `.catch`
- Use TypeScript strict - sem `any` implícito

### Evite

- `import` direto entre módulos de lógica - sempre via Indexer
- Strings hardcoded visíveis ao usuário - use chaves i18n
- `console.log` - use `ctx.logger`
- Estado mutável no escopo do módulo - use campos do plugin
- Operações síncronas bloqueantes no event loop
- Referenciar `PluginContext` fora do escopo dos lifecycle hooks

---

## Templates

A pasta `Tutorial/` no repositório contém templates prontos para começar:

```
Tutorial/
  meu-comando/         → Template de comando
  meu-plugin/          → Template de plugin
  minha-funcao/        → Template de função utilitária
```

```bash
# Copiar template de comando
cp -r Tutorial/meu-comando src/modules/commands/meu-novo-comando
```

---

> Para entender como as peças se encaixam: [[Arquitetura do Projeto|Arquitetura]]
