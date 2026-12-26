## Descrição

<!-- Descreva o que este PR faz e por que é necessário. -->

## Tipo de mudança

- [ ]  Correção de bug
- [ ]  Nova funcionalidade
- [ ]  Refatoração (sem mudança de comportamento)
- [ ]  Documentação
- [ ]  Performance
- [ ]  Segurança
- [ ]  Testes
- [ ]  Configuração / CI

## Issues relacionadas

<!-- Use "Closes #123" para fechar automaticamente ao fazer merge. -->
Closes #

## Checklist

### Código

- [ ] O código segue as convenções do projeto (EN-US no código, PT-BR nos comentários e docs)
- [ ] Não há strings hardcoded - todo texto de usuário usa chaves i18n
- [ ] TypeScript em modo strict sem erros (`npm run typecheck`)
- [ ] ESLint sem erros (`npm run lint`)
- [ ] Nenhuma dependência nova adicionada sem discussão prévia

### Arquitetura

- [ ] Segue o padrão de camadas: `core → contracts → infrastructure → plugins → modules`
- [ ] Nenhum import direto entre módulos de lógica (usa Indexer como gateway)
- [ ] Novas funcionalidades expõem interface (contract) antes da implementação
- [ ] Plugins comunicam-se via EventBus, não via chamada direta

### Testes

- [ ] Testes existentes passam (`npm test`)
- [ ] Novos testes cobrem o comportamento adicionado/alterado
- [ ] Casos de erro e edge cases estão cobertos

### Documentação

- [ ] `CHANGELOG.md` atualizado com a mudança
- [ ] Comentários PT-BR explicam o *porquê*, não o *o quê*
- [ ] README ou docs da wiki atualizados (se aplicável)

## Como testar

<!-- Descreva os passos para validar esta mudança manualmente. -->

1.
2.
3.

## Screenshots / Logs

<!-- Se aplicável, adicione capturas de tela ou trechos de log. -->
