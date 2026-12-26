# Como criar um Utilitário

Um utilitário é uma **coleção de funções puras** - funções que recebem dados,
processam e devolvem um resultado, sem acessar banco de dados, WhatsApp ou
fazer qualquer I/O.

---

## A Regra do Utilitário

```
Pode: calcular, formatar, validar, transformar, gerar texto
Não pode: banco de dados, HTTP, timers, console.log, await
```

Se sua função precisa de `await` ou acessa recursos externos, ela deve ser
um método de um **Plugin**, não um utilitário.

---

## Onde fica o código?

```
src/utils/modules/
└── nome-do-utilitario.ts    ← seu arquivo vai aqui
```

**Para criar o seu:**
```bash
cp Tutorial/minha-funcao/index.ts src/utils/modules/nome-real.ts
```

---

## Partes importantes do `index.ts`

### Tipos primeiro

```typescript
// Defina os tipos que suas funções usam
export interface FormatoResultado {
  readonly texto: string;
  readonly ok: boolean;
}
```

**Por que exportar os tipos?**
Para que quem chama sua função saiba o que vai receber. O TypeScript avisa
se alguém tentar acessar uma propriedade que não existe.

**O `readonly` nos campos** indica que quem recebe o resultado não deve
modificá-lo - é apenas para leitura. Boa prática para funções puras.

---

### Funções com documentação JSDoc

```typescript
/**
 * O que a função faz em uma linha.
 *
 * @param nome  - O que este parâmetro é
 * @returns     O que a função retorna
 *
 * @example
 * minhaFuncao('entrada')
 * // → 'saída esperada'
 */
export function minhaFuncao(nome: string): string {
  // ...
}
```

Os comentários `/** ... */` (com dois asteriscos) aparecem como dica no
VS Code quando você passa o mouse sobre a função. É essencial para que
outros programadores (e você no futuro) entendam o código.

---

### Tratar edge cases

```typescript
export function dividir(a: number, b: number): number {
  // Sempre pense: "o que pode dar errado?"
  if (b === 0) return 0;  // divisão por zero → retornar 0 em vez de travar
  return a / b;
}
```

Edge cases comuns:
- Strings vazias `''`
- Números negativos
- Arrays vazios `[]`
- Valores `null` ou `undefined`
- Números muito grandes

---

## Como usar em comandos e plugins?

### Opção 1: Via Indexer (recomendado)

```typescript
// Em src/utils/modules/index.ts, adicione:
export * from './minha-funcao.js';

// Registre o módulo no Indexer (em src/plugins/indexer/index.ts):
// O processo é semelhante ao dos outros utilitários já registrados.

// Em qualquer comando:
const utils = ctx.indexer.util<typeof import('../../utils/modules/minha-funcao.js')>('minha-funcao');
const resultado = utils.formatarTelefone('5511999887766');
```

### Opção 2: Import direto (só para utilitários, não para plugins/comandos)

```typescript
// Utilitários podem ser importados diretamente porque são funções puras -
// não violam a regra do Indexer (que se aplica a módulos de lógica/estado).
import { formatarTelefone } from '../../utils/modules/minha-funcao.js';

const resultado = formatarTelefone('5511999887766');
```

---

## Testando funções puras

Funções puras são as mais fáceis de testar - sem mocks, sem banco de dados:

```typescript
// tests/utils/minha-funcao.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatarTelefone, gerarCodigo, truncar } from '../../src/utils/modules/minha-funcao.js';

describe('formatarTelefone', () => {
  it('formata celular brasileiro', () => {
    const r = formatarTelefone('5511999887766');
    assert.equal(r.ok, true);
    assert.equal(r.texto, '(11) 99988-7766');
  });

  it('retorna ok:false para entrada inválida', () => {
    const r = formatarTelefone('invalido');
    assert.equal(r.ok, false);
  });
});

describe('gerarCodigo', () => {
  it('respeita comprimento fixo', () => {
    const codigo = gerarCodigo({ min: 6, max: 6 });
    assert.equal(codigo.length, 6);
  });
});

describe('truncar', () => {
  it('não trunca texto curto', () => {
    assert.equal(truncar('curto', 10), 'curto');
  });

  it('adiciona reticências', () => {
    assert.ok(truncar('texto muito longo', 10).endsWith('…'));
    assert.equal(truncar('texto muito longo', 10).length, 10);
  });
});
```

---

## Checklist

- [ ] Todas as funções são puras (sem `await`, sem I/O)
- [ ] Tipos relevantes estão exportados
- [ ] Documentação JSDoc em cada função pública
- [ ] Edge cases tratados
- [ ] Arquivo registrado em `src/utils/modules/index.ts`
- [ ] Testes escritos em `tests/utils/`
- [ ] `npm run typecheck` passa sem erros
- [ ] `npm test` passa com os novos testes
