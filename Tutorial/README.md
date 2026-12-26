# Tutorial - Criando para a Íris

> **Para quem é este guia?**
> Para qualquer pessoa que já sabe **um pouco** de programação - mesmo que
> venha de bots de switch/case gigante, JavaScript simples, ou qualquer
> linguagem básica. Você **não** precisa dominar TypeScript para começar.
> Este guia te leva do zero ao funcional, passo a passo.

---

## O que tem nesta pasta

```
Tutorial/
├── README.md               ← este arquivo (leia primeiro)
├── meu-comando/            ← template de COMANDO WhatsApp
│   ├── index.ts            ← código do comando
│   └── LEIAME.md           ← explicação linha por linha
├── meu-plugin/             ← template de PLUGIN (serviço interno)
│   ├── index.ts            ← código do plugin
│   └── LEIAME.md           ← explicação linha por linha
└── minha-funcao/           ← template de UTILITÁRIO puro
    ├── index.ts            ← código da função
    └── LEIAME.md           ← explicação linha por linha
```

---

## Antes de tudo: o que é cada coisa?

### Comando
É o que o usuário **chama no WhatsApp** com um prefixo.
Exemplo: `/ping`, `/sticker`, `/ban`.

> **Você quer criar algo que o usuário aciona no chat?** → Crie um **Comando**.

### Plugin
É um **serviço que roda em segundo plano** ou que outros comandos precisam.
Exemplo: o banco de dados, o anti-spam, o sistema de leveling.

> **Você quer criar algo que processa eventos, conecta com APIs externas,
> ou que outros comandos vão usar?** → Crie um **Plugin**.

### Função/Utilitário
É uma **coleção de funções puras** - sem estado, sem I/O, sem WhatsApp.
Exemplo: formatar números, embaralhar arrays, validar URLs.

> **Você quer criar funções que outros comandos e plugins vão reutilizar?**
> → Crie um **Utilitário**.

---

## A Regra Mais Importante: O Indexer

Na Íris, **nenhum módulo importa outro diretamente**. Tudo passa pelo
`Indexer` - uma espécie de "central de distribuição" que sabe onde está
cada serviço, cada utilitário e cada comando.

**Por que isso importa para você?**

Nos bots classicos de switch/case, o código fica assim:

```javascript
// O jeito antigo (bot genérico)
const { banUser } = require('./ban.js');
const { getLeveling } = require('../leveling/index.js');
const db = require('../../database');
```

Isso cria uma teia de dependências que quebra tudo quando você move um arquivo.

Na Íris, fica assim:

```typescript
// O jeito da Íris
const ban      = await ctx.indexer.load('ban');        // outro comando
const leveling = ctx.indexer.service('iris/leveling'); // plugin
const nums     = ctx.indexer.util('numbers');          // utilitário
```

Simples, limpo, e nunca quebra quando você reorganiza o projeto.

---

## Mapa do Projeto (simplificado)

```
src/
├── modules/commands/    ← seus COMANDOS ficam aqui
│   ├── ping/index.ts
│   ├── ban/index.ts
│   └── meu-comando/     ← você cria assim
│       └── index.ts
│
├── plugins/             ← seus PLUGINS ficam aqui
│   ├── leveling/
│   └── meu-plugin/      ← você cria assim
│       └── index.ts
│
└── utils/modules/       ← seus UTILITÁRIOS ficam aqui
    ├── numbers.ts
    └── minha-funcao.ts  ← você cria assim

locales/
├── pt-BR.json           ← textos em português
└── en-US.json           ← textos em inglês
```

---

## Checklist de "primeiro deploy"

Antes de começar a criar qualquer coisa, rode isso no terminal:

```bash
# Verificar que o projeto compila sem erros
npm run typecheck

# Verificar que os testes passam
npm test

# Iniciar em modo desenvolvimento
npm start
```

Se tudo rodou, você está pronto para criar.

---

## Como usar os templates desta pasta

1. **Copie** a pasta do template para o lugar certo no projeto:
   - Comando → `src/modules/commands/nome-do-seu-comando/`
   - Plugin  → `src/plugins/nome-do-seu-plugin/`
   - Função  → `src/utils/modules/`

2. **Leia o LEIAME.md** dentro da pasta copiada - ele explica cada linha.

3. **Renomeie** as coisas: substitua `MeuComando`, `meu-comando`, etc.
   pelo nome real do que você está criando.

4. **Registre** no lugar indicado (o LEIAME diz exatamente onde).

5. **Adicione os textos** no `locales/pt-BR.json` e `locales/en-US.json`.

6. **Rode** `npm run typecheck` para verificar se não tem erro de tipo.

7. **Teste** no WhatsApp ou nos testes automatizados.

---

## Dicas para quem vem de JavaScript simples

| Você está acostumado com... | Na Íris fica assim... |
|---|---|
| `var x = ...` | `const x = ...` ou `let x = ...` |
| `function foo() {}` | `function foo(): TipoDeRetorno {}` |
| `require('./module')` | `ctx.indexer.load('nome')` |
| `console.log(msg)` | `ctx.logger.info('chave.i18n')` |
| `if (cmd === 'ping') {}` | Cada comando em seu próprio arquivo |
| Strings soltas ao usuário | Chaves i18n: `ctx.i18n.t('cmd.ping.reply')` |

---

## Onde pedir ajuda?

- **Discord**: [discord.gg/ZtN9UH7XZu](https://discord.gg/ZtN9UH7XZu)
- **Telegram**: [t.me/PROJETOIRIS](https://t.me/PROJETOIRIS)
- **Issues**: [github.com/KillovSky/Iris/issues](https://github.com/KillovSky/Iris/issues)

Agora abra a pasta `meu-comando/` e leia o `LEIAME.md` para começar! 
