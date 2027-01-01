# Como criar um Plugin

Um plugin é um **serviço que roda em segundo plano** na Íris. Ele pode:
- Escutar eventos (mensagens, entradas em grupo, etc.)
- Executar tarefas periódicas (limpeza de banco, backup, etc.)
- Expor métodos para outros comandos usarem

---

## Onde fica o código?

```
src/plugins/
└── nome-do-plugin/
    └── index.ts       ← tudo fica aqui
```

**Para criar o seu:**
```bash
cp -r Tutorial/meu-plugin src/plugins/nome-real
```

---

## O Ciclo de Vida do Plugin

Esta é a parte mais importante de entender. O Kernel chama seus métodos
nesta ordem **automaticamente**:

```
1. onInit()    → registrar, validar config (SEM I/O)
2. onStart()   → iniciar conexões, timers, subscriptions
3. [plugin roda...]
4. onStop()    → parar timers, cancelar subscriptions
5. onDispose() → fechar conexões, liberar recursos
```

> **Regra:** o que você abre no `onStart` deve ser fechado no `onStop`.
> Um timer que não for limpo continua rodando depois que o plugin é parado.

---

## Explicação das partes do `index.ts`

### A classe e a interface

```typescript
// A interface define o "contrato" - o que outros módulos podem chamar.
// Outros commandos importam IMeuPlugin, não MeuPlugin diretamente.
export interface IMeuPlugin {
  saudar(nome: string): string;
}

// A classe implementa o contrato + ciclo de vida
export class MeuPlugin extends BasePlugin implements IMeuPlugin {
```

**Por que separar interface da classe?**
Porque assim um comando pode dizer "eu preciso de algo que tem o método
`saudar()`" sem precisar saber qual classe concreta está sendo usada. Isso
facilita testes e permite trocar a implementação sem mudar os comandos.

---

### O `meta`

```typescript
readonly meta = {
  id: 'iris/meu-plugin',    // deve ser único em todo o sistema
  version: '2.2.0',
  description: '...',
  dependencies: ['iris/sql'],  // plugins que devem estar prontos antes
} as const;
```

**O campo `dependencies` é crítico!** Se seu plugin usa o banco de dados
(`iris/sql`), coloque `'iris/sql'` aqui. O Kernel garante que o SQL vai
iniciar antes do seu plugin.

---

### Variáveis privadas com `#`

```typescript
#chamadas = 0;       // só esta classe pode acessar
#timer = null;       // para cancelar no onStop
```

O `#` é JavaScript nativo (não é TypeScript) - significa que é
verdadeiramente privado. Nenhum código externo consegue acessar, nem com
truques. Use sempre `#` para estado interno do plugin.

---

### `onInit` - registrar no ServiceRegistry

```typescript
protected override async onInit(ctx: PluginContext): Promise<void> {
  // Isso permite que outros módulos encontrem seu plugin pelo ID
  ctx.services.register('iris/meu-plugin', this);
}
```

Sem `ctx.services.register()`, seu plugin existe mas ninguém consegue
encontrá-lo. É como abrir uma loja mas não colocar placa.

---

### `onStart` - escutar eventos

```typescript
protected override async onStart(ctx: PluginContext): Promise<void> {
  // Guardar a subscription para poder cancelar no onStop
  this.#sub = ctx.eventBus.on('iris/session.message', (event) => {
    // processa cada mensagem
  });
}
```

**Eventos disponíveis:**

| Evento | Quando dispara |
|--------|---------------|
| `iris/session.message` | Mensagem recebida no WhatsApp |
| `iris/session.connected` | Bot conectou ao WhatsApp |
| `iris/session.disconnected` | Bot desconectou |
| `iris/groups.join` | Alguém entrou no grupo |
| `iris/groups.leave` | Alguém saiu do grupo |
| `terminal:exec` | Comando executado no terminal web |

---

### `onStop` - cancelar TUDO

```typescript
protected override async onStop(_ctx: PluginContext): Promise<void> {
  if (this.#timer) {
    clearInterval(this.#timer);  // cancelar timer
    this.#timer = null;
  }
  if (this.#sub) {
    this.#sub.unsubscribe();     // cancelar subscription de evento
    this.#sub = null;
  }
}
```

**Por que o `= null` depois de cancelar?**
Para evitar chamar `clearInterval` duas vezes ou usar uma referência antiga.
É uma boa prática defensiva.

---

## Como outros comandos usam seu plugin?

```typescript
// Em qualquer comando:
import type { IMeuPlugin } from '../../plugins/meu-plugin/index.js';

export async function handler(ctx: CommandContext): Promise<void> {
  const plugin = ctx.indexer.service<IMeuPlugin>('iris/meu-plugin');
  const saudacao = plugin.saudar(ctx.message.pushName ?? 'Visitante');
  await ctx.session.reply(message, saudacao);
}
```

Note: importamos o **tipo** (`IMeuPlugin`), não a classe (`MeuPlugin`).
Isso é intencional - o comando não precisa saber como o plugin funciona por
dentro, só o que ele pode fazer.

---

## Checklist antes de terminar

- [ ] `meta.id` é único em todo o sistema
- [ ] `meta.dependencies` lista todos os plugins que você usa
- [ ] O plugin é registrado em `ctx.services.register()` no `onInit`
- [ ] Todo timer/subscription aberto no `onStart` é cancelado no `onStop`
- [ ] Interface pública (`IMeuPlugin`) exportada separadamente
- [ ] Registrado em `src/bootstrap.ts`
- [ ] `npm run typecheck` passa sem erros

---

## Erros comuns

**`Plugin 'iris/meu-plugin' not found in ServiceRegistry`**
→ Você esqueceu do `ctx.services.register('iris/meu-plugin', this)` no `onInit`.

**Erro no boot: `Circular dependency detected`**
→ Dois plugins dependem um do outro. Remova a dependência circular criando
um terceiro plugin que ambos usam, ou reorganize a lógica.

**Plugin inicia antes da dependência estar pronta**
→ Adicione o ID da dependência em `meta.dependencies`.
