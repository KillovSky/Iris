# Como criar um Comando

Um comando é o que o usuário chama no WhatsApp com um prefixo.
Exemplos: `/ping`, `/sticker @alguém`, `/ban 3 spam`.

---

## Onde fica o código?

```
src/modules/commands/
└── nome-do-seu-comando/
    └── index.ts       ← tudo fica aqui
```

**Para criar o seu:**
```bash
# Copie a pasta template para o lugar certo
cp -r Tutorial/meu-comando src/modules/commands/nome-real
```

---

## Explicação linha por linha do `index.ts`

### O `meta` - identidade do comando

```typescript
export const meta = {
  name: 'meu-comando',     // nome único - usado internamente
  aliases: ['mc'],          // atalhos que o usuário pode usar no chat
  description: '...',       // aparece no /help
  category: 'util',         // agrupa no /help
  minArgs: 0,               // quantos argumentos são obrigatórios
  adminOnly: false,         // só admins podem usar?
  groupOnly: false,         // só funciona em grupos?
  ownerOnly: false,         // só o dono do bot pode usar?
} as const;
```

**O `as const` no final** diz ao TypeScript: "esses valores não vão mudar".
Isso ativa verificações de tipo mais estritas. Deixe sempre assim.

---

### O `handler` - onde fica sua lógica

```typescript
export async function handler(ctx: CommandContext): Promise<void> {
  // sua lógica aqui
}
```

**`async function`** significa que pode usar `await` dentro.
**`ctx`** (contexto) é o objeto mágico que tem tudo que você precisa.

---

### O que tem dentro do `ctx`?

| Propriedade | O que é | Exemplo de uso |
|-------------|---------|----------------|
| `ctx.message` | Informações da mensagem | `ctx.message.sender` → número do remetente |
| `ctx.session.reply(msg, texto)` | Responder ao usuário | `await ctx.session.reply(message, 'Olá!')` |
| `ctx.indexer` | Gateway para outros módulos | `ctx.indexer.util('numbers')` |
| `ctx.i18n` | Textos traduzidos | `ctx.i18n.t('cmd.ping.reply')` |
| `ctx.logger` | Registrar logs | `ctx.logger.info('cmd.executado')` |
| `ctx.args` | Argumentos do comando | `/ban @fulano` → `ctx.args[0]` = `'@fulano'` |

---

### Por que não posso usar `console.log()`?

Na Íris, `console.log()` existe mas use `ctx.logger.info()`. Por quê?

1. O logger da Íris formata a saída de forma padronizada
2. Os logs vão automaticamente para o **Terminal Web** (você vê em tempo real)
3. Eles têm níveis: `.info()`, `.warn()`, `.error()`, `.debug()`

```typescript
// Evite
console.log('Usuário usou o comando:', msg.sender);

// Use
ctx.logger.info('meu-comando.executado', { sender: msg.sender });
```

---

### Por que os textos ficam em `locales/`?

Para que o bot possa falar em vários idiomas sem mudar o código.

```typescript
// Texto hardcoded (não faça isso)
await ctx.session.reply(message, 'Olá, ' + nome + '! Tudo bem?');

// Texto via i18n
await ctx.session.reply(message, ctx.i18n.t('meu-comando.ola', { nome }));
```

E em `locales/pt-BR.json`:
```json
{
  "meu-comando.ola": "Olá, {{nome}}! Tudo bem? 😊"
}
```

---

### Como acessar o banco de dados?

```typescript
import type { ISql } from '../../plugins/sql/index.js';

// Dentro do handler:
const sql = ctx.indexer.service<ISql>('iris/sql');

// Buscar dados do usuário
const user = sql.leveling.get(ctx.message.sender);
console.log(user.xp); // pontos de experiência

// Atualizar dados
sql.leveling.update(ctx.message.sender, { xp: user.xp + 10 });
```

---

### Como usar argumentos do comando?

Quando o usuário digita `/calcular 5 + 3`, o `ctx.args` fica assim:
```
ctx.args[0] = '5'
ctx.args[1] = '+'
ctx.args[2] = '3'
```

Exemplo prático:
```typescript
export const meta = {
  name: 'ban',
  minArgs: 1,  // obriga pelo menos 1 argumento
  // ...
};

export async function handler(ctx: CommandContext): Promise<void> {
  const alvo = ctx.args[0]; // número ou @menção
  const motivo = ctx.args.slice(1).join(' ') || 'sem motivo';

  if (!alvo) {
    await ctx.session.reply(message, ctx.i18n.t('ban.uso')); // mostrar como usar
    return;
  }

  // ... lógica de ban
}
```

---

## Checklist antes de terminar

- [ ] `meta.name` é único (diferente de todos os outros comandos)
- [ ] Textos adicionados em `locales/pt-BR.json` E `locales/en-US.json`
- [ ] Registrado em `src/modules/commands/registry.ts`
- [ ] `npm run typecheck` passa sem erros
- [ ] Testado no WhatsApp ou nos testes automatizados

---

## Testando sem o WhatsApp

```typescript
// tests/modules/commands/meu-comando.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { handler, meta } from '../../../src/modules/commands/meu-comando/index.js';

describe('meu-comando', () => {
  it('meta tem nome correto', () => {
    assert.equal(meta.name, 'meu-comando');
  });

  it('handler executa sem erro', async () => {
    const ctx = {
      message: { sender: '5511@s.whatsapp.net', pushName: 'Teste' },
      session: { reply: async (_m: unknown, text: string) => { assert.ok(text.length > 0); }, react: async () => {} },
      indexer: { util: () => ({}), service: () => ({}), load: async () => ({}) },
      i18n: { t: (key: string) => key },
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      args: [],
    } as any;

    await handler(ctx); // não deve lançar erro
  });
});
```

---

## Erros comuns e como resolver

**`Type 'X' is not assignable to type 'Y'`**
→ O TypeScript encontrou um tipo errado. Leia a mensagem, ela diz exatamente
onde o problema está. Geralmente é uma propriedade que pode ser `undefined`.

**`Cannot find module '...'`**
→ O caminho do import está errado, ou você esqueceu o `.js` no final.

**Comando não aparece no /help**
→ Você esqueceu de registrar em `src/modules/commands/registry.ts`.

**Comando não é encontrado pelo usuário**
→ Verifique se o `meta.name` ou `meta.aliases` tem o nome que o usuário está digitando.
